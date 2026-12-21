import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt, lte } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { z } from "zod";
import { getDb } from "./db/index.js";
import { sessions, users } from "./db/schema.js";
import { env } from "./env.js";

const scrypt = promisify(scryptCallback);
const COOKIE = "mc_studio_session";
const SESSION_DAYS = 30;

export const credentials = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(8).max(256),
});
type CurrentUser = Pick<typeof users.$inferSelect, "id" | "username" | "role">;
export const publicFields = { id: users.id, username: users.username, role: users.role };

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return salt + ":" + derived.toString("hex");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, encoded] = stored.split(":");
  if (!salt || !encoded) return false;
  const expected = Buffer.from(encoded, "hex");
  const actual = (await scrypt(password, salt, expected.length)) as Buffer;
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function ensureInitialAdmin() {
  const db = getDb();
  const [admin] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, "admin"))
    .limit(1);
  if (admin) return;
  const initial = credentials.safeParse({
    username: env.ADMIN_USERNAME,
    password: env.ADMIN_PASSWORD,
  });
  if (!initial.success) {
    console.warn(
      "[mc-studio/api] 请在 .env 设置 ADMIN_USERNAME 和 ADMIN_PASSWORD（8–256 位）后重启。",
    );
    return;
  }
  await db
    .insert(users)
    .values({
      username: initial.data.username,
      passwordHash: await hashPassword(initial.data.password),
      role: "admin",
    })
    .onConflictDoNothing();
}

export async function signIn(c: Context, user: CurrentUser) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
  const previous = await getSignedCookie(c, env.SESSION_SECRET, COOKIE);
  if (previous) await getDb().delete(sessions).where(eq(sessions.id, previous));
  await getDb().delete(sessions).where(lte(sessions.expiresAt, new Date()));
  await getDb().insert(sessions).values({ id: token, userId: user.id, expiresAt });
  await setSignedCookie(c, COOKIE, token, env.SESSION_SECRET, {
    httpOnly: true,
    sameSite: "Lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function signOut(c: Context) {
  const token = await getSignedCookie(c, env.SESSION_SECRET, COOKIE);
  if (token) await getDb().delete(sessions).where(eq(sessions.id, token));
  deleteCookie(c, COOKIE, { path: "/" });
}

export async function currentUser(c: Context): Promise<CurrentUser | null> {
  const token = await getSignedCookie(c, env.SESSION_SECRET, COOKIE);
  if (!token) return null;
  const result = await getDb()
    .select(publicFields)
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(eq(sessions.id, token), gt(sessions.expiresAt, new Date()), eq(users.disabled, false)),
    )
    .limit(1);
  return result[0] ?? null;
}
