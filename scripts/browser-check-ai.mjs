#!/usr/bin/env node
// Real-browser verification for the V2 AI report backlink (offline, fictional demo data).
// Usage: LCA_PLAYWRIGHT=<dir> node scripts/browser-check-ai.mjs --report <AI report dir> --archive <V1 archive dir>

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
function arg(name) { const i = process.argv.indexOf(name); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null; }
const reportDir = arg('--report');
const archiveDir = arg('--archive');
if (!reportDir || !archiveDir) { console.error('用法：node scripts/browser-check-ai.mjs --report <AI 报告目录> --archive <V1 档案目录>'); process.exit(2); }

function loadPlaywright() {
  if (process.env.LCA_PLAYWRIGHT) {
    try { return createRequire(path.join(process.env.LCA_PLAYWRIGHT, 'package.json'))('playwright-core'); } catch { /* next */ }
  }
  try { return createRequire(import.meta.url)('playwright-core'); } catch { return null; }
}
function findChromium() {
  const candidates = [process.env.LCA_CHROMIUM, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean);
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'ms-playwright') : null);
  if (cache && fs.existsSync(cache)) {
    for (const name of fs.readdirSync(cache)) {
      if (name.startsWith('chromium_headless_shell-')) {
        for (const rel of ['chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-headless-shell-linux64/chrome-headless-shell']) candidates.push(path.join(cache, name, rel));
      }
    }
  }
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  return null;
}
const pw = loadPlaywright();
if (!pw) { console.error('SKIP：未找到 playwright-core（设置 LCA_PLAYWRIGHT）'); process.exit(2); }
const executablePath = findChromium();
if (!executablePath) { console.error('SKIP：未找到 Chromium / Chrome / Edge'); process.exit(2); }

const checks = [], failures = [], external = [], consoleErrors = [], pageErrors = [];
const ok = (cond, name, detail = '') => { checks.push({ name, passed: !!cond }); if (!cond) failures.push(name + (detail ? '：' + detail : '')); };
const fileUrl = p => pathToFileURL(path.resolve(p)).href;
const browser = await pw.chromium.launch({ executablePath, headless: true, args: ['--allow-file-access-from-files'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, offline: true });
const page = await context.newPage();
page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
page.on('pageerror', e => pageErrors.push(String(e && e.message || e)));
page.on('request', req => { if (!/^(file:|data:|about:|blob:)/i.test(req.url())) external.push(req.url()); });

try {
  await page.goto(fileUrl(path.join(reportDir, 'index.html')), { waitUntil: 'load' });
  ok((await page.title()).includes('AI 个人分析报告'), 'ai report: title');
  const bodyText = await page.locator('body').innerText();
  ok(bodyText.includes('模拟传输测试报告'), 'ai report: simulated-test banner visible');
  ok(bodyText.includes('数据范围与覆盖') && bodyText.includes('覆盖恒等式'), 'ai report: coverage section visible');
  ok((await page.locator('a[href^="../"]').count()) >= 1, 'ai report: evidence links present');
  const link = page.locator('a[href^="../"]').first();
  const href = await link.getAttribute('href');
  await link.click();
  await page.waitForURL(/\/pages\/.+\.html#m\d+$/);
  ok(page.url().endsWith(href.replace(/^(?:\.\.\/)+/, '')), 'ai report: evidence link navigates to archive page anchor', href + ' -> ' + page.url());
  const anchor = href.split('#')[1];
  let focused = false;
  for (let i = 0; i < 40 && !focused; i++) {
    focused = await page.evaluate(id => {
      const el = document.getElementById(id);
      return !!el && (el.classList.contains('search-focus') || !!el.querySelector('.search-focus'));
    }, anchor);
    if (!focused) await page.waitForTimeout(100);
  }
  ok(focused, 'ai report: target message is highlighted on the archive page');
  ok(await page.locator('.user-message, .assistant-message').count() > 0, 'archive page: messages render');
  ok(external.length === 0, 'offline: no non-file network requests', external.slice(0, 3).join(', '));
  ok(pageErrors.length === 0, 'browser: no page errors', pageErrors.slice(0, 2).join(' | '));
  const realConsole = consoleErrors.filter(e => !/favicon/i.test(e));
  ok(realConsole.length === 0, 'browser: no console errors', realConsole.slice(0, 2).join(' | '));
  const result = { passed: failures.length === 0, browser: 'Chromium via Playwright', executablePath, checks: checks.length, failures, externalRequests: external, consoleErrors: realConsole, pageErrors };
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.passed ? 0 : 1;
} catch (e) {
  console.log(JSON.stringify({ passed: false, failures: [...failures, 'exception: ' + (e && e.message || e)], checks }, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
}
