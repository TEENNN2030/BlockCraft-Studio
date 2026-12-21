const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const EXE = 'C:/Users/ten/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe';
const ROOT = 'A:/YY/BlockCraft-Studio';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173';
const OUT = ROOT + '/ux-review/p1-recipe-editor';
const ADDON = OUT + '/verify-p1r.mcaddon';
const PROFILE_ROOT = 'C:/Users/ten/AppData/Local/Temp/ux-profiles';
const TMP = 'C:/Users/ten/AppData/Local/Temp/ux-tools';
const norm = (s) => String(s).replace(/\s+/g, ' ').trim();

const results = [];
function check(section, name, pass, detail = '') {
  const d = typeof detail === 'string' ? detail : JSON.stringify(detail);
  results.push({ section, name, pass: !!pass, detail: d });
  console.log(`${pass ? 'PASS' : 'FAIL'} [${section}] ${name}${detail ? ' :: ' + d.slice(0, 200) : ''}`);
}

async function launch(profile) {
  const dir = path.join(PROFILE_ROOT, profile);
  fs.rmSync(dir, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: EXE,
    headless: true,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
    acceptDownloads: true,
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.setDefaultTimeout(15000);
  const state = { errors: [], consoleErrors: [], dialogs: [] };
  page.on('pageerror', (e) => state.errors.push(String(e.message).slice(0, 240)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/500|404|favicon|ERR_FAILED|net::ERR_ABORTED/.test(m.text()))
      state.consoleErrors.push(m.text().slice(0, 240));
  });
  page.on('dialog', async (d) => {
    state.dialogs.push(d.message());
    await d.accept();
  });
  return { ctx, page, state };
}

async function waitFor(fn, timeout = 8000, interval = 120) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {}
    await new Promise((r) => setTimeout(r, interval));
  }
  return false;
}

async function openAddon(page) {
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await page.locator('input[type=file][accept*=".mcaddon"]').setInputFiles(ADDON);
  await page.waitForFunction(() => document.querySelector('header')?.innerText.includes('贴图验收工程'), null, { timeout: 15000 });
  await page.waitForTimeout(700);
}

async function goRecipes(page) {
  const sidebar = page.locator('nav[aria-label="工作台导航"]');
  if (await sidebar.isVisible()) {
    await sidebar.locator('button[aria-label="合成配方"]').click();
  } else {
    await page.locator('nav[aria-label="底部导航"] button').filter({ hasText: '创作' }).click();
    const sheet = page.locator('dialog[open]');
    await sheet.getByRole('button', { name: '合成配方', exact: true }).click();
  }
  await page.waitForTimeout(450);
}

async function openCard(page, filePath) {
  await page.locator(`[data-recipe-card="${filePath}"] > button`).first().click();
  await page.locator('[data-recipe-editor]').waitFor({ state: 'visible' });
  await page.waitForTimeout(250);
}

async function newRecipe(page) {
  await page.getByRole('button', { name: '新建配方' }).click();
  await page.locator('[data-recipe-editor]').waitFor({ state: 'visible' });
  await page.waitForTimeout(250);
}

async function pick(page, search, id) {
  const picker = page.locator('[data-material-picker]');
  await picker.locator('input[aria-label="搜索材料"]').fill(search);
  await page.waitForTimeout(180);
  const option = picker.locator(`button[data-material-id="${id}"]`);
  await option.first().waitFor({ state: 'visible', timeout: 5000 });
  await option.first().click();
  await page.waitForTimeout(200);
}

const patternJson = async (page) =>
  JSON.parse(await page.locator('[data-pattern-json]').innerText());

const keyMap = async (page) =>
  page.locator('[data-key-map] [data-key-symbol]').evaluateAll((els) =>
    els.map((el) => ({ symbol: el.getAttribute('data-key-symbol'), item: el.getAttribute('data-key-item') })),
  );

function consistent(pattern, map) {
  const used = new Set();
  for (const row of pattern) {
    for (const ch of row) if (ch !== ' ') used.add(ch);
  }
  const keys = new Set(map.map((entry) => entry.symbol));
  if (used.size !== keys.size) return false;
  for (const symbol of used) if (!keys.has(symbol)) return false;
  return true;
}

async function monacoValue(page, hint) {
  await page.locator('.monaco-editor .view-lines .view-line').first().waitFor({ state: 'visible', timeout: 25000 });
  await waitFor(async () => (await page.locator('[data-monaco-host]').count()) === 1, 4000);
  await page.waitForTimeout(400);
  return page.evaluate((hintText) => {
    const mc = window.__mcStudioMonaco;
    if (!mc) return null;
    const models = mc.editor.getModels();
    const match = hintText ? models.find((m) => m.uri.toString().includes(hintText)) : null;
    const model = match || models[0];
    return model ? { value: model.getValue(), uri: model.uri.toString() } : null;
  }, hint);
}

async function setMonacoValue(page, text) {
  await page.evaluate((t) => {
    const mc = window.__mcStudioMonaco;
    const models = mc.editor.getModels();
    const model = models[0];
    const inst = mc.editor.getEditors()[0];
    inst.executeEdits('e2e', [{ range: model.getFullModelRange(), text: t, forceMoveMarkers: true }]);
    inst.pushUndoStop();
  }, text);
  await page.waitForTimeout(700);
}

const dumpProjects = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('mc-addon-studio', 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('projects')) return resolve({});
          const tx = db.transaction('projects', 'readonly');
          const store = tx.objectStore('projects');
          const keys = store.getAllKeys();
          const vals = store.getAll();
          tx.oncomplete = () => {
            const out = {};
            keys.result.forEach((k, i) => {
              out[k] = vals.result[i];
            });
            resolve(out);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );

