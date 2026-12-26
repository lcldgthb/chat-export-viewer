#!/usr/bin/env node
// Release hygiene check: scans only tracked files (git ls-files) for private data,
// secrets, forbidden paths and nested repositories. Read-only.
// A normal remote (e.g. origin on GitHub, present in CI checkouts) is allowed and only reported.
// Usage: node scripts/check-release.mjs [--root <repo dir>]

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootArgIndex = process.argv.indexOf('--root');
const repoRoot = rootArgIndex >= 0 && process.argv[rootArgIndex + 1]
  ? path.resolve(process.argv[rootArgIndex + 1])
  : path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const git = args => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
const errors = [];
const warnings = [];
const fail = msg => errors.push(msg);

const files = git(['ls-files', '-z']).split('\0').filter(Boolean);
if (!files.length) fail('仓库没有任何已跟踪文件');

// 1. Forbidden paths / extensions in tracked files.
const forbiddenPath = [
  /(^|\/)node_modules\//, /(^|\/)local-output\//, /(^|\/)archive-output\//, /(^|\/)sample-output\//,
  /(^|\/)analysis-output\//, /(^|\/)\.analysis\//, /(^|\/)__pycache__\//, /(^|\/)\.git\//,
  /^conversations\.json$/, /^conversations-\d+\.json$/, /^export_manifest\.json$/,
  /^annual\//, /(^|\/)annual-ai\.json$/, /(^|\/)annual\/(summary\.json|report\.md|index\.html)$/, /^insights\//, /(^|\/)insights-ai\//, /(^|\/)\.ai-state\//, /(^|\/)\.[^/]+\.ai-state\//, /^pages\//, /^validation\.json$/, /^verification\.json$/,
  /(^|\/)catalog\.js$/, /(^|\/)search-text\.js$/, /\.log$/, /\.env(\.|$)/,
  /(^|\/)id_rsa/, /(^|\/)id_ed25519/, /\.pem$/, /\.p12$/, /\.pfx$/,
];
for (const f of files) {
  if (forbiddenPath.some(re => re.test(f))) fail(`禁止提交的路径出现在已跟踪文件中：${f}`);
  if (/\.dat$/.test(f) && !f.startsWith('examples/demo-export/')) fail(`只允许虚构示例携带 .dat 附件：${f}`);
  if (/\.(zip|7z|rar)$/i.test(f)) fail(`不应提交压缩包：${f}`);
}

