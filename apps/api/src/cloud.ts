import { randomUUID } from "node:crypto";
import { TARGET_BEDROCK_VERSION, type VfsSnapshot, normalizeVfsPath } from "@mc-studio/bedrock";
import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  credentials,
  currentUser,
  hashPassword,
  publicFields,
  signIn,
  signOut,
  verifyPassword,
} from "./auth.js";
import { getDb } from "./db/index.js";
import { projects, sessions, users } from "./db/schema.js";
import { cleanAssets, hydrateSnapshot, persistSnapshot } from "./storage/snapshot.js";

const summary = {
  id: projects.id,
  projectName: projects.name,
  namespace: projects.namespace,
  updatedAt: projects.updatedAt,
  revision: projects.revision,
};
const account = { ...publicFields, disabled: users.disabled };
const uuid = z.string().uuid();
const loginAttempts = new Map<string, number>();

function validFiles(snapshot: VfsSnapshot) {
  try {
    return Object.entries(snapshot.files).every(
      ([path, file]) =>
        normalizeVfsPath(path) === path &&
        (file.kind === "text" || z.string().base64().safeParse(file.base64).success),
    );
  } catch {
    return false;
  }
}

export function cloudRoutes(snapshotSchema: z.ZodType<VfsSnapshot>) {
  const projectSchema = z.object({
    projectName: z.string().min(1),
    namespace: z.string().min(1),
    selectedPath: z.string().nullable(),
    snapshot: snapshotSchema.refine(validFiles),
    revision: uuid.nullable(),
  });
  type User = NonNullable<Awaited<ReturnType<typeof currentUser>>>;
  const api = new Hono<{ Variables: { user: User } }>();
  api.onError((err, c) => {
    if (err instanceof SyntaxError) return c.json({ error: "请求格式错误。" }, 400);
    return c.json({ error: "无法访问云端数据，请检查数据库和素材目录。" }, 503);
  });

  api.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (c.req.method === "OPTIONS" || c.req.header("X-Studio-Client") !== "web") {
      return c.json({ error: "请通过本站访问。" }, 403);
    }
    await next();
  });
  api.use("/auth/*", bodyLimit({ maxSize: 4096 }));
  api.get("/auth/me", async (c) => c.json({ user: await currentUser(c) }));
  api.post("/auth/login", async (c) => {
    const parsed = credentials.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: "用户名或密码错误。" }, 401);
    const { username, password } = parsed.data;
    const attempts = loginAttempts.get(username) ?? 0;
    if (attempts >= 10) return c.json({ error: "登录尝试过多，请一分钟后再试。" }, 429);
    if (!attempts) setTimeout(() => loginAttempts.delete(username), 60000).unref();
    loginAttempts.set(username, attempts + 1);
    const [record] = await getDb().select().from(users).where(eq(users.username, username));
    if (!record || record.disabled || !(await verifyPassword(password, record.passwordHash))) {
      return c.json({ error: "用户名或密码错误。" }, 401);
    }
    loginAttempts.delete(username);
    const user = { id: record.id, username: record.username, role: record.role };
    await signIn(c, user);
    return c.json({ user });
  });

  api.use("*", async (c, next) => {
    const user = await currentUser(c);
    if (!user || user.id !== c.req.header("X-Studio-User")) {
      return c.json({ error: "登录已失效或账号已切换，请重新登录原账号。" }, 401);
    }
    c.set("user", user);
    await next();
  });
  api.post("/auth/logout", async (c) => {
    await signOut(c);
    return c.json({ ok: true });
  });

  api.use("/admin/*", async (c, next) => {
    if (c.var.user.role !== "admin") return c.json({ error: "需要管理员权限。" }, 403);
    await next();
  });
  api.use("/admin/*", bodyLimit({ maxSize: 4096 }));
  api.get("/admin/users", async (c) =>
    c.json(await getDb().select(account).from(users).orderBy(desc(users.createdAt))),
  );
  api.post("/admin/users", async (c) => {
    const parsed = credentials.safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: "用户名需 1–64 位，密码需 8–256 位。" }, 400);
    const [created] = await getDb()
      .insert(users)
      .values({
        username: parsed.data.username,
        passwordHash: await hashPassword(parsed.data.password),
        role: "member",
      })
      .onConflictDoNothing()
      .returning(account);
    if (!created) return c.json({ error: "用户名已存在。" }, 409);
    return c.json(created, 201);
  });
  api.patch("/admin/users/:id", async (c) => {
    const id = c.req.param("id");
    const parsed = z.object({ disabled: z.boolean() }).safeParse(await c.req.json());
    if (!parsed.success || !uuid.safeParse(id).success)
      return c.json({ error: "账号参数错误。" }, 400);
    const updated = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(users)
        .set(parsed.data)
        .where(and(eq(users.id, id), eq(users.role, "member")))
        .returning(account);
      if (row?.disabled) await tx.delete(sessions).where(eq(sessions.userId, id));
      return row;
    });
    if (!updated) return c.json({ error: "找不到普通账号。" }, 404);
    return c.json(updated);
  });

  api.get("/projects", async (c) => {
    const rows = await getDb()
      .select(summary)
      .from(projects)
      .where(eq(projects.ownerId, c.var.user.id))
      .orderBy(desc(projects.updatedAt));
    return c.json(rows.map((row) => ({ ...row, updatedAt: row.updatedAt.getTime() })));
  });
  api.get("/projects/:id", async (c) => {
    const id = c.req.param("id");
    if (!uuid.safeParse(id).success) return c.json({ error: "项目编号错误。" }, 400);
    const project = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(projects)
        .where(and(eq(projects.id, id), eq(projects.ownerId, c.var.user.id)))
        .for("share");
      if (!row) return null;
      return {
        projectName: row.name,
        namespace: row.namespace,
        selectedPath: row.selectedPath,
        snapshot: await hydrateSnapshot(row.vfsSnapshot),
        revision: row.revision,
      };
    });
    if (!project) return c.json({ error: "找不到云端项目。" }, 404);
    return c.json(project);
  });

  api.put(
    "/projects/:id",
    bodyLimit({
      maxSize: 64 * 1024 * 1024,
      onError: (c) => c.json({ error: "项目数据超过 64 MiB，请先导出备份。" }, 413),
    }),
    async (c) => {
      const id = c.req.param("id");
      const ownerId = c.var.user.id;
      const input = projectSchema.safeParse(await c.req.json());
      if (!uuid.safeParse(id).success || !input.success)
        return c.json({ error: "项目数据格式错误。" }, 400);
      const { projectName, namespace, selectedPath, snapshot, revision } = input.data;
      const owned = and(eq(projects.id, id), eq(projects.ownerId, ownerId));
      const created: string[] = [];
      const obsolete: string[] = [];
      const saved = await getDb().transaction(async (tx) => {
        const [old] = await tx.select().from(projects).where(owned).for("update");
        if ((old?.revision ?? null) !== revision) return null;
        const stored = await persistSnapshot(
          ownerId,
          id,
          snapshot,
          old?.vfsSnapshot,
          created,
        ).catch(async (error) => {
          await cleanAssets(created);
          throw error;
        });
        const values = {
          name: projectName,
          namespace,
          selectedPath,
          vfsSnapshot: stored,
          targetVersion: TARGET_BEDROCK_VERSION,
          revision: randomUUID(),
          updatedAt: new Date(),
        };
        if (!old) {
          const [row] = await tx
            .insert(projects)
            .values({ ...values, id, ownerId })
            .onConflictDoNothing()
            .returning(summary);
          return row;
        }
        for (const [path, file] of Object.entries(old.vfsSnapshot.files)) {
          if (file.kind === "binary" && file !== stored.files[path]) obsolete.push(file.key);
        }
        const [row] = await tx.update(projects).set(values).where(owned).returning(summary);
        return row;
      });
      if (!saved) {
        await cleanAssets(created);
        return c.json({ error: "云端已有更新，请另存副本以保留当前修改。" }, 409);
      }
      await cleanAssets(obsolete);
      return c.json({ ...saved, updatedAt: saved.updatedAt.getTime() });
    },
  );
  return api;
}
