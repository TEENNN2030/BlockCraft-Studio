import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright";
import { preview } from "vite";

// Exercise the production bundle with isolated browser profiles. No developer
// account, real projects or running database are required.
const server = await preview({ configFile: false, preview: { host: "127.0.0.1", port: 0 } });
const url = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const errors = [];
async function session() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(6000);
  context.on("page", (page) => page.on("pageerror", (e) => errors.push(e.message)));
  await context.route("**/api/cloud/auth/me", (route) => route.fulfill({ json: { user: null } }));
  return context;
}
const button = (root, name) => root.getByRole("button", { name, exact: true });
const nav = (p, name) => button(p.getByRole("navigation", { name: "工作台导航" }), name).click();
const saved = (p) => p.getByText("已保存到本机", { exact: true }).waitFor();
async function open(context) {
  const page = await context.newPage();
  await page.goto(url);
  await saved(page);
  return page;
}
async function backup(p, scope = p.locator("header")) {
  const [file] = await Promise.all([p.waitForEvent("download"), button(scope, "备份工程").click()]);
  const buffer = await readFile(await file.path());
  return { buffer, name: file.suggestedFilename(), mimeType: "application/octet-stream" };
}
const unpack = (file) => JSON.parse(gunzipSync(file.buffer).toString());
const restore = (p, file) => p.locator('input[accept*=".bcstudio"]').setInputFiles(file);
const id = (p) => p.getByLabel("配方 ID", { exact: true });
async function createRecipe(p) {
  await nav(p, "合成配方");
  await button(p, "新建配方").click();
  await id(p).fill("myteam:draft_test");
  await p.getByText("有未保存的修改", { exact: true }).first().waitFor();
}
try {
  const first = await session();
  const a = await open(first);
  const b = await open(first);
  for (const p of [a, b]) await p.getByRole("button", { name: /继续编辑/ }).click();
  await a.getByLabel("中文显示名", { exact: true }).fill("甲的修改");
  await saved(a);
  await button(b, "加载最新版本").waitFor();
  await b.getByLabel("英文显示名", { exact: true }).fill("Tab B");
  await button(b, "另存副本").waitFor();
  await button(b, "查看差异").click();
  await button(b.getByRole("dialog"), "关闭").click();
  await button(b, "另存副本").click();
  await saved(b);
  const original = unpack(await backup(a));
  const copy = unpack(await backup(b));
  assert.match(original.project.snapshot.files["RP/texts/zh_CN.lang"].content, /甲的修改/);
  assert.match(copy.project.snapshot.files["RP/texts/en_US.lang"].content, /Tab B/);
  assert.match(copy.project.projectName, /副本/);
  const c = await open(first);
  await button(c.locator("header"), "项目管理").click();
  await c.locator('button[aria-current="false"]').filter({ hasText: "团队示例包" }).click();
  await c.getByLabel("中文显示名", { exact: true }).waitFor();
  assert.equal(await c.getByLabel("中文显示名", { exact: true }).inputValue(), "甲的修改");
  await c.getByLabel("中文显示名", { exact: true }).fill("甲的第二次修改");
  await saved(c);
  const reload = await open(first);
  await c.getByLabel("中文显示名", { exact: true }).fill("最新修改");
  await saved(c);
  await reload.getByRole("button", { name: /继续编辑/ }).click();
  await reload.getByLabel("中文显示名", { exact: true }).fill("本次放弃");
  await button(reload, "另存副本").waitFor();
  reload.once("dialog", (dialog) => dialog.accept());
  await button(reload, "加载最新版本").click();
  await saved(reload);
  assert.equal(await reload.getByLabel("中文显示名", { exact: true }).inputValue(), "最新修改");
  await first.close();
  console.log("PASS: concurrent IndexedDB saves, diff and conflict copy");

  const second = await session();
  const d = await open(second);
  await createRecipe(d);
  await d.keyboard.press("Escape");
  await button(d.getByRole("dialog", { name: "有未保存的修改" }), "继续编辑").click();
  assert.equal(await id(d).inputValue(), "myteam:draft_test");
  await button(d, "取消").click();
  await button(d, "保存并继续").click();
  await d.getByText("请选择产物或填写有效的物品 ID。", { exact: true }).first().waitFor();
  assert.equal(await id(d).inputValue(), "myteam:draft_test");
  const draftFile = await backup(d, d.getByRole("dialog", { name: "新建配方" }));
  assert.equal(unpack(draftFile).draft.recipe.identifier, "myteam:draft_test");
  await d.keyboard.press("Escape");
  await button(d, "放弃修改").click();
  await restore(d, draftFile);
  await id(d).waitFor();
  assert.equal(await id(d).inputValue(), "myteam:draft_test");
  await d
    .getByText(/（恢复副本）/)
    .first()
    .waitFor();
  // Wait for a completed IndexedDB transaction, not an arbitrary sleep.
  await d.waitForFunction(async () => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open("mc-addon-studio-recovery");
      r.onsuccess = () => resolve(r.result);
    });
    const req = db.transaction("backups").objectStore("backups").getAll();
    return new Promise((resolve) => {
      req.onsuccess = () => {
        db.close();
        resolve(req.result.some((r) => r.draft?.recipe?.identifier === "myteam:draft_test"));
      };
    });
  });
  await d.close();
  const r = await open(second);
  await button(r, "查看草稿").click();
  await button(r, "恢复为副本").click();
  assert.equal(await id(r).inputValue(), "myteam:draft_test");
  await second.close();
  console.log("PASS: draft navigation, failed save, backup/import and crash recovery");

  const third = await session();
  const p = await open(third);
  await nav(p, "贴图编辑器");
  await button(p, "新建贴图").click();
  await p.getByLabel("贴图名称", { exact: true }).fill("test_art");
  await p.getByLabel("像素画布", { exact: true }).click();
  const pixels = await backup(p, p.getByRole("dialog"));
  assert.ok(Buffer.from(unpack(pixels).draft.rgba, "base64").some(Boolean));
  const other = await open(third);
  await restore(other, pixels);
  assert.equal(await other.getByLabel("贴图名称", { exact: true }).inputValue(), "test_art");
  await button(other, "保存新图").click();
  await saved(other);
  assert.ok(unpack(await backup(other)).project.snapshot.files["RP/textures/items/test_art.png"]);
  await nav(other, "贴图编辑器");
  async function cleanup() {
    await other.getByRole("button", { name: /清理零引用/ }).click();
    await other.getByRole("button", { name: /确认清理/ }).click();
  }
  // Simulate an unavailable history store: even a confirmed action must not
  // publish its staged deletion until a restorable snapshot exists.
  await other.evaluate(() => {
    const original = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      if (this.name === "mc-addon-studio-history" && args[1] === "readwrite")
        throw new Error("history offline");
      return original.apply(this, args);
    };
  });
  await cleanup();
  await other.getByText(/无法写入删除前的历史版本/).waitFor();
  await other.reload();
  await saved(other);
  await nav(other, "贴图编辑器");
  await cleanup();
  await other.getByText(/已清理 1 个零引用贴图/).waitFor();
  assert.equal(
    unpack(await backup(other)).project.snapshot.files["RP/textures/items/test_art.png"],
    undefined,
  );
  await button(other.locator("header"), "撤销").click();
  await saved(other);
  assert.ok(unpack(await backup(other)).project.snapshot.files["RP/textures/items/test_art.png"]);
  await third.close();
  console.log("PASS: pixel draft round trip, failed history rollback, cleanup + undo");

  const fourth = await session();
  const cloud = await fourth.newPage();
  await cloud.route("**/api/cloud/**", async (route) => {
    const req = route.request();
    if (req.url().endsWith("/auth/me"))
      return route.fulfill({ json: { user: { id: "fake", username: "fixture", role: "member" } } });
    if (req.method() === "GET") return route.fulfill({ json: [] });
    const data = req.postDataJSON();
    if (data.snapshot.files["BP/items/ruby_sword.json"].content.includes("777"))
      return route.fulfill({ status: 503, json: { error: "模拟保存失败" } });
    return route.fulfill({
      json: {
        id: req.url().split("/").at(-1),
        projectName: data.projectName,
        namespace: data.namespace,
        revision: "one",
        updatedAt: Date.now(),
      },
    });
  });
  await cloud.goto(url);
  await cloud.getByRole("button", { name: /继续编辑/ }).click();
  await cloud.getByLabel("最大堆叠数量", { exact: true }).fill("777");
  await cloud.getByText("模拟保存失败").first().waitFor();
  await cloud.locator("header button").filter({ hasText: "导出" }).click();
  await cloud.getByText(/存在 1 个错误，无法导出/).waitFor();
  const failed = unpack(await backup(cloud, cloud.getByRole("dialog")));
  assert.match(failed.project.snapshot.files["BP/items/ruby_sword.json"].content, /777/);
  assert.equal(failed.project.user, undefined);
  await fourth.close();
  console.log("PASS: invalid game export blocked; emergency backup available during cloud outage");
  const fifth = await session();
  const s = await open(fifth);
  await createRecipe(s);
  await s.getByLabel("搜索或输入物品 ID").fill("minecraft:diamond");
  await s.getByLabel("搜索或输入物品 ID").press("Enter");
  await s.getByLabel("产物 ID", { exact: true }).fill("minecraft:stick");
  await button(s, "取消").click();
  await button(s, "保存并继续").click();
  await saved(s);
  const good = unpack(await backup(s));
  assert.ok(good.project.snapshot.files["BP/recipes/draft_test.json"]);
  assert.equal(good.draft, undefined);
  await button(s.locator("header"), "项目管理").click();
  await button(s, "项目设置").click();
  await s.getByLabel("项目名称").fill("草稿中的名字");
  await s.keyboard.press("Escape");
  await button(s, "放弃修改").click();
  await s.setViewportSize({ width: 390, height: 844 });
  await button(s, "创作").click();
  await button(s.getByRole("dialog"), "新建物品").click();
  await s.getByLabel("中文显示名", { exact: true }).fill("手机上的草稿");
  await button(s, "首页").click();
  await button(s, "继续编辑").click();
  assert.equal(await s.getByLabel("中文显示名", { exact: true }).inputValue(), "手机上的草稿");
  await fifth.close();
  console.log("PASS: save and continue, settings Escape guard, mobile item draft");
  const fixtures = await session();
  const f = await open(fixtures);
  await restore(f, "../../reports/phase1/atlas-collision.mcaddon");
  await f.locator("header").getByText("阶段一 · 贴图键冲突", { exact: true }).waitFor();
  await button(f.getByRole("main"), "新建物品").click();
  await f.getByLabel("物品 ID", { exact: true }).fill("berry");
  await button(f, "创建并编辑").click();
  await saved(f);
  const files = unpack(await backup(f)).project.snapshot.files;
  const atlas = JSON.parse(files["RP/textures/item_texture.json"].content).texture_data;
  assert.equal(atlas.audit_berry.textures, "textures/items/apple");
  assert.equal(atlas.audit_berry_2.textures, "textures/items/berry");
  await restore(f, "../../reports/phase1/protected-texture.mcaddon");
  await f.locator("header").getByText("阶段一 · 受保护的贴图", { exact: true }).waitFor();
  await nav(f, "贴图编辑器");
  await f.getByText(/已暂停贴图删除和批量清理/).waitFor();
  assert.equal(await f.getByRole("button", { name: /清理零引用/ }).isDisabled(), true);
  await fixtures.close();
  console.log("PASS: imported fixtures, atlas collision and protected texture");
  const upstream = await session();
  const latest = await open(upstream);
  await button(latest.locator("header"), "切换为白色背景").click();
  assert.equal(await latest.locator("html").getAttribute("data-theme"), "light");
  await nav(latest, "物品");
  await button(latest, "套装生成").click();
  await latest.locator('dialog input[name="id"]').fill("audit");
  await button(latest, "生成 8 件装备").click();
  await button(latest, "确认应用变更").click();
  await latest.locator("dialog[open]").first().waitFor({ state: "hidden" });
  await saved(latest);
  const gear = await backup(latest);
  assert.ok(unpack(gear).project.snapshot.files["BP/items/audit_sword.json"]);
  await restore(latest, gear);
  await latest
    .locator("header")
    .getByText(/恢复副本/)
    .waitFor();
  await nav(latest, "引用关系");
  await latest.getByLabel("搜索引用").fill("myteam:audit_sword");
  await latest
    .getByText(/配方产物/)
    .first()
    .waitFor();
  await upstream.close();
  console.log(
    "PASS: upstream theme, equipment generator and reference graph after restoring a backup",
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
