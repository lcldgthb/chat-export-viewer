#!/usr/bin/env node
// Real-browser verification for LocalChatArchive using Playwright (Chromium).
// Usage: LCA_PLAYWRIGHT=<dir with node_modules/playwright-core> node scripts/browser-check.mjs \
//          --reader <reader-only output> --full <reader+insights output> [--screenshots <dir>]
// Only file:// pages generated from the fictional demo are opened; all non-file requests are recorded and fail the run.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}
const readerDir = arg('--reader');
const fullDir = arg('--full');
const shotsDir = arg('--screenshots');
if (!readerDir || !fullDir) {
  console.error('用法：node scripts/browser-check.mjs --reader <仅还原输出> --full <分析输出> [--screenshots <目录>]');
  process.exit(2);
}

function loadPlaywright() {
  const bases = [];
  if (process.env.LCA_PLAYWRIGHT) bases.push(path.join(process.env.LCA_PLAYWRIGHT, 'package.json'));
  for (const base of bases) {
    try { return createRequire(base)('playwright-core'); } catch { /* try next */ }
  }
  try { return createRequire(import.meta.url)('playwright-core'); } catch { /* not installed in repo (expected) */ }
  return null;
}

function findChromium() {
  const candidates = [
    process.env.LCA_CHROMIUM,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  const pwCache = process.env.PLAYWRIGHT_BROWSERS_PATH || (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'ms-playwright') : null);
  if (pwCache && fs.existsSync(pwCache)) {
    for (const name of fs.readdirSync(pwCache)) {
      if (name.startsWith('chromium_headless_shell-')) {
        for (const rel of ['chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-headless-shell-mac-arm64/chrome-headless-shell']) {
          candidates.push(path.join(pwCache, name, rel));
        }
      }
    }
  }
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  return null;
}

const pw = loadPlaywright();
if (!pw) {
  console.error('SKIP：未找到 playwright-core。设置 LCA_PLAYWRIGHT 指向包含 node_modules/playwright-core 的目录后重试。');
  process.exit(2);
}
const executablePath = findChromium();
if (!executablePath) {
  console.error('SKIP：未找到可用的 Chromium / Chrome / Edge 可执行文件。');
  process.exit(2);
}

const checks = [];
const failures = [];
const consoleErrors = [];
const pageErrors = [];
const networkRequests = [];
function ok(cond, name, detail = '') {
  checks.push({ name, passed: !!cond, detail });
  if (!cond) failures.push(`${name}${detail ? '：' + detail : ''}`);
}
const fileUrl = p => pathToFileURL(path.resolve(p)).href;

