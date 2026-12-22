import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import {
  addItemToVfs,
  createEmptyAddonProject,
  emptyRecipe,
  exportMcaddon,
  importMcaddon,
  setItemComponent,
  validateProject,
  writeRecipe,
} from "@mc-studio/bedrock";
import { chromium } from "playwright";
import { preview } from "vite";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const server = await preview({ configFile: false, preview: { host: "127.0.0.1", port: 0 } });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(6000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.route("**/api/cloud/auth/me", (route) => route.fulfill({ json: { user: null } }));
const btn = (name) => page.getByRole("button", { name, exact: true });
const click = (name) => btn(name).click();
const nav = (name) =>
  page
    .getByRole("navigation", { name: "工作台导航" })
    .getByRole("button", { name, exact: true })
    .click();
const done = async () => {
  await click("确认应用变更");
  await page.locator("dialog[open]").first().waitFor({ state: "hidden" });
  await page.getByText("已保存到本机", { exact: true }).waitFor();
};
async function download(button) {
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  return readFile(await download.path());
}
async function state() {
  return JSON.parse(gunzipSync(await download(btn("备份工程"))).toString()).project;
}
async function load(fs, name) {
  await page.locator('input[accept*=".mcaddon"]').setInputFiles({
    name: "sample.mcaddon",
    mimeType: "application/zip",
    buffer: Buffer.from(exportMcaddon(fs)),
  });
  await page.locator("header").getByText(name, { exact: true }).waitFor();
}
async function item(name) {
  await nav("物品");
  await page.locator(`button[title="${name}"]`).click();
  await click("物品操作");
}
try {
  const fs = createEmptyAddonProject({ namespace: "audit", name: "二阶段工作台", description: "" });
  const apple = addItemToVfs(fs, { namespace: "audit", id: "apple", displayNameZh: "苹果" });
  const pear = addItemToVfs(fs, { namespace: "audit", id: "pear", displayNameZh: "梨" });
  const r = emptyRecipe("audit", apple.identifier);
  r.slots[0] = pear.identifier;
  const path = writeRecipe(fs, r);
  const note = '{"notes":"original audit:apple"}\r\n';
  fs.writeText("RP/extra.json", note);
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}`);
  await page.getByText("已保存到本机", { exact: true }).waitFor();
  await load(fs, "二阶段工作台");
  await item("苹果");
  await click("修改物品标识符");
  await page.getByLabel("物品 ID", { exact: true }).fill("pear");
  await click("预览变更");
  await page.getByText(/目标文件已存在/).waitFor();
  await page.getByLabel("物品 ID", { exact: true }).fill("red");
  await click("预览变更");
  await page
    .getByRole("dialog", { name: "重命名影响预览" })
    .getByText(path, { exact: true })
    .waitFor();
  await click("返回修改");
  await click("取消");
  assert.ok((await state()).snapshot.files[apple.itemPath]);
  await click("物品操作");
  await click("修改物品标识符");
  await page.getByLabel("物品 ID", { exact: true }).fill("red");
  await click("预览变更");
  await done();
  const red = await state();
  assert.equal(red.selectedPath, "BP/items/red.json");
  assert.match(red.snapshot.files[path].content, /audit:red/);
  await click("撤销");
  assert.ok((await state()).snapshot.files[apple.itemPath]);
  console.log("PASS: collision rejection, preview cancellation, rename, undo");

  await click("物品操作");
  await click("删除物品");
  assert.ok(await btn("预览变更").isDisabled());
  await page.getByLabel("替换剩余引用为").selectOption(pear.itemPath);
  await click("预览变更");
  await done();
  const removed = (await state()).snapshot.files;
  assert.equal(removed[apple.itemPath], undefined);
  assert.equal(
    JSON.parse(removed[path].content)["minecraft:recipe_shaped"].result.item,
    pear.identifier,
  );
  await click("撤销");
  await item("苹果");
  await click("删除物品");
  await page.getByLabel(path).check();
  await click("预览变更");
  await done();
  assert.equal((await state()).snapshot.files[path], undefined);
  await click("撤销");
  console.log(
    "PASS: referenced deletion blocked, substitute or remove selected recipes atomically",
  );

  await page.locator("header").getByRole("button", { name: "项目管理" }).click();
  await click("项目设置");
  await page.getByLabel("命名空间", { exact: true }).fill("fruit");
  await page.getByLabel(/同步迁移/).check();
  await click("预览迁移");
  await page
    .getByRole("dialog", { name: /迁移命名空间/ })
    .getByText("RP/extra.json", { exact: true })
    .waitFor();
  await done();
  const changed = await state();
  assert.equal(changed.namespace, "fruit");
  assert.equal(changed.snapshot.files["RP/extra.json"].content, note);
  assert.match(changed.snapshot.files[path].content, /fruit:apple/);
  const output = importMcaddon(
    await download(page.locator("header button").filter({ hasText: "导出" })),
  );
  assert.equal(output.readText("RP/extra.json"), note);
  assert.ok(validateProject(output).valid);
  console.log("PASS: migration preview and game archive import/edit/export round trip");

  await nav("物品");
  await click("批量修改");
  await click("全选结果");
  await page.locator('input[name="namespace"]').fill("fruitbatch");
  await click("预览修改 2 件");
  await done();
  const batch = (await state()).snapshot.files;
  assert.match(batch[path].content, /fruitbatch:apple/);
  assert.match(batch[path].content, /fruit:apple/);
  console.log("PASS: batch item IDs update references but not recipe identifiers");

  await item("苹果");
  await page.getByRole("button", { name: /查看引用关系/ }).click();
  await page.getByRole("button", { name: /替换物品引用/ }).click();
  await page.getByLabel("替换目标").selectOption(pear.itemPath);
  await click("预览替换");
  await done();
  const replaced = (await state()).snapshot.files;
  assert.ok(replaced[apple.itemPath]);
  assert.equal(
    JSON.parse(replaced[path].content)["minecraft:recipe_shaped"].result.item,
    "fruitbatch:pear",
  );
  await click("撤销");
  assert.match((await state()).snapshot.files[path].content, /fruitbatch:apple/);
  console.log("PASS: reference panel substitution with history and undo");

  const broken = createEmptyAddonProject({ name: "组件校验", description: "", namespace: "audit" });
  const it = addItemToVfs(broken, { namespace: "audit", id: "blade", displayNameZh: "刀" });
  setItemComponent(broken, it.itemPath, "minecraft:damage", "abc");
  setItemComponent(broken, it.itemPath, "minecraft:durability", { max_durability: -1 });
  await load(broken, "组件校验");
  await page.locator("header button").filter({ hasText: "导出" }).click();
  await page.getByText(/存在 2 个错误，无法导出/).waitFor();
  assert.equal(await btn("仍然导出").count(), 0);
  assert.deepEqual(errors, []);
  console.log("PASS: invalid damage/durability block export");
} finally {
  await browser.close();
  await server.close();
}