async function sectionA() {
  const { ctx, page, state } = await launch('p5-a');
  try {
    await openAddon(page);
    await goRecipes(page);
    const furnaceCard = norm(await page.locator('[data-recipe-card="BP/recipes/alpha_smelt.json"]').innerText());
    check('A', '列表中的熔炼配方不显示无意义 ×1', !furnaceCard.includes('×') && furnaceCard.includes('p1t:beta_blade'), furnaceCard);
    await newRecipe(page);
    check('A', '新建配方默认进入有序合成', (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-kind')) === 'shaped');
    check('A', '类型切换入口可见', await page.locator('[data-recipe-type-switch]').isVisible());
    const initialErrors = Number(await page.locator('[data-recipe-validation-status]').getAttribute('data-errors'));
    const initialCodes = await page.locator('[data-recipe-issues] [data-issue-code]').evaluateAll((els) => els.map((e) => e.getAttribute('data-issue-code')));
    check('A', '空网格即时显示 P0 校验错误', initialErrors >= 1 && initialCodes.includes('RECIPE_PATTERN'), { initialErrors, initialCodes });

    await page.locator('[data-grid-size-option="2"]').click();
    await page.waitForTimeout(150);
    check(
      'A',
      '支持切换为 2×2 网格',
      (await page.locator('[data-shaped-grid]').getAttribute('data-grid-size')) === '2' &&
        (await page.locator('[data-recipe-cell]').count()) === 4,
    );
    await pick(page, 'diamond', 'minecraft:diamond');
    const c0 = norm(await page.locator('[data-recipe-cell="0"]').innerText());
    const c0Label = await page.locator('[data-recipe-cell-button="0"]').getAttribute('aria-label');
    check('A', '点击空格后从选择器填入原版材料', c0.includes('钻石') && c0Label.includes('minecraft:diamond') && (await page.locator('[data-recipe-cell="0"]').getAttribute('data-cell-state')) === 'vanilla', { c0, c0Label });

    await page.locator('[data-recipe-cell-button="1"]').click();
    await pick(page, '木棍', 'minecraft:stick');
    await page.locator('[data-recipe-cell-button="3"]').click();
    await pick(page, 'stick', 'minecraft:stick');
    const p1 = await patternJson(page);
    const k1 = await keyMap(page);
    check('A', '2×2 网格同步生成 pattern 与 key', JSON.stringify(p1) === JSON.stringify(['AB', 'B ']) && consistent(p1, k1), { p1, k1 });
    check('A', 'key 映射包含每个材料且无多余映射', k1.length === 2 && k1.some((e) => e.item === 'minecraft:diamond') && k1.some((e) => e.item === 'minecraft:stick'), k1);

    await page.locator('[data-recipe-cell-button="0"]').click();
    await pick(page, 'iron_ingot', 'minecraft:iron_ingot');
    const k2 = await keyMap(page);
    const p2 = await patternJson(page);
    check(
      'A',
      '替换材料后旧材料 key 不残留',
      !k2.some((e) => e.item === 'minecraft:diamond') &&
        k2.some((e) => e.item === 'minecraft:iron_ingot') &&
        !(await page.locator('[data-key-map]').innerText()).includes('diamond') &&
        consistent(p2, k2),
      { p2, k2 },
    );

    await page.locator('button[aria-label="清空材料格 第1行第2列"]').click();
    await page.waitForTimeout(150);
    const p3 = await patternJson(page);
    const k3 = await keyMap(page);
    check(
      'A',
      '清空单个材料格后 pattern/key 正确收缩',
      (await page.locator('[data-recipe-cell="1"]').getAttribute('data-cell-state')) === 'empty' &&
        JSON.stringify(p3) === JSON.stringify(['A', 'B']) &&
        consistent(p3, k3) &&
        k3.length === 2,
      { p3, k3 },
    );

    await page.locator('[data-shaped-editor]').getByRole('button', { name: '清空网格' }).click();
    await page.waitForTimeout(150);
    check(
      'A',
      '清空网格后 pattern 与 key 为空',
      (await page.locator('[data-recipe-cell]').evaluateAll((els) => els.every((e) => e.getAttribute('data-cell-state') === 'empty'))) &&
        JSON.stringify(await patternJson(page)) === '[]' &&
        (await keyMap(page)).length === 0,
    );

    await page.locator('[data-grid-size-option="3"]').click();
    await page.waitForTimeout(150);
    check('A', '支持切换为 3×3 网格', (await page.locator('[data-shaped-grid]').getAttribute('data-grid-size')) === '3' && (await page.locator('[data-recipe-cell]').count()) === 9);

    await page.locator('[data-recipe-cell-button="0"]').click();
    await pick(page, 'alpha_blade', 'p1t:alpha_blade');
    const projectCell = page.locator('[data-recipe-cell="0"]');
    check(
      'A',
      '项目物品显示真实贴图与项目物品状态',
      (await projectCell.getAttribute('data-cell-state')) === 'project' &&
        (await projectCell.locator('[data-material-texture="project"] img').count()) === 1 &&
        norm(await projectCell.innerText()).includes('阿尔法之刃'),
    );
    await page.locator('[data-recipe-cell-button="1"]').click();
    await pick(page, 'alpha_blade', 'p1t:alpha_blade');
    await page.locator('[data-recipe-cell-button="2"]').click();
    await pick(page, 'alpha_blade', 'p1t:alpha_blade');
    await page.locator('[data-recipe-cell-button="4"]').click();
    await pick(page, 'stick', 'minecraft:stick');
    await page.locator('[data-recipe-cell-button="7"]').click();
    await pick(page, 'stick', 'minecraft:stick');
    const p4 = await patternJson(page);
    const k4 = await keyMap(page);
    check(
      'A',
      '3×3 网格 pattern/key 一致且无未引用 key',
      JSON.stringify(p4) === JSON.stringify(['AAA', ' B ', ' B ']) && consistent(p4, k4) && k4.length === 2,
      { p4, k4 },
    );

    await page.locator('[data-recipe-output-preview] button').click();
    check('A', '点击产物卡片后材料选择器目标切换为产物', norm(await page.locator('[data-active-target-label]').innerText()) === '产物');
    await pick(page, 'beta_blade', 'p1t:beta_blade');
    const outCard = norm(await page.locator('[data-recipe-output-preview]').innerText());
    check(
      'A',
      '选择产物后显示图标、ID、数量与项目物品状态',
      outCard.includes('贝塔之刃') &&
        outCard.includes('p1t:beta_blade') &&
        outCard.includes('项目物品') &&
        norm(await page.locator('[data-output-preview-count]').innerText()) === '× 1',
      outCard,
    );
    check('A', '首次选择产物时自动生成配方 ID', (await page.locator('[data-recipe-identifier-input]').inputValue()) === 'p1t:beta_blade');
    await page.locator('[data-output-count-input]').fill('4');
    await page.waitForTimeout(200);
    check('A', '产物数量可修改为 1–64 的整数', (await page.locator('[data-output-count-input]').inputValue()) === '4' && norm(await page.locator('[data-output-preview-count]').innerText()) === '× 4');
    const zeroErrors = await waitFor(async () => (await page.locator('[data-recipe-validation-status]').getAttribute('data-errors')) === '0', 4000);
    const warnCount = await page.locator('[data-recipe-validation-status]').getAttribute('data-warnings');
    check('A', '完整配方通过 P0 校验', zeroErrors && warnCount === '0', { zeroErrors, warnCount, summary: norm(await page.locator('[data-recipe-issues]').innerText()) });

    await page.locator('[data-recipe-save]').click();
    await page.locator('[data-recipe-editor]').waitFor({ state: 'detached' });
    await page.waitForTimeout(450);
    const newCard = page.locator('[data-recipe-card="BP/recipes/beta_blade.json"]');
    await newCard.waitFor({ state: 'visible' });
    const newCardText = norm(await newCard.innerText());
    check(
      'A',
      '保存后列表出现新配方卡片',
      (await newCard.getAttribute('data-recipe-card-kind')) === 'shaped' &&
        newCardText.includes('p1t:beta_blade') &&
        norm(await newCard.locator('[data-recipe-card-output]').innerText()) === 'p1t:beta_blade × 4',
      newCardText,
    );
    await openCard(page, 'BP/recipes/beta_blade.json');
    check(
      'A',
      '保存后重新打开，网格/产物/数量完整恢复',
      (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-kind')) === 'shaped' &&
        (await page.locator('[data-recipe-cell="0"]').getAttribute('data-cell-state')) === 'project' &&
        (await page.locator('[data-recipe-cell="0"]').innerText()).includes('阿尔法之刃') &&
        (await page.locator('[data-recipe-cell="4"]').innerText()).includes('木棍') &&
        (await page.locator('[data-recipe-cell="7"]').innerText()).includes('木棍') &&
        norm(await page.locator('[data-output-preview-count]').innerText()) === '× 4' &&
        (await page.locator('[data-recipe-identifier-input]').inputValue()) === 'p1t:beta_blade',
    );
    const p5 = await patternJson(page);
    const k5 = await keyMap(page);
    check('A', '重开后 pattern/key 仍一致', JSON.stringify(p5) === JSON.stringify(['AAA', ' B ', ' B ']) && consistent(p5, k5), { p5, k5 });
    await page.locator('[data-toggle-json-preview]').click();
    const previewText = await page.locator('[data-recipe-json-preview]').innerText();
    const preview = JSON.parse(previewText);
    const body = preview['minecraft:recipe_shaped'];
    check(
      'A',
      '保存后的 JSON 使用标准 Bedrock 有序配方结构',
      preview.format_version === '1.21.50' &&
        JSON.stringify(body.pattern) === JSON.stringify(['AAA', ' B ', ' B ']) &&
        body.key.A.item === 'p1t:alpha_blade' &&
        body.key.B.item === 'minecraft:stick' &&
        body.result.item === 'p1t:beta_blade' &&
        body.result.count === 4 &&
        JSON.stringify(body.tags) === JSON.stringify(['crafting_table']),
      body,
    );
    check('A', '页面无运行时错误', state.errors.length === 0 && state.consoleErrors.length === 0, { errors: state.errors, consoleErrors: state.consoleErrors });
  } finally {
    await ctx.close();
  }
}

async function sectionB() {
  const { ctx, page, state } = await launch('p5-b');
  try {
    await openAddon(page);
    await goRecipes(page);
    await newRecipe(page);
    await page.locator('[data-recipe-type="shapeless"]').click();
    await page.waitForTimeout(250);
    check(
      'B',
      '空配方可直接切换为无序合成（无损，无需确认）',
      (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-kind')) === 'shapeless' &&
        (await page.locator('[data-kind-change-confirm]').count()) === 0 &&
        (await page.locator('[data-shapeless-editor]').isVisible()),
    );
    check('B', '空材料列表显示空态', await page.locator('[data-shapeless-empty]').isVisible());

    await page.locator('[data-add-ingredient]').click();
    await page.waitForTimeout(150);
    check('B', '添加材料按钮创建独立材料槽', (await page.locator('[data-ingredient-list] li').count()) === 1);
    check('B', '新槽位自动成为材料选择目标', norm(await page.locator('[data-active-target-label]').innerText()) === '材料 1');
    await pick(page, 'stick', 'minecraft:stick');
    check(
      'B',
      '选择器填入材料槽并显示图标与 ID',
      (await page.locator('[data-ingredient-index="0"]').getAttribute('data-ingredient-state')) === 'vanilla' &&
        (await page.locator('[data-ingredient-button="0"]').getAttribute('aria-label')).includes('木棍 minecraft:stick'),
    );
    await page.locator('[data-add-ingredient]').click();
    await pick(page, '苹果', 'minecraft:apple');
    check(
      'B',
      '支持按中文名搜索并添加第二个材料',
      (await page.locator('[data-ingredient-list] li').count()) === 2 &&
        (await page.locator('[data-ingredient-button="1"]').getAttribute('aria-label')).includes('苹果 minecraft:apple'),
    );
    await page.locator('[data-ingredient-button="0"]').click();
    await pick(page, 'diamond', 'minecraft:diamond');
    check(
      'B',
      '支持替换单个材料槽',
      (await page.locator('[data-ingredient-button="0"]').getAttribute('aria-label')).includes('钻石 minecraft:diamond') &&
        (await page.locator('[data-ingredient-button="1"]').getAttribute('aria-label')).includes('苹果'),
    );
    await page.locator('[data-ingredient-count="1"]').fill('2');
    await page.waitForTimeout(200);
    check(
      'B',
      '材料数量分别统计输入总数、种类数与输出数量',
      norm(await page.locator('[data-stat="input-total"]').innerText()) === '3' &&
        norm(await page.locator('[data-stat="distinct"]').innerText()) === '2' &&
        norm(await page.locator('[data-stat="output-count"]').innerText()) === '1',
      { input: norm(await page.locator('[data-stat="input-total"]').innerText()), distinct: norm(await page.locator('[data-stat="distinct"]').innerText()), output: norm(await page.locator('[data-stat="output-count"]').innerText()) },
    );
    await page.locator('button[aria-label="上移材料 2"]').click();
    await page.waitForTimeout(200);
    check(
      'B',
      '支持调整材料显示顺序且不改变统计',
      (await page.locator('[data-ingredient-button="0"]').getAttribute('aria-label')).includes('苹果') &&
        (await page.locator('[data-ingredient-count="0"]').inputValue()) === '2' &&
        (await page.locator('[data-ingredient-button="1"]').getAttribute('aria-label')).includes('钻石') &&
        norm(await page.locator('[data-stat="input-total"]').innerText()) === '3',
    );
    await page.locator('[data-add-ingredient]').click();
    await pick(page, 'stick', 'minecraft:stick');
    check(
      'B',
      '添加第三个材料后统计更新',
      (await page.locator('[data-ingredient-list] li').count()) === 3 &&
        norm(await page.locator('[data-stat="input-total"]').innerText()) === '4' &&
        norm(await page.locator('[data-stat="distinct"]').innerText()) === '3',
    );
    await page.locator('button[aria-label="删除材料 3"]').click();
    await page.waitForTimeout(200);
    check(
      'B',
      '支持删除材料并同步统计',
      (await page.locator('[data-ingredient-list] li').count()) === 2 &&
        norm(await page.locator('[data-stat="input-total"]').innerText()) === '3' &&
        norm(await page.locator('[data-stat="distinct"]').innerText()) === '2',
    );

    await page.locator('[data-recipe-output-preview] button').click();
    await pick(page, 'alpha_blade', 'p1t:alpha_blade');
    check(
      'B',
      '无序合成输出独立展示并自动生成配方 ID',
      norm(await page.locator('[data-recipe-output-preview]').innerText()).includes('阿尔法之刃') &&
        (await page.locator('[data-recipe-identifier-input]').inputValue()) === 'p1t:alpha_blade',
    );
    await page.locator('[data-output-count-input]').fill('3');
    await page.waitForTimeout(200);
    check(
      'B',
      '输出数量与输入统计相互独立',
      norm(await page.locator('[data-stat="output-count"]').innerText()) === '3' &&
        norm(await page.locator('[data-stat="input-total"]').innerText()) === '3' &&
        norm(await page.locator('[data-output-preview-count]').innerText()) === '× 3',
    );
    const zeroErrors = await waitFor(async () => (await page.locator('[data-recipe-validation-status]').getAttribute('data-errors')) === '0', 4000);
    const warnCount = await page.locator('[data-recipe-validation-status]').getAttribute('data-warnings');
    check('B', '无序配方通过 P0 校验', zeroErrors && warnCount === '0', { zeroErrors, warnCount, summary: norm(await page.locator('[data-recipe-issues]').innerText()) });

    await page.locator('[data-recipe-save]').click();
    await page.locator('[data-recipe-editor]').waitFor({ state: 'detached' });
    await page.waitForTimeout(450);
    const card = page.locator('[data-recipe-card="BP/recipes/alpha_blade.json"]');
    await card.waitFor({ state: 'visible' });
    check(
      'B',
      '保存后列表出现无序配方卡片',
      (await card.getAttribute('data-recipe-card-kind')) === 'shapeless' &&
        norm(await card.locator('[data-recipe-card-output]').innerText()) === 'p1t:alpha_blade × 3',
      norm(await card.innerText()),
    );
    await openCard(page, 'BP/recipes/alpha_blade.json');
    check(
      'B',
      '保存后重开：顺序、数量与输出完整恢复',
      (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-kind')) === 'shapeless' &&
        (await page.locator('[data-ingredient-list] li').count()) === 2 &&
        (await page.locator('[data-ingredient-button="0"]').getAttribute('aria-label')).includes('苹果') &&
        (await page.locator('[data-ingredient-count="0"]').inputValue()) === '2' &&
        (await page.locator('[data-ingredient-button="1"]').getAttribute('aria-label')).includes('钻石') &&
        (await page.locator('[data-ingredient-count="1"]').inputValue()) === '1' &&
        norm(await page.locator('[data-stat="input-total"]').innerText()) === '3' &&
        norm(await page.locator('[data-stat="distinct"]').innerText()) === '2' &&
        norm(await page.locator('[data-stat="output-count"]').innerText()) === '3',
    );
    await page.locator('[data-open-json-editor]').click();
    await page.waitForTimeout(500);
    const model = await monacoValue(page, 'alpha_blade.json');
    const doc = JSON.parse(model.value);
    const body = doc['minecraft:recipe_shapeless'];
    check(
      'B',
      '无序配方 JSON 结构保持 Minecraft 实际格式',
      Object.keys(doc).sort().join(',') === 'format_version,minecraft:recipe_shapeless' &&
        JSON.stringify(body.ingredients) === JSON.stringify([{ item: 'minecraft:apple', count: 2 }, { item: 'minecraft:diamond' }]) &&
        body.result.item === 'p1t:alpha_blade' &&
        body.result.count === 3 &&
        JSON.stringify(body.tags) === JSON.stringify(['crafting_table']) &&
        !('pattern' in body) &&
        !('key' in body),
      doc,
    );
    check('B', '页面无运行时错误', state.errors.length === 0 && state.consoleErrors.length === 0, { errors: state.errors, consoleErrors: state.consoleErrors });
  } finally {
    await ctx.close();
  }
}

async function sectionC() {
  const { ctx, page, state } = await launch('p5-c');
  try {
    await openAddon(page);
    await goRecipes(page);
    const existingCard = norm(await page.locator('[data-recipe-card="BP/recipes/alpha_smelt.json"]').innerText());
    check(
      'C',
      '已有熔炼配方列表卡片不显示 ×1',
      (await page.locator('[data-recipe-card="BP/recipes/alpha_smelt.json"]').getAttribute('data-recipe-card-kind')) === 'furnace' &&
        !existingCard.includes('×') &&
        norm(await page.locator('[data-recipe-card="BP/recipes/alpha_smelt.json"] [data-recipe-card-output]').innerText()) === 'p1t:beta_blade',
      existingCard,
    );
    await newRecipe(page);
    await page.locator('[data-recipe-type="furnace"]').click();
    await page.waitForTimeout(250);
    check(
      'C',
      '新建熔炼配方进入独立熔炼结构',
      (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-kind')) === 'furnace' &&
        (await page.locator('[data-kind-change-confirm]').count()) === 0 &&
        (await page.locator('[data-furnace-editor]').isVisible()),
    );
    check('C', '熔炼配方界面没有输出数量字段', (await page.locator('[data-output-count-input]').count()) === 0);
    const editorText0 = norm(await page.locator('[data-recipe-editor]').innerText());
    check('C', '熔炼配方界面不出现无意义 ×1', !/×\s*1/.test(editorText0), editorText0.slice(0, 160));

    await page.locator('[data-recipe-input]').click();
    check('C', '选择器目标切换为熔炼原料', norm(await page.locator('[data-active-target-label]').innerText()) === '熔炼原料');
    await pick(page, 'oak_log', 'minecraft:oak_log');
    check(
      'C',
      '设置熔炼原料并显示图标与 ID',
      (await page.locator('[data-recipe-input]').getAttribute('aria-label')).includes('橡木原木 minecraft:oak_log'),
    );
    await page.locator('[data-recipe-output]').click();
    check('C', '选择器目标切换为熔炼产物', norm(await page.locator('[data-active-target-label]').innerText()) === '产物');
    await pick(page, 'charcoal', 'minecraft:charcoal');
    const outputLabel = await page.locator('[data-recipe-output]').getAttribute('aria-label');
    check(
      'C',
      '设置熔炼产物并固定产出 1 个',
      outputLabel.includes('木炭 minecraft:charcoal') && norm(await page.locator('[data-recipe-output]').innerText()).includes('固定产出 1 个'),
      outputLabel,
    );
    check('C', '熔炼产物选择后自动生成配方 ID', (await page.locator('[data-recipe-identifier-input]').inputValue()) === 'p1t:charcoal');

    check('C', '默认熔炼设备为熔炉', (await page.locator('[data-station-tag="furnace"]').getAttribute('aria-pressed')) === 'true');
    await page.locator('[data-station-tag="furnace"]').click();
    const tagErrors = await waitFor(async () => Number(await page.locator('[data-recipe-validation-status]').getAttribute('data-errors')) >= 1, 4000);
    const tagCodes = await page.locator('[data-recipe-issues] [data-issue-code]').evaluateAll((els) => els.map((e) => e.getAttribute('data-issue-code')));
    check('C', '清空熔炼设备时即时反馈 P0 错误', tagErrors && tagCodes.includes('RECIPE_TAGS'), { tagCodes, summary: norm(await page.locator('[data-recipe-issues]').innerText()) });
    await page.locator('[data-station-tag="blast_furnace"]').click();
    await page.locator('[data-station-tag="smoker"]').click();
    const fixedErrors = await waitFor(async () => (await page.locator('[data-recipe-validation-status]').getAttribute('data-errors')) === '0', 4000);
    const furnaceText = norm(await page.locator('[data-furnace-editor]').innerText());
    check(
      'C',
      '修改熔炼设备标签后校验恢复且结构展示设备',
      fixedErrors && furnaceText.includes('高炉') && furnaceText.includes('烟熏炉') && !furnaceText.includes('尚未选择熔炼设备'),
      furnaceText,
    );
    const editorText1 = norm(await page.locator('[data-recipe-editor]').innerText());
    check('C', '编辑过程中熔炼界面始终不显示 ×1', !/×\s*1/.test(editorText1));

    await page.locator('[data-recipe-save]').click();
    await page.locator('[data-recipe-editor]').waitFor({ state: 'detached' });
    await page.waitForTimeout(450);
    const card = page.locator('[data-recipe-card="BP/recipes/charcoal.json"]');
    await card.waitFor({ state: 'visible' });
    const cardText = norm(await card.innerText());
    check(
      'C',
      '保存后熔炼卡片仅显示产物 ID，不含 ×1',
      (await card.getAttribute('data-recipe-card-kind')) === 'furnace' &&
        norm(await card.locator('[data-recipe-card-output]').innerText()) === 'minecraft:charcoal' &&
        !cardText.includes('×'),
      cardText,
    );
    await openCard(page, 'BP/recipes/charcoal.json');
    check(
      'C',
      '保存后重开熔炼配方完整恢复',
      (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-kind')) === 'furnace' &&
        (await page.locator('[data-recipe-input]').getAttribute('aria-label')).includes('minecraft:oak_log') &&
        (await page.locator('[data-recipe-output]').getAttribute('aria-label')).includes('minecraft:charcoal') &&
        (await page.locator('[data-station-tag="blast_furnace"]').getAttribute('aria-pressed')) === 'true' &&
        (await page.locator('[data-station-tag="smoker"]').getAttribute('aria-pressed')) === 'true' &&
        (await page.locator('[data-station-tag="furnace"]').getAttribute('aria-pressed')) === 'false' &&
        (await page.locator('[data-output-count-input]').count()) === 0 &&
        (await page.locator('[data-recipe-validation-status]').getAttribute('data-errors')) === '0',
    );
    await page.locator('[data-open-json-editor]').click();
    await page.waitForTimeout(500);
    const model = await monacoValue(page, 'charcoal.json');
    const doc = JSON.parse(model.value);
    const body = doc['minecraft:recipe_furnace'];
    check(
      'C',
      '熔炼配方 JSON 不包含 result/count 等多余字段',
      JSON.stringify(body.tags) === JSON.stringify(['blast_furnace', 'smoker']) &&
        body.input === 'minecraft:oak_log' &&
        body.output === 'minecraft:charcoal' &&
        body.description.identifier === 'p1t:charcoal' &&
        !('result' in body) &&
        !('count' in body) &&
        !('pattern' in body),
      doc,
    );
    check('C', '页面无运行时错误', state.errors.length === 0 && state.consoleErrors.length === 0, { errors: state.errors, consoleErrors: state.consoleErrors });
  } finally {
    await ctx.close();
  }
}

async function sectionD() {
  const { ctx, page, state } = await launch('p5-d');
  try {
    await openAddon(page);
    await goRecipes(page);
    await openCard(page, 'BP/recipes/alpha_sword.json');
    const preserved = norm(await page.locator('[data-preserved-fields]').innerText());
    check(
      'D',
      '打开已有配方时提示保留的未识别字段',
      preserved.includes('x:custom_top') && preserved.includes('x:custom_body') && preserved.includes('priority'),
      preserved,
    );
    const search = page.locator('[data-material-picker] input[aria-label="搜索材料"]');
    await search.fill('diamond');
    await page.waitForTimeout(200);
    check(
      'D',
      '材料选择器支持按 ID 搜索',
      (await page.locator('[data-material-picker] button[data-material-id="minecraft:diamond"]').count()) === 1 &&
        (await page.locator('[data-material-picker] [data-material-group="project"]').count()) === 0,
    );
    await search.fill('钻石');
    await page.waitForTimeout(200);
    check('D', '材料选择器支持按中文名称搜索', (await page.locator('[data-material-picker] button[data-material-id="minecraft:diamond"]').count()) === 1);
    await search.fill('阿尔法之刃');
    await page.waitForTimeout(200);
    check(
      'D',
      '材料选择器可按项目物品中文名搜索',
      (await page.locator('[data-material-picker] button[data-material-id="p1t:alpha_blade"][data-material-group="project"]').count()) === 1,
    );
    await search.fill('');
    await page.waitForTimeout(150);
    const category = page.locator('[data-material-picker] select[aria-label="材料分类"]');
    await category.selectOption('gem');
    await page.waitForTimeout(250);
    const gemInfo = await page.locator('[data-material-list] button').evaluateAll((els) =>
      els.map((el) => ({
        group: el.getAttribute('data-material-group'),
        id: el.getAttribute('data-material-id'),
        icon: el.querySelector('[data-material-category]')?.getAttribute('data-material-category') || null,
      })),
    );
    check(
      'D',
      '分类筛选只显示对应分类的原版材料',
      gemInfo.length > 0 && gemInfo.every((entry) => entry.group === 'vanilla' && entry.icon === 'gem'),
      { count: gemInfo.length, sample: gemInfo.slice(0, 4) },
    );
    await category.selectOption('project');
    await page.waitForTimeout(250);
    const projectInfo = await page.locator('[data-material-list] button').evaluateAll((els) =>
      els.map((el) => ({ group: el.getAttribute('data-material-group'), id: el.getAttribute('data-material-id') })),
    );
    check(
      'D',
      '可切换到仅查看项目自定义物品',
      projectInfo.length === 2 && projectInfo.every((entry) => entry.group === 'project') && projectInfo.some((entry) => entry.id === 'p1t:alpha_blade'),
      projectInfo,
    );
    await category.selectOption('all');
    await page.waitForTimeout(200);
    await page.locator('[data-grid-size-option="3"]').click();
    await page.waitForTimeout(200);

    await page.locator('[data-recipe-cell-button="5"]').click();
    await pick(page, 'torch', 'minecraft:torch');
    const cell5 = page.locator('[data-recipe-cell="5"]');
    check(
      'D',
      '选择原版材料：占位图标 + 已知原版状态',
      (await cell5.getAttribute('data-cell-state')) === 'vanilla' &&
        (await cell5.locator('[data-material-texture="placeholder"][data-material-source="vanilla"]').count()) === 1 &&
        norm(await cell5.innerText()).includes('火把'),
      norm(await cell5.innerText()),
    );
    await page.locator('[data-recipe-cell-button="6"]').click();
    await pick(page, 'beta_blade', 'p1t:beta_blade');
    const cell6 = page.locator('[data-recipe-cell="6"]');
    check(
      'D',
      '选择项目物品：真实贴图 + 项目物品状态',
      (await cell6.getAttribute('data-cell-state')) === 'project' &&
        (await cell6.locator('[data-material-texture="project"] img').count()) === 1 &&
        norm(await cell6.innerText()).includes('贝塔之刃'),
      norm(await cell6.innerText()),
    );
    check(
      'D',
      '修改草稿后显示未保存状态',
      norm(await page.locator('[data-recipe-save-status]').innerText()) === '未保存的更改' &&
        (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-dirty')) === 'true',
    );

    const customInput = page.locator('[data-material-picker] input[aria-label="自定义物品 ID"]');
    await customInput.fill('minecraft:not_a_real_item_xyz');
    await page.waitForTimeout(200);
    const unknownStatus = page.locator('[data-custom-id-status="unknown"]');
    await unknownStatus.waitFor({ state: 'visible' });
    const unknownText = norm(await unknownStatus.innerText());
    const useBtn = page.locator('[data-material-picker]').getByRole('button', { name: '使用此 ID' });
    check(
      'D',
      '未收录的原版 ID 明确标记为未知，不伪装成已知原版',
      unknownText.includes('未收录的原版 ID') && unknownText.includes('无法确认') && !unknownText.includes('已知原版') && (await useBtn.isEnabled()),
      unknownText,
    );
    await useBtn.click();
    await page.waitForTimeout(250);
    check(
      'D',
      '使用未知 ID 后材料格状态标记为 unknown',
      (await cell6.getAttribute('data-cell-state')) === 'unknown' &&
        (await cell6.locator('[data-material-source="unknown"]').count()) === 1,
      norm(await cell6.innerText()),
    );

    await customInput.fill('otherpack:magic_dust');
    await page.waitForTimeout(200);
    const customStatus = page.locator('[data-custom-id-status="custom"]');
    await customStatus.waitFor({ state: 'visible' });
    const customText = norm(await customStatus.innerText());
    check(
      'D',
      '自定义 ID 明确标记为自定义并说明校验警告',
      customText.includes('自定义 ID') &&
        customText.includes('校验会给出警告') &&
        !customText.includes('未收录的原版 ID') &&
        !customText.includes('项目物品'),
      customText,
    );
    await useBtn.click();
    await page.waitForTimeout(300);
    check(
      'D',
      '使用自定义 ID 后材料格状态标记为 custom',
      (await cell6.getAttribute('data-cell-state')) === 'custom' &&
        (await cell6.locator('[data-material-source="custom"]').count()) === 1,
    );
    const warnVisible = await waitFor(async () => Number(await page.locator('[data-recipe-validation-status]').getAttribute('data-warnings')) >= 1, 4000);
    const refIssue = page.locator('[data-recipe-issues] button[data-issue-code="RECIPE_ITEM_REFERENCE"]');
    check('D', '自定义 ID 触发 P0 未定义物品警告', warnVisible && (await refIssue.count()) >= 1, norm(await page.locator('[data-recipe-issues]').innerText()));
    await refIssue.first().click();
    await page.waitForTimeout(350);
    const cell6Class = await page.locator('[data-recipe-cell-button="6"]').getAttribute('class');
    check('D', '点击校验问题可定位并高亮对应材料格', cell6Class.includes('ring-amber-300'), cell6Class);

    await customInput.fill('Bad ID');
    await page.waitForTimeout(200);
    const invalidStatus = page.locator('[data-custom-id-status="invalid"]');
    await invalidStatus.waitFor({ state: 'visible' });
    check(
      'D',
      '格式错误的 ID 标记为无法识别且禁止使用',
      norm(await invalidStatus.innerText()).includes('无法识别的 ID') && !(await useBtn.isEnabled()),
      norm(await invalidStatus.innerText()),
    );
    await customInput.fill('');
    await page.waitForTimeout(150);
    check('D', '清空自定义 ID 输入后隐藏状态提示', (await page.locator('[data-custom-id-status]').count()) === 0);

    await page.locator('[data-recipe-back]').click();
    await page.locator('[data-recipe-editor]').waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
    check(
      'D',
      '未保存草稿关闭时确认放弃且不污染原配方',
      state.dialogs.some((msg) => msg.includes('要放弃未保存的配方修改吗')) &&
        norm(await page.locator('[data-recipe-card="BP/recipes/alpha_sword.json"] [data-recipe-card-output]').innerText()) === 'p1t:beta_blade × 2',
      state.dialogs,
    );
    check('D', '页面无运行时错误', state.errors.length === 0 && state.consoleErrors.length === 0, { errors: state.errors, consoleErrors: state.consoleErrors });
  } finally {
    await ctx.close();
  }
}

async function sectionE() {
  const { ctx, page, state } = await launch('p5-e');
  try {
    await openAddon(page);
    await goRecipes(page);
    await openCard(page, 'BP/recipes/alpha_sword.json');
    check(
      'E',
      '编辑已有配方时类型切换入口始终可见',
      (await page.locator('[data-recipe-type-switch]').isVisible()) &&
        (await page.locator('[data-recipe-type="shaped"]').getAttribute('aria-pressed')) === 'true' &&
        norm(await page.locator('[data-recipe-file-name]').innerText()) === 'alpha_sword.json',
    );
    await page.locator('[data-recipe-type="shapeless"]').click();
    const confirm = page.locator('[data-kind-change-confirm]');
    await confirm.waitFor({ state: 'visible' });
    const droppedText = norm(await page.locator('[data-dropped-list]').innerText());
    const changesText = norm(await page.locator('[data-changes-list]').innerText());
    check(
      'E',
      '不兼容转换先展示确认并列出丢失内容',
      droppedText.includes('有序合成的摆放位置') &&
        droppedText.includes('x:custom_body') &&
        changesText.includes('将有序网格转换为无序材料列表（共 3 个材料）') &&
        (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-kind')) === 'shaped',
      { droppedText, changesText },
    );
    await page.locator('[data-kind-change-cancel]').click();
    await confirm.waitFor({ state: 'detached' });
    check(
      'E',
      '取消转换后配方保持原类型与原数据',
      (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-kind')) === 'shaped' &&
        (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-dirty')) === 'false',
    );

    await page.locator('[data-recipe-type="shapeless"]').click();
    await confirm.waitFor({ state: 'visible' });
    await page.locator('[data-kind-change-confirm-button]').click();
    await confirm.waitFor({ state: 'detached' });
    await page.waitForTimeout(250);
    const notice = norm(await page.locator('[data-recipe-kind-notice]').innerText());
    check(
      'E',
      '确认后执行类型转换并显示迁移说明',
      (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-kind')) === 'shapeless' &&
        notice.includes('已切换为「无序合成」') &&
        (await page.locator('[data-ingredient-list] li').count()) === 3 &&
        (await page.locator('[data-ingredient-button="0"]').getAttribute('aria-label')).includes('p1t:alpha_blade') &&
        (await page.locator('[data-ingredient-button="1"]').getAttribute('aria-label')).includes('minecraft:stick') &&
        (await page.locator('[data-ingredient-button="2"]').getAttribute('aria-label')).includes('minecraft:stick'),
      notice,
    );
    await page.locator('[data-toggle-json-preview]').click();
    await page.waitForTimeout(200);
    const converted = JSON.parse(await page.locator('[data-recipe-json-preview]').innerText());
    const convertedBody = converted['minecraft:recipe_shapeless'];
    check(
      'E',
      '转换后的文档保留顶层与 description 扩展字段且只含一种配方',
      converted['x:custom_top']?.keep === true &&
        converted['minecraft:recipe_shaped'] === undefined &&
        convertedBody.description.priority === 3 &&
        convertedBody.description.identifier === 'p1t:alpha_sword' &&
        JSON.stringify(convertedBody.ingredients) === JSON.stringify([{ item: 'p1t:alpha_blade' }, { item: 'minecraft:stick' }, { item: 'minecraft:stick' }]) &&
        convertedBody.result.item === 'p1t:beta_blade' &&
        convertedBody.result.count === 2 &&
        !('x:custom_body' in convertedBody),
      converted,
    );
    await page.locator('[data-recipe-undo]').click();
    await page.waitForTimeout(300);
    const restoredPattern = await patternJson(page);
    const restoredKeys = await keyMap(page);
    const restoredPreview = JSON.parse(await page.locator('[data-recipe-json-preview]').innerText());
    check(
      'E',
      '撤销类型转换后恢复原有序配方、原符号与原始数据',
      (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-kind')) === 'shaped' &&
        JSON.stringify(restoredPattern) === JSON.stringify(['#S', ' S']) &&
        restoredKeys.some((entry) => entry.symbol === '#' && entry.item === 'p1t:alpha_blade') &&
        restoredKeys.some((entry) => entry.symbol === 'S' && entry.item === 'minecraft:stick') &&
        restoredPreview['minecraft:recipe_shaped'].x_custom_body === undefined &&
        restoredPreview['minecraft:recipe_shaped']['x:custom_body'] === 'keep-body' &&
        restoredPreview['minecraft:recipe_shaped'].description.priority === 3 &&
        restoredPreview['minecraft:recipe_shaped'].result.count === 2 &&
        (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-dirty')) === 'false',
      { restoredPattern, restoredKeys },
    );
    check(
      'E',
      '撤销转换后保留字段提示恢复',
      norm(await page.locator('[data-preserved-fields]').innerText()).includes('x:custom_body'),
    );

    await page.locator('[data-recipe-new]').click();
    await page.locator('[data-recipe-editor]').waitFor({ state: 'visible' });
    await page.waitForTimeout(250);
    await page.locator('[data-recipe-type="shapeless"]').click();
    await page.waitForTimeout(200);
    await page.locator('[data-add-ingredient]').click();
    await pick(page, 'stick', 'minecraft:stick');
    await page.locator('[data-recipe-output-preview] button').click();
    await pick(page, 'torch', 'minecraft:torch');
    await page.locator('[data-recipe-type="shaped"]').click();
    await page.waitForTimeout(350);
    const compatNotice = norm(await page.locator('[data-recipe-kind-notice]').innerText());
    check(
      'E',
      '兼容转换无需确认即可迁移为有序合成',
      (await page.locator('[data-kind-change-confirm]').count()) === 0 &&
        (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-kind')) === 'shaped' &&
        compatNotice.includes('已切换为「有序合成」') &&
        compatNotice.includes('将无序材料列表按顺序放入 3×3 网格（共 1 格）') &&
        (await page.locator('[data-recipe-cell="0"]').getAttribute('data-cell-state')) === 'vanilla' &&
        norm(await page.locator('[data-recipe-cell="0"]').innerText()).includes('木棍') &&
        (await page.locator('[data-shaped-grid]').getAttribute('data-grid-size')) === '1' &&
        (await page.locator('[data-recipe-cell]').count()) === 1,
      compatNotice,
    );
    await page.locator('[data-recipe-undo]').click();
    await page.waitForTimeout(250);
    check(
      'E',
      '撤销兼容转换回到无序配方',
      (await page.locator('[data-recipe-editor]').getAttribute('data-recipe-kind')) === 'shapeless' &&
        (await page.locator('[data-ingredient-list] li').count()) === 1 &&
        (await page.locator('[data-ingredient-button="0"]').getAttribute('aria-label')).includes('minecraft:stick'),
    );

    await page.locator('[data-recipe-back]').click();
    await page.locator('[data-recipe-editor]').waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
    check('E', '放弃新配方草稿时弹出确认', state.dialogs.some((msg) => msg.includes('要放弃未保存的配方修改吗')), state.dialogs);
    await openCard(page, 'BP/recipes/alpha_sword.json');
    await page.locator('[data-open-json-editor]').click();
    await page.waitForTimeout(500);
    const model = await monacoValue(page, 'alpha_sword.json');
    const original = JSON.parse(model.value);
    const body = original['minecraft:recipe_shaped'];
    check(
      'E',
      '类型切换与撤销过程未破坏原配方文件数据',
      original['x:custom_top']?.keep === true &&
        body['x:custom_body'] === 'keep-body' &&
        body.description.priority === 3 &&
        JSON.stringify(body.pattern) === JSON.stringify(['#S', ' S']) &&
        body.key['#'].item === 'p1t:alpha_blade' &&
        body.key.S.item === 'minecraft:stick' &&
        body.result.item === 'p1t:beta_blade' &&
        body.result.count === 2,
      original,
    );
    check('E', '页面无运行时错误', state.errors.length === 0 && state.consoleErrors.length === 0, { errors: state.errors, consoleErrors: state.consoleErrors });
  } finally {
    await ctx.close();
  }
}

async function sectionF() {
  const { ctx, page, state } = await launch('p5-f');
  try {
    await openAddon(page);
    const footerBtn = page.locator('footer button').filter({ hasText: /校验通过|个错误|个警告/ }).first();
    await footerBtn.click();
    const validationDialog = page.locator('dialog[aria-label="项目校验"]');
    await validationDialog.waitFor({ state: 'visible' });
    const validationText = norm(await validationDialog.innerText());
    check('F', 'P0 项目校验面板正常显示通过状态', validationText.includes('行为包和资源包已通过校验。'), validationText.slice(0, 140));
    await validationDialog.locator('button[aria-label="关闭"]').click();
    await validationDialog.waitFor({ state: 'detached' });

    const sidebar = page.locator('nav[aria-label="工作台导航"]');
    await sidebar.locator('button[aria-label="物品"]').click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /阿尔法之刃/ }).first().click();
    await page.locator('section[aria-label="物品预览"]').waitFor({ state: 'visible' });
    check('F', '物品编辑器回归正常', (await page.getByRole('button', { name: '可视化', exact: true }).count()) >= 1 && (await page.getByRole('button', { name: 'JSON', exact: true }).count()) >= 1);
    await sidebar.locator('button[aria-label="贴图编辑器"]').click();
    await page.waitForTimeout(700);
    const texBody = norm(await page.locator('body').innerText());
    check('F', '贴图编辑器回归正常', texBody.includes('贴图编辑器') && texBody.includes('上传 PNG') && /\d+ 项/.test(texBody), texBody.slice(0, 160));

    await sidebar.locator('button[aria-label="项目文件"]').click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'alpha_sword.json', exact: true }).click();
    await page.waitForTimeout(600);
    const beforeModel = await monacoValue(page, 'alpha_sword.json');
    check(
      'F',
      'Monaco JSON 编辑正常加载配方文件',
      !!beforeModel && beforeModel.value.includes('minecraft:recipe_shaped') && beforeModel.value.includes('x:custom_body'),
      beforeModel ? beforeModel.uri : 'no model',
    );
    const edited = JSON.parse(beforeModel.value);
    edited['minecraft:recipe_shaped'].result.count = 3;
    edited['x:json_edit'] = 'from-json';
    await setMonacoValue(page, JSON.stringify(edited, null, 2));

    await sidebar.locator('button[aria-label="合成配方"]').click();
    await page.waitForTimeout(500);
    const card = page.locator('[data-recipe-card="BP/recipes/alpha_sword.json"]');
    const syncedOut = await waitFor(async () => {
      const t = norm(await card.locator('[data-recipe-card-output]').innerText());
      return t === 'p1t:beta_blade × 3' ? t : false;
    }, 4000);
    check('F', 'JSON 编辑结果同步到配方列表', syncedOut === 'p1t:beta_blade × 3', syncedOut);
    await openCard(page, 'BP/recipes/alpha_sword.json');
    check(
      'F',
      'JSON 编辑结果双向同步到可视化编辑器',
      norm(await page.locator('[data-output-preview-count]').innerText()) === '× 3' &&
        norm(await page.locator('[data-preserved-fields]').innerText()).includes('x:json_edit'),
    );
    await page.locator('[data-output-count-input]').fill('5');
    await page.waitForTimeout(200);
    await page.locator('[data-recipe-save]').click();
    await page.locator('[data-recipe-editor]').waitFor({ state: 'detached' });
    await page.waitForTimeout(450);
    check('F', '可视化修改保存后列表显示新数量', norm(await card.locator('[data-recipe-card-output]').innerText()) === 'p1t:beta_blade × 5');
    await openCard(page, 'BP/recipes/alpha_sword.json');
    await page.locator('[data-open-json-editor]').click();
    await page.waitForTimeout(600);
    const savedModel = await monacoValue(page, 'alpha_sword.json');
    const savedDoc = JSON.parse(savedModel.value);
    const savedBody = savedDoc['minecraft:recipe_shaped'];
    check(
      'F',
      '可视化修改写回 JSON 并保留全部未识别字段',
      savedBody.result.count === 5 &&
        savedBody.result.item === 'p1t:beta_blade' &&
        savedDoc['x:custom_top']?.keep === true &&
        savedDoc['x:json_edit'] === 'from-json' &&
        savedBody['x:custom_body'] === 'keep-body' &&
        savedBody.description.priority === 3 &&
        JSON.stringify(savedBody.pattern) === JSON.stringify(['#S', ' S']) &&
        savedBody.key['#'].item === 'p1t:alpha_blade' &&
        savedBody.key.S.item === 'minecraft:stick',
      savedDoc,
    );

    await sidebar.locator('button[aria-label="合成配方"]').click();
    await page.waitForTimeout(500);
    await page.locator('header button[aria-label="撤销"]').click();
    const undone = await waitFor(async () => norm(await card.locator('[data-recipe-card-output]').innerText()) === 'p1t:beta_blade × 3', 4000);
    check('F', '全局撤销回退配方保存', undone, norm(await card.locator('[data-recipe-card-output]').innerText()));
    await page.locator('header button[aria-label="重做"]').click();
    const redone = await waitFor(async () => norm(await card.locator('[data-recipe-card-output]').innerText()) === 'p1t:beta_blade × 5', 4000);
    check('F', '全局重做恢复配方保存', redone, norm(await card.locator('[data-recipe-card-output]').innerText()));

    const autosaved = await waitFor(async () => {
      const projects = await dumpProjects(page);
      return Object.values(projects).some((project) => {
        const file = project?.snapshot?.files?.['BP/recipes/alpha_sword.json'];
        if (!file || file.kind !== 'text') return false;
        try {
          const doc = JSON.parse(file.content);
          return doc['minecraft:recipe_shaped']?.result?.count === 5 && doc['x:json_edit'] === 'from-json';
        } catch {
          return false;
        }
      });
    }, 5000);
    check('F', '自动保存将最新配方写入 IndexedDB', autosaved);

    const exportBtn = page.locator('header button').filter({ hasText: /导出/ }).first();
    const downloadPromise = page.waitForEvent('download', { timeout: 20000 });
    await exportBtn.click();
    await page.waitForTimeout(700);
    const exportDialog = page.locator('dialog[aria-label="导出前检查"]');
    if (await exportDialog.count()) {
      const still = exportDialog.getByRole('button', { name: /仍然导出|导出/ }).last();
      await still.click();
    }
    const download = await downloadPromise;
    const exportPath = TMP + '/export-p5.mcaddon';
    await download.saveAs(exportPath);
    const exportedRaw = execSync(`unzip -p "${exportPath}" BP/recipes/alpha_sword.json`, { encoding: 'utf8' });
    const exported = JSON.parse(exportedRaw);
    const listed = execSync(`unzip -l "${exportPath}"`, { encoding: 'utf8' });
    check(
      'F',
      '导出 .mcaddon 包含最新配方与未识别字段',
      exported['minecraft:recipe_shaped'].result.count === 5 &&
        exported['x:json_edit'] === 'from-json' &&
        exported['x:custom_top']?.keep === true &&
        exported['minecraft:recipe_shaped']['x:custom_body'] === 'keep-body' &&
        listed.includes('BP/recipes/alpha_smelt.json') &&
        listed.includes('BP/recipes/beta_mix.json') &&
        listed.includes('BP/recipes/alpha_sword.json'),
      { exported, files: listed.split('\n').filter((l) => l.includes('recipes/')) },
    );

    await page.locator('header button[aria-label="项目管理"]').click();
    const projectDialog = page.locator('dialog[aria-label="项目管理"]');
    await projectDialog.waitFor({ state: 'visible' });
    await projectDialog.getByRole('button', { name: '历史版本' }).click();
    const historyDialog = page.locator('dialog[aria-label="历史版本"]');
    await historyDialog.waitFor({ state: 'visible' });
    await historyDialog.locator('select').waitFor({ state: 'visible' });
    await page.waitForTimeout(600);
    const historySelect = historyDialog.locator('select');
    const optionValues = await historySelect.locator('option').evaluateAll((els) => els.map((e) => e.value));
    let restoredVersion = false;
    for (const value of optionValues) {
      await historySelect.selectOption(value);
      await page.waitForTimeout(500);
      const btn = historyDialog.getByRole('button', { name: '恢复此版本' });
      if (await btn.isVisible().catch(() => false)) {
        await btn.click();
        await historyDialog.getByRole('button', { name: '确认恢复' }).click();
        restoredVersion = true;
        break;
      }
    }
    check('F', '历史版本面板列出可恢复的差异版本', restoredVersion && optionValues.length >= 1, { optionValues });
    await historyDialog.waitFor({ state: 'detached' });
    await page.waitForTimeout(700);
    await goRecipes(page);
    const restoredOut = await waitFor(async () => {
      const t = norm(await page.locator('[data-recipe-card="BP/recipes/alpha_sword.json"] [data-recipe-card-output]').innerText());
      return t && t !== 'p1t:beta_blade × 5' ? t : false;
    }, 4000);
    check('F', '历史版本恢复可回退配方修改', !!restoredOut && restoredOut !== 'p1t:beta_blade × 5', restoredOut);
    check('F', '页面无运行时错误', state.errors.length === 0 && state.consoleErrors.length === 0, { errors: state.errors, consoleErrors: state.consoleErrors });
  } finally {
    await ctx.close();
  }
}

(async () => {
  const only = (process.env.ONLY || 'ABCDEF').split('');
  fs.mkdirSync(OUT, { recursive: true });
  if (only.includes('A')) await sectionA();
  if (only.includes('B')) await sectionB();
  if (only.includes('C')) await sectionC();
  if (only.includes('D')) await sectionD();
  if (only.includes('E')) await sectionE();
  if (only.includes('F')) await sectionF();
  fs.writeFileSync(OUT + '/e2e-core-results.json', JSON.stringify(results, null, 2));
  const passed = results.filter((r) => r.pass).length;
  console.log(`\n== SUMMARY: ${passed}/${results.length} passed ==`);
  for (const section of ['A', 'B', 'C', 'D', 'E', 'F']) {
    const list = results.filter((r) => r.section === section);
    if (list.length) console.log(`${section}: ${list.filter((r) => r.pass).length}/${list.length}`);
  }
  if (passed !== results.length) process.exitCode = 1;
})().catch((err) => {
  console.error('SCRIPT ERROR', err);
  process.exitCode = 2;
});
