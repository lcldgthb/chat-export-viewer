import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { repoRoot, tempRoot, makeConv, writeExport, buildPlain, buildFull, runOk, runFail, runCli, copyDir, cleanEnv } from './_helpers.mjs';

test('content verification accepts Markdown syntax in both roles and keeps code, links, tasks and math', () => {
  const root = tempRoot();
  const snippets = [
    '[使用手册][manual]\n\n[manual]: https://example.invalid/docs "手册"',
    '- [x] 完成第一步\n- [ ] 开始第二步',
    '```cxx\nint total = a + b;\n```',
    '内联代码 `a < b && c > d` 和公式 \\(a + b < c\\)。',
    '| 名称 | 值 |\n| --- | --- |\n| alpha | **beta** |',
    '> 正常引用\n\n请保留 [[TODO]]、[[TITLE]] 和 \\*字面星号\\*。',
    '版权 &copy;，实体 &amp;，文本 <literal> 保持可读。',
  ];
  const specs = [];
  for (const [i, text] of snippets.entries()) {
    for (const role of ['user', 'assistant']) {
      const key = role + i;
      specs.push({ key, parent: specs.at(-1)?.key, role, time: 1767225600 + specs.length, text });
    }
  }
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': [makeConv('markdown', specs, specs.at(-1).key)] });
  for (const mode of ['plain', 'full']) {
    const out = join(root, mode);
    if (mode === 'plain') buildPlain(input, out); else buildFull(input, out);
    const result = runOk('verify-archive.mjs', ['--source', input, '--output', out, ...(mode === 'full' ? ['--require-analysis'] : [])]);
    assert.equal(JSON.parse(result.stdout).passed, true);
    const page = readFileSync(join(out, 'pages', 'markdown.html'), 'utf8');
    assert.match(page, /type="checkbox"/);
    assert.match(page, /https:\/\/example\.invalid\/docs/);
    assert.ok(page.includes('a + b'));
    assert.ok(page.includes('[[TODO]]'));
  }
});

test('content verification rejects symbols, added text, task and link changes in main and branch messages', () => {
  const root = tempRoot(), input = join(root, 'in'), out = join(root, 'out');
  const specs = [
    { key: 'u', time: 1767225600, text: '计算 a + b 的结果。' },
    { key: 'a', parent: 'u', role: 'assistant', time: 1767225601, text: '请检查 a < b 是否成立。' },
    { key: 'code', parent: 'a', role: 'assistant', time: 1767225602, text: '```cpp\nint total = left + right;\n```' },
    { key: 'task', parent: 'code', time: 1767225603, text: '- [x] 完成第一步' },
    { key: 'link', parent: 'task', role: 'assistant', time: 1767225604, text: '[参考文档](https://example.invalid/original)' },
    { key: 'branch', parent: 'u', role: 'assistant', time: 1767225605, text: '分支表达式 x + y。' },
  ];
  writeExport(input, { 'conversations.json': [makeConv('mutations', specs, 'link')] });
  buildPlain(input, out);
  const file = join(out, 'pages', 'mutations.html');
  const original = readFileSync(file, 'utf8');
  const variants = [
    ['用户运算符', '计算 a + b 的结果。', '计算 a - b 的结果。'],
    ['助手比较符', '请检查 a &lt; b 是否成立。', '请检查 a &gt; b 是否成立。'],
    ['助手追加', '请检查 a &lt; b 是否成立。', '请检查 a &lt; b 是否成立。额外追加一句。'],
    ['代码运算符', 'left + right', 'left - right'],
    ['任务复选状态', 'checked=""', ''],
    ['链接目标', 'href="https://example.invalid/original"', 'href="https://example.invalid/changed"'],
    ['分支运算符', '分支表达式 x + y。', '分支表达式 x - y。'],
  ];
  for (const [label, from, to] of variants) {
    assert.ok(original.includes(from), label + ' 必须命中生成页面');
    try {
      writeFileSync(file, original.replace(from, to));
      const r = runFail('verify-archive.mjs', ['--source', input, '--output', out]);
      assert.match(r.stdout, /正文与源|页面与源/, label);
    } finally { writeFileSync(file, original); }
  }
  runOk('verify-archive.mjs', ['--source', input, '--output', out]);
});

function inventory(root) {
  const rows = [];
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const info = statSync(full);
        rows.push([full, info.size, info.mtimeMs, createHash('sha256').update(readFileSync(full)).digest('hex')]);
      }
    }
  }
  walk(root);
  return rows.sort((a, b) => a[0].localeCompare(b[0]));
}

