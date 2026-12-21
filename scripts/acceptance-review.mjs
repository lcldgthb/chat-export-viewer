import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Runs only on fictional data and writes results under ignored local-output/.
// Supplemental release acceptance. Core regressions also run in test/content-integrity.test.mjs.
const repo = fileURLToPath(new URL('../', import.meta.url));
const outputRoot = path.join(repo, 'local-output');
fs.mkdirSync(outputRoot, { recursive: true });
const stage = fs.mkdtempSync(path.join(outputRoot, 'acceptance-'));
const cases = path.join(stage, 'independent-cases');
fs.mkdirSync(cases, { recursive: true });
const rows = [];
const allowed = /^(path|pathext|systemroot|windir|comspec|temp|tmp|tmpdir|lang|tz)$/i;
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.test(key)));
env.TEMP = path.join(stage, 'test-temp');
env.TMP = env.TEMP;
fs.mkdirSync(env.TEMP, { recursive: true });
function invoke(script, args) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: repo, env, encoding: 'utf8', timeout: 30000 });
  if (r.error) throw r.error;
  return r;
}
function conv(id, user, assistant = '已收到。') {
  const t = 1767279600;
  const node = (key, parent, role, text) => ({ id: key, parent, children: [], message: { id: 'msg-' + key,
    author: { role }, create_time: t, content: { content_type: 'text', parts: [text] }, metadata: {} } });
  return { id, conversation_id: id, title: '虚构复验 ' + id, current_node: 'a', create_time: t, update_time: t,
    mapping: { u: node('u', null, 'user', user), a: node('a', 'u', 'assistant', assistant) } };
}
function record(name, passed, detail) {
  const row = { name, passed, detail };
  rows.push(row);
  console.log(JSON.stringify(row));
}
function build(name, chats, analysis = false) {
  const input = path.join(cases, name + '-source');
  const out = path.join(cases, name + '-out');
  fs.mkdirSync(input);
  fs.writeFileSync(path.join(input, 'conversations.json'), JSON.stringify(chats));
  const args = ['--source', input, '--output', out];
  if (analysis) args.push('--analysis', '--timezone', 'Asia/Shanghai');
  const r = invoke('build-archive.mjs', args);
  return { input, out, r };
}

