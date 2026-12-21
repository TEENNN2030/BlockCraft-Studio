const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const EXE = 'C:/Users/ten/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe';
const ROOT = 'A:/YY/BlockCraft-Studio';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173';
const OUT = ROOT + '/ux-review/p1-recipe-editor';
const ADDON = OUT + '/verify-p1r.mcaddon';
const PROFILE_ROOT = 'C:/Users/ten/AppData/Local/Temp/ux-profiles';
const norm = (s) => String(s).replace(/\s+/g, ' ').trim();

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];

const results = [];
function check(section, name, pass, detail = '') {
  const d = typeof detail === 'string' ? detail : JSON.stringify(detail);
  results.push({ section, name, pass: !!pass, detail: d });
  console.log(`${pass ? 'PASS' : 'FAIL'} [${section}] ${name}${detail ? ' :: ' + d.slice(0, 220) : ''}`);
}

async function waitFor(fn, timeout = 6000, interval = 120) {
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

async function launch(profile, viewport) {
  const dir = path.join(PROFILE_ROOT, profile);
  fs.rmSync(dir, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: EXE,
    headless: true,
    viewport,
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

async function openAddon(page) {
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await page.locator('input[type=file][accept*=".mcaddon"]').setInputFiles(ADDON);
  await page.waitForFunction(() => document.querySelector('header')?.innerText.includes('贴图验收工程'), null, { timeout: 15000 });
  await page.waitForTimeout(700);
}

async function goRecipes(page, width) {
  if (width >= 768) {
    await page.locator('nav[aria-label="工作台导航"] button[aria-label="合成配方"]').click();
  } else {
    await page.locator('nav[aria-label="底部导航"] button').filter({ hasText: '创作' }).click();
    const sheet = page.locator('dialog[open]');
    await sheet.getByRole('button', { name: '合成配方', exact: true }).click();
  }
  await page.waitForTimeout(500);
}

async function overflowInfo(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const editor = document.querySelector('[data-recipe-editor]');
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      docScroll: doc.scrollWidth,
      bodyScroll: body.scrollWidth,
      editorScroll: editor ? editor.scrollWidth : null,
      editorClient: editor ? editor.clientWidth : null,
    };
  });
}

function noOverflow(info) {
  if (info.docScroll > info.vw + 1) return false;
  if (info.bodyScroll > info.vw + 1) return false;
  if (info.editorScroll != null && info.editorClient != null && info.editorScroll > info.editorClient + 1) return false;
  return true;
}

async function boxInside(page, selector, vw, vh) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) return { ok: false, box: null };
  const ok = box.x >= -1 && box.y >= -1 && box.x + box.width <= vw + 1 && box.y + box.height <= vh + 1;
  return { ok, box };
}