const browser = await pw.chromium.launch({ executablePath, headless: true, args: ['--allow-file-access-from-files'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, offline: true });
const page = await context.newPage();
page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
page.on('pageerror', err => pageErrors.push(String(err && err.message || err)));
page.on('request', req => {
  const url = req.url();
  if (!/^(file:|data:|about:|blob:)/i.test(url)) networkRequests.push(url);
});

async function frameDocument() {
  for (let i = 0; i < 40; i++) {
    const frames = page.frames().filter(f => /\/pages\/.+\.html/.test(f.url()));
    if (frames.length) {
      const f = frames[frames.length - 1];
      try { if (await f.$('.user-message, .assistant-message, .page-note')) return f; } catch { /* navigating */ }
    }
    await page.waitForTimeout(100);
  }
  throw new Error('阅读区 iframe 未加载');
}

try {
  if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

  // ---------- 1. reader-only archive ----------
  await page.goto(fileUrl(path.join(readerDir, 'index.html')), { waitUntil: 'load' });
  ok((await page.title()).includes('LocalChatArchive'), 'reader: title');
  ok((await page.locator('.chat-item').count()) === 3, 'reader: catalog lists 3 demo conversations');
  ok((await page.locator('.insights-link').count()) === 0, 'reader-only: no insights link shown');
  ok(!(await page.content()).includes('insights/index.html'), 'reader-only: HTML has no report link');
  let frame = await frameDocument();
  await frame.waitForSelector('.user-message');
  ok((await frame.locator('.assistant-message, .user-message').count()) > 0, 'reader: messages visible in iframe');

  // Search and jump to a message in another conversation.
  await page.fill('#search-input', '互斥锁');
  await page.waitForSelector('.search-result');
  ok((await page.locator('.search-result').count()) > 0, 'reader: full-text search returns results');
  await page.locator('.search-result').first().click();
  await page.waitForFunction(() => {
    const f = document.querySelector('#chat-frame');
    try { return f && /demo-algo/.test(f.contentWindow.location.href); } catch { return false; }
  });
  frame = await frameDocument();
  await frame.waitForSelector('mark.search-hit');
  ok((await frame.locator('mark.search-hit').count()) > 0, 'reader: search hit is highlighted after jump');
  ok((await frame.locator('mark.search-hit').first().textContent()).includes('互斥锁'), 'reader: highlight lands on the right message');

  // Rich content: code, KaTeX, SVG zoom, interactive widget, image, placeholders, branch.
  ok((await frame.locator('.code-block').count()) >= 1, 'reader: code blocks rendered');
  const codeOverflow = await frame.evaluate(() => {
    const pre = document.querySelector('.code-block pre');
    return pre ? { sw: pre.scrollWidth, cw: pre.clientWidth, ox: getComputedStyle(pre).overflowX } : null;
  });
  ok(codeOverflow && ['auto', 'scroll'].includes(codeOverflow.ox), 'reader: code block has its own horizontal scroll', JSON.stringify(codeOverflow));
  await frame.waitForFunction(() => document.querySelectorAll('.katex').length > 0, null, { timeout: 5000 });
  ok((await frame.locator('.katex').count()) > 0, 'reader: KaTeX formulas rendered offline');
  const svg = frame.locator('svg.original-diagram').first();
  await svg.scrollIntoViewIfNeeded();
  await svg.click();
  ok(await frame.locator('#figure-dialog[open]').count() === 1, 'reader: SVG diagram opens zoom dialog');
  await frame.locator('#figure-dialog [data-close]').click();
  ok(await frame.locator('#figure-dialog[open]').count() === 0, 'reader: zoom dialog closes');

  const stepText = frame.locator('.ui-card .ui-text').first();
  const beforeStep = await stepText.textContent();
  await frame.getByRole('button', { name: '下一步' }).click();
  await frame.waitForFunction((prev) => {
    const el = document.querySelector('.ui-card .ui-text');
    return el && el.textContent !== prev;
  }, beforeStep, { timeout: 3000 });
  ok((await stepText.textContent()) !== beforeStep, 'reader: interactive widget updates locally');
  await frame.locator('#restore').click();
  ok((await stepText.textContent()) === beforeStep, 'reader: restore exported state');

  const imgInfo = await frame.evaluate(() => {
    const img = document.querySelector('img.chat-image');
    return img ? { complete: img.complete, w: img.naturalWidth, src: img.getAttribute('src') } : null;
  });
  ok(imgInfo && imgInfo.w > 0, 'reader: local attachment image loads', JSON.stringify(imgInfo));
  ok((await frame.locator('.missing-media, .missing-attachment').count()) > 0, 'reader: missing resources show placeholders');
  const branches = frame.locator('details.other-branches');
  ok((await branches.count()) === 1, 'reader: branch section present');
  await branches.locator('summary').click();
  ok(await frame.locator('.branch-message').first().isVisible(), 'reader: branch expands on demand');
  ok((await frame.locator('.branch-message').count()) === 1, 'reader: branch messages preserved separately');

  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'reader-desktop.png') });

  // Back to reader index, open insights via the sidebar link.
  await page.goto(fileUrl(path.join(fullDir, 'index.html')), { waitUntil: 'load' });
  ok((await page.locator('.insights-link').count()) === 1, 'full: insights link shown');
  await page.locator('.insights-link').click();
  await page.waitForURL(/\/insights\/index\.html$/);
  ok(true, 'full: sidebar link opens report');

  // ---------- 2. insights report ----------
  ok((await page.title()).includes('本地分析报告'), 'insights: title');
  ok((await page.locator('svg.chart').count()) >= 5, 'insights: static SVG charts rendered');
  ok((await page.locator('#obs-ask_principle').count()) === 1, 'insights: thinking observation card present');
  ok((await page.locator('#obs-ask_practice').count()) === 1, 'insights: learning observation card present');
  ok((await page.locator('a[href^="../pages/"]').count()) >= 2, 'insights: evidence links to reader pages');
  const overflowReport = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(overflowReport <= 1, 'insights: no horizontal overflow on desktop', String(overflowReport));
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'insights-report.png'), fullPage: false });

  const firstEvidence = page.locator('a[href^="../pages/"]').first();
  const href = await firstEvidence.getAttribute('href');
  await firstEvidence.click();
  await page.waitForURL(/\/pages\/.+\.html#m\d+$/);
  const expectedSuffix = href.replace(/^\.\.\//, '');
  ok(page.url().endsWith(expectedSuffix), 'insights: evidence link jumps to the exact anchor', href);
  const anchorId = href.split('#')[1];
  let focused = { exists: false, focused: false };
  for (let i = 0; i < 30; i++) {
    focused = await page.evaluate(id => {
      const el = document.getElementById(id);
      return el ? { exists: true, focused: el.classList.contains('search-focus') || !!el.querySelector('.search-focus') } : { exists: false };
    }, anchorId);
    if (focused.exists && focused.focused) break;
    await page.waitForTimeout(100);
  }
  ok(focused.exists && focused.focused, 'insights: jumped message is highlighted');
  await page.goBack();
  await page.waitForURL(/\/insights\/index\.html$/);
  await page.locator('a[href="../index.html"]').first().click();
  await page.waitForURL(/\/index\.html$/);
  ok(true, 'insights: back link returns to reader');

  // ---------- 3. mobile narrow viewport ----------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(fileUrl(path.join(fullDir, 'index.html')), { waitUntil: 'load' });
  const readerOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(readerOverflow <= 1, 'mobile: reader index has no horizontal overflow', String(readerOverflow));
  await page.locator('#mobile-menu').click();
  ok(await page.locator('#sidebar').isVisible(), 'mobile: sidebar opens from menu button');
  frame = await frameDocument();
  const frameOverflow = await frame.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(frameOverflow <= 1, 'mobile: conversation page has no horizontal overflow', String(frameOverflow));
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'reader-mobile.png') });
  await page.goto(fileUrl(path.join(fullDir, 'insights', 'index.html')), { waitUntil: 'load' });
  const reportOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(reportOverflow <= 1, 'mobile: insights report has no horizontal overflow', String(reportOverflow));

  // ---------- 4. offline / network ----------
  ok(networkRequests.length === 0, 'offline: no non-file network requests', networkRequests.slice(0, 5).join(', '));
  ok(pageErrors.length === 0, 'browser: no uncaught page errors', pageErrors.slice(0, 3).join(' | '));
  const realConsoleErrors = consoleErrors.filter(e => !/favicon/i.test(e));
  ok(realConsoleErrors.length === 0, 'browser: no console errors', realConsoleErrors.slice(0, 3).join(' | '));

  const result = {
    passed: failures.length === 0,
    checkedAt: new Date().toISOString(),
    browser: `Chromium via Playwright ${pw.version || ''}`.trim(),
    executablePath,
    userAgent: await page.evaluate(() => navigator.userAgent),
    checks: checks.length,
    failures,
    networkRequests,
    consoleErrors: realConsoleErrors,
    pageErrors,
  };
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.passed ? 0 : 1;
} catch (e) {
  console.log(JSON.stringify({ passed: false, failures: [...failures, 'exception: ' + (e && e.message || e)], checks, consoleErrors, pageErrors, networkRequests }, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
}