// 2. No nested repositories; remotes are allowed (CI checkouts always have origin).
function walkDirs(dir, depth = 0) {
  if (depth > 4) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    if (e.name === '.git') { if (dir !== repoRoot) fail(`发现嵌套 Git 仓库：${path.relative(repoRoot, dir)}`); continue; }
    if (['node_modules', 'vendor', '.git', 'local-output', 'docs'].includes(e.name)) continue;
    walkDirs(path.join(dir, e.name), depth + 1);
  }
}
walkDirs(repoRoot);
const remoteNames = git(['remote']).trim().split('\n').filter(Boolean);
// Strip credentials before storing the address in any report or warning.
function displayRemoteURL(raw) {
  try {
    const url = new URL(raw);
    const redacted = !!(url.username || url.password || url.search || url.hash);
    if (!redacted) return { value: raw, redacted: false };
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return { value: url.href, redacted: true };
  } catch {
    // A malformed scheme URL cannot be safely separated into host and credentials.
    if (raw.includes('://')) return { value: '[invalid remote URL]', redacted: true };
    // Ordinary scp-style SSH addresses have no password field.
    const value = raw.replace(/[?#][\s\S]*$/, '');
    return { value, redacted: value !== raw };
  }
}
const remotes = remoteNames.map(name => {
  const address = displayRemoteURL(git(['remote', 'get-url', name]).trim());
  if (address.redacted) warnings.push('远程地址已隐藏用户信息、查询参数或片段：' + name);
  return name + ' ' + address.value;
});

// 3. Secret / private-identifier scan over tracked text files.
const secretPatterns = [
  ['private-key', new RegExp('-----BEGIN [A-Z ]*' + 'PRIVATE KEY-----')],
  ['openai-style-key', new RegExp('sk-' + '[A-Za-z0-9_-]{20,}')],
  ['aws-key', new RegExp('AKIA' + '[0-9A-Z]{16}')],
  ['github-token', new RegExp('gh[pousr]_' + '[A-Za-z0-9]{30,}')],
  ['assigned-secret', new RegExp('(?:api[_-]?key|secret|password|access[_-]?token)\\s*[:=]\\s*["\']' + '[A-Za-z0-9_\\-]{16,}["\']', 'i')],
];
const privatePatterns = [
  ['local-user-path', /C:\\Users\\/i],
  ['source-workspace-path', /D:\\agentworkspace/i],
  ['source-export-name', new RegExp('GPT' + '聊天记录下载')],
  ['personal-handle', /caige|财哥|此生决/i],
];
const textExt = /\.(mjs|cjs|js|json|md|html|css|txt|yml|yaml|sh|cmd|gitignore|gitattributes)$/i;
let scanned = 0;
for (const f of files) {
  if (f === 'scripts/check-release.mjs') continue; // scanner definitions themselves
  if (!textExt.test(f) && path.basename(f) !== '.gitignore' && path.basename(f) !== '.gitattributes') continue;
  const full = path.join(repoRoot, f);
  const buf = fs.readFileSync(full);
  if (buf.length > 2 * 1024 * 1024) { warnings.push(`跳过过大的文本文件：${f}`); continue; }
  const text = buf.toString('utf8');
  scanned++;
  for (const [name, re] of [...secretPatterns, ...privatePatterns]) {
    if (re.test(text)) fail(`${f} 命中检查规则 ${name}`);
  }
}

// 4. Author info & demo inventory (informational).
let authors = [];
try { authors = [...new Set(git(['log', '--format=%an <%ae>']).trim().split('\n').filter(Boolean))]; } catch { /* no commits yet */ }
if (authors.some(a => !/@users\.noreply\.github\.com|noreply@|\.invalid/i.test(a))) {
  warnings.push(`Git 提交作者信息：${authors.join('；')}（信息提醒，不影响检查通过；接受邮箱公开时可保留，需隐藏时再处理提交历史）`);
}
const demoFiles = files.filter(f => f.startsWith('examples/demo-export/'));
const expectedDemo = ['conversation_asset_file_names.json', 'conversations-000.json', 'conversations-001.json', 'export_manifest.json',
  'file-demo-diagram.dat', 'file-demo-draft.dat', 'file-demo-notes.dat', 'library_files.json'];
if (demoFiles.length !== expectedDemo.length || expectedDemo.some(n => !demoFiles.includes('examples/demo-export/' + n))) {
  fail(`examples/demo-export 文件清单与预期不一致：${demoFiles.join(', ')}`);
}
const gitignore = fs.existsSync(path.join(repoRoot, '.gitignore')) ? fs.readFileSync(path.join(repoRoot, '.gitignore'), 'utf8') : '';
if (!/^local-output\/$/m.test(gitignore)) fail('.gitignore 必须忽略 local-output/');
if (files.some(f => f.startsWith('src/ai/')) && (!/^insights-ai\/$/m.test(gitignore) || !/^\..*\.ai-state\/$/m.test(gitignore))) fail('.gitignore 必须忽略任意层级的 AI 报告与状态目录');

const result = {
  passed: errors.length === 0,
  trackedFiles: files.length,
  scannedTextFiles: scanned,
  demoFiles,
  authors,
  remotes,
  errors,
  warnings,
};
console.log(JSON.stringify(result, null, 2));
process.exitCode = result.passed ? 0 : 1;