async function pickerVisibleAndNotOccluded(page, vw, vh) {
  const picker = page.locator('[data-material-picker]');
  if (!(await picker.isVisible())) return { ok: false, reason: 'picker hidden' };
  const box = await picker.boundingBox();
  if (!box) return { ok: false, reason: 'no box' };
  const within = box.x >= -1 && box.x + box.width <= vw + 1;
  const search = picker.locator('input[aria-label="搜索材料"]');
  const searchBox = await search.boundingBox();
  if (!searchBox) return { ok: false, reason: 'search hidden', box };
  const cx = searchBox.x + searchBox.width / 2;
  const cy = searchBox.y + searchBox.height / 2;
  const hit = await page.evaluate(
    ({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return !!el?.closest('[data-material-picker]');
    },
    { x: cx, y: cy },
  );
  return { ok: within && hit, box, within, hit };
}

async function testViewport(viewport) {
  const tag = `${viewport.width}x${viewport.height}`;
  const { ctx, page, state } = await launch(`p5-g-${tag}`, viewport);
  try {
    await openAddon(page);
    await goRecipes(page, viewport.width);
    await page.locator('[data-recipe-card]').first().waitFor({ state: 'visible' });
    const listInfo = await overflowInfo(page);
    check('G', `${tag} 配方列表无横向溢出`, noOverflow(listInfo), listInfo);
    await page.screenshot({ path: `${OUT}/responsive-${tag}-list.png` });

    await page.locator('[data-recipe-card="BP/recipes/alpha_sword.json"] > button').first().click();
    await page.locator('[data-recipe-editor]').waitFor({ state: 'visible' });
    await page.waitForTimeout(350);
    const editorInfo = await overflowInfo(page);
    check('G', `${tag} 配方工作区无横向溢出`, noOverflow(editorInfo), editorInfo);
    check(
      'G',
      `${tag} 配方头部关键操作按钮可见且在视口内`,
      (await page.locator('[data-recipe-save]').isVisible()) &&
        (await page.locator('[data-recipe-type-switch]').isVisible()) &&
        (await page.locator('[data-recipe-back]').isVisible()) &&
        (await page.locator('[data-recipe-identifier-input]').isVisible()) &&
        (await boxInside(page, '[data-recipe-save]', viewport.width, viewport.height)).ok &&
        (await boxInside(page, '[data-recipe-type-switch]', viewport.width, viewport.height)).ok &&
        (await boxInside(page, '[data-recipe-back]', viewport.width, viewport.height)).ok,
      {
        save: await boxInside(page, '[data-recipe-save]', viewport.width, viewport.height),
        type: await boxInside(page, '[data-recipe-type-switch]', viewport.width, viewport.height),
      },
    );

    const narrow = viewport.width < 1024;
    if (!narrow) {
      check(
        'G',
        `${tag} 宽屏三栏布局：文件列表/结构/属性同时可见`,
        (await page.locator('[data-recipe-file-list]').isVisible()) &&
          (await page.locator('[data-recipe-structure-pane]').isVisible()) &&
          (await page.locator('[data-recipe-inspector]').isVisible()) &&
          !(await page.locator('[data-mobile-tab="structure"]').isVisible()) &&
          !(await page.locator('[data-mobile-tab="inspector"]').isVisible()),
      );
      const picker = await pickerVisibleAndNotOccluded(page, viewport.width, viewport.height);
      check('G', `${tag} 材料选择器可见且未被遮挡`, picker.ok, picker);
      await page.screenshot({ path: `${OUT}/responsive-${tag}-editor.png` });
    } else {
      check(
        'G',
        `${tag} 窄屏默认显示结构分栏，属性面板可切换`,
        (await page.locator('[data-mobile-tab="structure"]').isVisible()) &&
          (await page.locator('[data-mobile-tab="inspector"]').isVisible()) &&
          (await page.locator('[data-recipe-structure-pane]').isVisible()) &&
          !(await page.locator('[data-recipe-inspector]').isVisible()) &&
          !(await page.locator('[data-recipe-file-list]').isVisible()),
      );
      await page.screenshot({ path: `${OUT}/responsive-${tag}-editor.png` });
      await page.locator('[data-mobile-tab="inspector"]').click();
      await page.waitForTimeout(300);
      const inspectorInfo = await overflowInfo(page);
      const picker = await pickerVisibleAndNotOccluded(page, viewport.width, viewport.height);
      check(
        'G',
        `${tag} 材料与属性分栏：无横向溢出且选择器不被遮挡`,
        noOverflow(inspectorInfo) &&
          (await page.locator('[data-recipe-inspector]').isVisible()) &&
          !(await page.locator('[data-recipe-structure-pane]').isVisible()) &&
          picker.ok,
        { inspectorInfo, picker },
      );
      await page.screenshot({ path: `${OUT}/responsive-${tag}-inspector.png` });

      await page.locator('[data-mobile-tab="structure"]').click();
      await page.waitForTimeout(250);
      const cell = page.locator('[data-recipe-cell-button="3"]');
      await cell.click();
      await page.waitForTimeout(350);
      check(
        'G',
        `${tag} 点击材料格自动切到材料分栏并显示目标`,
        (await page.locator('[data-recipe-inspector]').isVisible()) &&
          norm(await page.locator('[data-active-target-label]').innerText()).includes('材料格 第 2 行第 1 列'),
      );
      await page.locator('[data-material-picker] input[aria-label="搜索材料"]').fill('torch');
      await page.waitForTimeout(200);
      await page.locator('[data-material-picker] button[data-material-id="minecraft:torch"]').click();
      await page.waitForTimeout(350);
      check(
        'G',
        `${tag} 窄屏选择材料后返回结构分栏并显示结果`,
        (await page.locator('[data-recipe-structure-pane]').isVisible()) &&
          !(await page.locator('[data-recipe-inspector]').isVisible()) &&
          (await page.locator('[data-recipe-cell="3"]').getAttribute('data-cell-state')) === 'vanilla' &&
          norm(await page.locator('[data-recipe-cell="3"]').innerText()).includes('火把'),
        norm(await page.locator('[data-recipe-cell="3"]').innerText()),
      );
      const afterPickInfo = await overflowInfo(page);
      check('G', `${tag} 选择材料后仍无横向溢出`, noOverflow(afterPickInfo), afterPickInfo);
      await page.locator('[data-recipe-back]').click();
      await page.locator('[data-recipe-editor]').waitFor({ state: 'detached' });
      await page.waitForTimeout(300);
    }
    check('G', `${tag} 页面无运行时错误`, state.errors.length === 0 && state.consoleErrors.length === 0, { errors: state.errors, consoleErrors: state.consoleErrors });
  } finally {
    await ctx.close();
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const viewport of VIEWPORTS) {
    console.log(`\n--- ${viewport.width}x${viewport.height} ---`);
    await testViewport(viewport);
  }
  fs.writeFileSync(OUT + '/e2e-responsive-results.json', JSON.stringify(results, null, 2));
  const passed = results.filter((r) => r.pass).length;
  console.log(`\n== RESPONSIVE SUMMARY: ${passed}/${results.length} passed ==`);
  if (passed !== results.length) process.exitCode = 1;
})().catch((err) => {
  console.error('SCRIPT ERROR', err);
  process.exitCode = 2;
});