function testReleaseChecker() {
  const fixture = path.join(stage, 'git-fixture');
  fs.mkdirSync(path.join(fixture, 'examples'), { recursive: true });
  const demoFrom = path.join(repo, 'examples', 'demo-export');
  const demoTo = path.join(fixture, 'examples', 'demo-export');
  fs.mkdirSync(demoTo);
  for (const name of fs.readdirSync(demoFrom)) fs.copyFileSync(path.join(demoFrom, name), path.join(demoTo, name));
  fs.writeFileSync(path.join(fixture, '.gitignore'), 'local-output/\n');
  fs.writeFileSync(path.join(fixture, 'README.md'), '# Fictional test repository\n');
  const gitEnv = { ...env, GIT_AUTHOR_NAME: 'Acceptance fixture', GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Acceptance fixture', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
  function git(args) {
    const r = spawnSync('git', args, { cwd: fixture, env: gitEnv, encoding: 'utf8', timeout: 30000 });
    if (r.error) throw r.error;
    if (r.status !== 0) throw Error(r.stderr);
  }
  git(['init', '-q', '-b', 'main']);
  git(['add', '--', '.gitignore', 'README.md',
    ...fs.readdirSync(demoTo).map(name => 'examples/demo-export/' + name)]);
  git(['commit', '-q', '-m', 'Fictional acceptance fixture']);
  git(['remote', 'add', 'origin', 'https://example.invalid/review-only.git']);
  const marker = 'lca_testonly_0123456789';
  for (const withDummyCredential of [false, true]) {
    if (withDummyCredential) git(['remote', 'set-url', 'origin', 'https://demo:' + marker + '@example.invalid/review-only.git']);
    const r = invoke('scripts/check-release.mjs', ['--root', fixture]);
    let v;
    try { v = JSON.parse(r.stdout); } catch { throw Error(r.stderr || '发布检查没有产生 JSON'); }
    if (!withDummyCredential) record('原问题1，普通 origin 允许通过', r.status === 0 && v.passed === true, { status: r.status, errors: v.errors });
    else record('远程 URL 测试凭据不得出现在输出', !(r.stdout + r.stderr).includes(marker),
      { status: r.status, markerVisibleInResult: JSON.stringify(v.remotes).includes(marker),
        warningsContainNoCredential: !v.warnings.some(w => w.includes(marker)) });
  }
}
testReleaseChecker();

const literals = build('literal-fields', [conv('literals', '请解释 [[TODO]] [[TITLE]] [[PAYLOAD]] [[STATS]]。')]);
record('原问题2，用户字面占位符', literals.r.status === 0, literals.r.stderr.trim() || '构建通过');

const normalMarkdown = [
  ['reference-link-user', '[使用手册][manual]\n\n[manual]: https://example.invalid/docs', '已收到。'],
  ['reference-link-assistant', '请给出参考文档。', '[使用手册][manual]\n\n[manual]: https://example.invalid/docs'],
  ['task-list-user', '- [x] 完成第一步\n- [ ] 开始第二步', '已收到。'],
  ['task-list-assistant', '请列任务。', '- [x] 完成第一步\n- [ ] 开始第二步'],
  ['named-entity', '版权符号 &copy; 与注册符号 &reg;。', '已收到。'],
  ['code-alias', '请看代码。', '```cxx\nint value = 1;\n```'],
];
for (const [name, user, assistant] of normalMarkdown) {
  const b = build(name, [conv(name, user, assistant)]);
  record('正常内容兼容，' + name, b.r.status === 0, b.r.stderr.trim() || '构建通过');
}

const content = build('visible-body', [conv('body', '计算 a + b 的结果。', '请检查 a < b 是否成立。')]);
assert.equal(content.r.status, 0, content.r.stderr);
const pagePath = path.join(content.out, 'pages', 'body.html');
const originalPage = fs.readFileSync(pagePath, 'utf8');
const mutations = [
  ['替换用户文字', '计算 a + b 的结果。', '正文被替换。'],
  ['删除用户文字', '<p>计算 a + b 的结果。</p>', '<p></p>'],
  ['仅替换用户运算符', '计算 a + b 的结果。', '计算 a - b 的结果。'],
  ['仅替换助手比较符', '请检查 a &lt; b 是否成立。', '请检查 a &gt; b 是否成立。'],
  ['向助手追加解释', '请检查 a &lt; b 是否成立。', '请检查 a &lt; b 是否成立。此句是额外追加的。'],
];
for (const [name, from, to] of mutations) {
  assert.ok(originalPage.includes(from), '变体没有命中可见原文 ' + name);
  fs.writeFileSync(pagePath, originalPage.replace(from, to));
  const r = invoke('verify-archive.mjs', ['--source', content.input, '--output', content.out]);
  let v; try { v = JSON.parse(r.stdout); } catch { v = { errors: [r.stderr.trim()] }; }
  record('正文变化检测，' + name, r.status !== 0, { status: r.status, errors: v.errors });
}
fs.writeFileSync(pagePath, originalPage);

const { computeInsights } = await import(pathToFileURL(path.join(repo, 'src/insights/index.mjs')));
function withoutId(id, text) {
  const c = conv(id, text);
  c.current_node = 'u';
  delete c.mapping.a;
  delete c.mapping.u.id;
  return c;
}
for (const [name, chats] of [
  ['备用键异文', [withoutId('c-a', 'C++ 原理'), withoutId('c-b', '数学极限')]],
  ['备用键同文', (() => {
    const a = withoutId('c-a', '继续'), b = withoutId('c-b', '继续');
    b.mapping.u.message.id = a.mapping.u.message.id;
    return [a,b];
  })()],
]) {
  try {
    const s = computeInsights(chats, { timezone: 'Asia/Shanghai' }).summary;
    record('原问题3，' + name, s.quality.uniqueUsers === 2 && s.quality.duplicateUsers === 0, s.quality);
  } catch (e) { record('原问题3，' + name, false, e.message); }
}

for (const [name, text] of [
  ['引用行', '> 示范句：请解释编译器原理。\n\nC++ 互斥锁为什么有效？'],
  ['CRLF引用行', '> 示范句：请解释编译器原理。\r\n\r\nC++ 互斥锁为什么有效？'],
  ['代码围栏', '```text\n示范句：请解释编译器原理。\n```\nC++ 互斥锁为什么有效？'],
]) {
  const s = computeInsights([conv('evidence', text)], { timezone: 'Asia/Shanghai' }).summary;
  const o = s.observations.find(x => x.id === 'ask_principle');
  record('原问题4，' + name, o.count === 1 && o.evidence.length === 1 &&
    o.evidence[0].quote.includes('互斥锁') && !o.evidence[0].quote.includes('编译器'), o.evidence);
}
const result = { total: rows.length,
  passed: rows.filter(r => r.passed).length, failed: rows.filter(r => !r.passed).length, checks: rows };
fs.writeFileSync(path.join(stage, 'results.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ total: result.total, passed: result.passed, failed: result.failed, resultsDirectory: stage }));
process.exitCode = result.failed ? 1 : 0;
