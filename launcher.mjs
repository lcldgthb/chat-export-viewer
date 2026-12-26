#!/usr/bin/env node
// Interactive launcher: asks for an extracted export directory and a brand-new output directory.
// Default choice is reader-only; local insights are generated only when the user explicitly opts in.
// No settings are persisted between runs, so every launch starts with "仅还原聊天".

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stdin, stdout } from 'node:process';
import { resolveDefaultTimezone } from './src/time.mjs';

const repoRoot = path.dirname(fileURLToPath(import.meta.url));
let rl = null;
let pipedLines = null;
let pipedIndex = 0;

/** Works for both an interactive terminal and piped stdin (tests / automation). */
async function initPrompter() {
  if (stdin.isTTY) {
    rl = readline.createInterface({ input: stdin, output: stdout });
    return;
  }
  const chunks = [];
  for await (const chunk of stdin) chunks.push(chunk);
  pipedLines = Buffer.concat(chunks).toString('utf8').split(/\r?\n/);
}

const ask = async prompt => {
  if (pipedLines) {
    stdout.write(prompt);
    const line = pipedIndex < pipedLines.length ? pipedLines[pipedIndex++] : '';
    stdout.write(line + '\n');
    return String(line ?? '').trim();
  }
  const answer = await rl.question(prompt);
  return String(answer ?? '').trim();
};

function looksLikeExport(dir) {
  try {
    if (!fs.statSync(dir).isDirectory()) return false;
    const names = fs.readdirSync(dir);
    return names.includes('conversations.json') || names.some(n => /^conversations-\d+\.json$/.test(n)) || names.includes('export_manifest.json');
  } catch { return false; }
}

function dependenciesOk() {
  return ['acorn', 'marked', 'highlight.js'].every(pkg => fs.existsSync(path.join(repoRoot, 'node_modules', pkg, 'package.json')));
}

async function ensureDependencies() {
  if (dependenciesOk()) return true;
  console.log('\n缺少运行依赖（acorn / marked / highlight.js）。');
  console.log('安装需要联网下载 npm 包（只在安装这一步需要网络，生成和阅读仍然离线）。');
  const answer = (await ask('是否现在运行 npm ci --ignore-scripts --no-audit --no-fund？[Y/n] ')).toLowerCase();
  if (answer && answer !== 'y' && answer !== 'yes') {
    console.log('已取消。请手动在本目录运行：npm ci --ignore-scripts --no-audit --no-fund');
    return false;
  }
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const r = spawnSync(npm, ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: repoRoot, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.error || r.status !== 0) {
    console.log('依赖安装失败。请检查网络后手动运行：npm ci --ignore-scripts --no-audit --no-fund');
    return false;
  }
  return dependenciesOk();
}

async function main() {
  const major = Number(process.versions.node.split('.')[0]);
  if (!Number.isFinite(major) || major < 20) {
    console.error(`需要 Node.js 20 或更高版本，当前为 ${process.versions.node}。`);
    return 1;
  }
  await initPrompter();
  console.log('LocalChatArchive V3 启动器（全部在本机离线完成，不需要 API Key）\n');
  if (!(await ensureDependencies())) return 1;

  let source = '';
  for (let i = 0; i < 20; i++) {
    const input = await ask('1. 请输入已解压的导出目录路径，或输入 demo 试玩三年虚构年报（无需个人数据）：\n> ');
    const cleaned = input.replace(/^["']|["']$/g, '').trim();
    if (!cleaned) { console.log('路径不能为空。'); continue; }
    const resolved = path.resolve(cleaned);
    if (cleaned.toLowerCase()==='demo') {
      return spawnSync(process.execPath,[path.join(repoRoot,'scripts/demo-annual.mjs')],{stdio:'inherit'}).status ?? 1;
    }
    if (!looksLikeExport(resolved)) {
      console.log(`这个目录里没有找到 conversations.json、conversations-*.json 或 export_manifest.json：${resolved}`);
      continue;
    }
    source = resolved;
    break;
  }
  if (!source) { console.log('未获得有效的导出目录，已退出。'); return 1; }

  let output = '';
  for (let i = 0; i < 20; i++) {
    const input = await ask('2. 请输入全新的输出目录路径（必须尚不存在，不会覆盖已有目录）：\n> ');
    const cleaned = input.replace(/^["']|["']$/g, '').trim();
    if (!cleaned) { console.log('路径不能为空。'); continue; }
    const resolved = path.resolve(cleaned);
    if (fs.existsSync(resolved)) {
      console.log(`输出目录已存在：${resolved}\n请换一个尚不存在的新目录（已有目录不会被覆盖或删除）。`);
      continue;
    }
    const rel = path.relative(resolved, source);
    const insideSource = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
    const rel2 = path.relative(source, resolved);
    const containsSource = rel2 === '' || (!rel2.startsWith('..') && !path.isAbsolute(rel2));
    if (insideSource || containsSource) {
      console.log('输出目录不能与导出目录相同、位于其内部或包含它。');
      continue;
    }
    output = resolved;
    break;
  }
  if (!output) { console.log('未获得有效的输出目录，已退出。'); return 1; }

  const choice = (await ask('3. 选择生成模式（离线免 Key）　回车 = 仅还原聊天　y = 全量分析　a = 全量分析 + 年度故事\n> ')).toLowerCase();
  const annual = ['a','annual','年度','3'].includes(choice);
  const analysis = annual || choice === 'y' || choice === 'yes' || choice === '是';

  console.log('\n开始生成……');
  console.log(`  模式：${annual ? '聊天档案 + 全量分析 + 年度故事' : analysis ? '仅还原聊天 + 五项本地分析' : '仅还原聊天（默认）'}`);
  console.log(`  时区：${resolveDefaultTimezone()}（统计时使用系统时区；如需指定请运行 build-archive.mjs --timezone）`);
  const args = [path.join(repoRoot, 'build-archive.mjs'), '--source', source, '--output', output];
  if (annual) args.push('--annual');
  else if (analysis) args.push('--analysis');
  const r = spawnSync(process.execPath, args, { cwd: repoRoot, stdio: 'inherit' });
  if (r.error || r.status !== 0) {
    console.log('\n生成失败，未发布任何结果。请根据上面的错误提示修正后重试（原始导出未被修改）。');
    return 1;
  }
  console.log('\n完成！');
  console.log(`离线阅读入口：${path.join(output, 'index.html')}`);
  if (analysis) console.log(`本地分析报告：${path.join(output, 'insights', 'index.html')}`);
  if (annual) console.log('年度故事：' + path.join(output,'annual','index.html') + '\n可选 AI 增强请另行运行 analyze-ai.mjs --annual-year 年份，详见 README。');
  console.log('用浏览器打开上面的 index.html 即可阅读，无需联网、模型或 API Key。');
  return 0;
}

let code = 1;
try {
  code = await main();
} catch (e) {
  if (e && (e.code === 'ERR_USE_AFTER_CLOSE' || e.code === 'ABORT_ERR')) {
    console.error('\n输入已结束，已取消。');
  } else {
    console.error('错误：' + (e && e.message ? e.message : String(e)));
  }
  code = 1;
} finally {
  if (rl) rl.close();
}
process.exitCode = code;