test('verification permits file newline differences but detects changed source symbols without relying on output metadata', () => {
  const root = tempRoot(), input = join(root, 'in'), out = join(root, 'out');
  const chats = [makeConv('source-check', [
    { key: 'u', time: 1767225600, text: '原式是 x < y。' },
  ], 'u')];
  writeExport(input, { 'conversations.json': chats });
  buildPlain(input, out);
  const page = join(out, 'pages', 'source-check.html');
  const originalPage = readFileSync(page, 'utf8');
  writeFileSync(page, originalPage.replace(/\r?\n/g, '\r\n'));
  runOk('verify-archive.mjs', ['--source', input, '--output', out]);
  const sourceFile = join(input, 'conversations.json');
  const originalSource = readFileSync(sourceFile, 'utf8');
  try {
    chats[0].mapping.u.message.content.parts = ['原式是 x > y。'];
    writeFileSync(sourceFile, JSON.stringify(chats));
    const r = runFail('verify-archive.mjs', ['--source', input, '--output', out]);
    assert.match(r.stdout, /正文与源|页面与源/);
  } finally {
    writeFileSync(sourceFile, originalSource);
    writeFileSync(page, originalPage);
  }
});

test('verification rerenders from source without changing source, copied attachments or generated files', () => {
  const root = tempRoot(), input = join(root, 'in'), out = join(root, 'full');
  copyDir(join(repoRoot, 'examples', 'demo-export'), input, { recursive: true });
  buildFull(input, out);
  const beforeSource = inventory(input), beforeOutput = inventory(out);
  runOk('verify-archive.mjs', ['--source', input, '--output', out, '--require-analysis']);
  assert.deepEqual(inventory(input), beforeSource);
  assert.deepEqual(inventory(out), beforeOutput);
});

test('release JSON and stderr remove URL credentials, query and fragment while allowing ordinary and SSH remotes', () => {
  const root = tempRoot('lca-url-');
  mkdirSync(join(root, 'examples'));
  copyDir(join(repoRoot, 'examples', 'demo-export'), join(root, 'examples', 'demo-export'), { recursive: true });
  writeFileSync(join(root, '.gitignore'), 'local-output/\n');
  writeFileSync(join(root, 'README.md'), '# Fictional fixture\n');
  const env = cleanEnv({ GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' });
  const git = args => {
    const r = spawnSync('git', args, { cwd: root, env, encoding: 'utf8', timeout: 30000 });
    if (r.error) throw r.error;
    assert.equal(r.status, 0, r.stderr);
  };
  git(['init', '-q', '-b', 'main']);
  git(['add', '--', '.gitignore', 'README.md', ...readdirSync(join(root, 'examples', 'demo-export')).map(n => 'examples/demo-export/' + n)]);
  git(['commit', '-q', '-m', 'Fictional fixture']);
  git(['remote', 'add', 'origin', 'https://example.invalid/review.git']);
  const userMarker = 'fixture_user_0123456789';
  const passMarker = 'fixture_value_0123456789';
  const queryMarker = 'fixture_query_0123456789';
  const fragmentMarker = 'fixture_fragment_0123456789';
  const cases = [
    ['https://example.invalid/review.git', []],
    ['git@example.invalid:demo/review.git', []],
    ['https://' + userMarker + ':' + passMarker + '@example.invalid/review.git?access_token=' + queryMarker + '#' + fragmentMarker,
      [userMarker, passMarker, queryMarker, fragmentMarker]],
    ['ssh://' + userMarker + ':' + passMarker + '@example.invalid/review.git', [userMarker, passMarker]],
    ['https://' + userMarker + ':' + passMarker + '@', [userMarker, passMarker]],
    ['https://' + userMarker + ':' + passMarker + '/broken@', [userMarker, passMarker]],
    ['https://' + userMarker + ':' + passMarker + ' with space@', [userMarker, passMarker]],
  ];
  const script = join(repoRoot, 'scripts', 'check-release.mjs');
  for (const [url, hidden] of cases) {
    git(['remote', 'set-url', 'origin', url]);
    const r = runCli(script, ['--root', root]);
    assert.equal(r.status, 0, r.stderr);
    const v = JSON.parse(r.stdout);
    assert.equal(v.passed, true);
    for (const marker of hidden) assert.ok(!(r.stdout + r.stderr).includes(marker), '凭据必须从整份输出中移除');
    if (!hidden.length) assert.deepEqual(v.remotes, ['origin ' + url]);
  }
});
