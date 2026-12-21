import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  repoRoot, tempRoot, runOk, runFail, runCli, makeConv, writeExport, buildFull, buildPlain, copyDir,
} from './_helpers.mjs';

const summaryOf = out => JSON.parse(readFileSync(join(out, 'insights', 'summary.json'), 'utf8'));

// ---------------- 1. check-release allows a normal remote in CI ----------------

function gitIn(dir, args) {
  return execFileSync('git', args, {
    cwd: dir, encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' },
  });
}

test('check-release: allows origin remote (CI checkout) while still blocking secrets and private files', () => {
  const root = tempRoot('lca-release-');
  mkdirSync(join(root, 'examples'), { recursive: true });
  copyDir(join(repoRoot, 'examples', 'demo-export'), join(root, 'examples', 'demo-export'), { recursive: true });
  writeFileSync(join(root, '.gitignore'), 'local-output/\n');
  writeFileSync(join(root, 'README.md'), '# demo\n');
  gitIn(root, ['init', '-q', '-b', 'main']);
  gitIn(root, ['add', '-A']);
  gitIn(root, ['commit', '-q', '-m', 'init']);
  gitIn(root, ['remote', 'add', 'origin', 'https://github.com/example/localchatarchive.git']);

  const script = join(repoRoot, 'scripts', 'check-release.mjs');
  const okRun = runCli(script, ['--root', root]);
  assert.equal(okRun.status, 0, okRun.stderr + okRun.stdout);
  const okResult = JSON.parse(okRun.stdout);
  assert.equal(okResult.passed, true);
  assert.equal(okResult.errors.length, 0);
  assert.ok(okResult.remotes.some(r => r.startsWith('origin ')), 'origin remote should be reported, not rejected');

  // A tracked secret file must still fail even with origin configured.
  const fakeSecret = ['sk-', 'abcdefghijklmnopqrstuvwxyz012345'].join('');
  writeFileSync(join(root, 'leak.txt'), `token = ${fakeSecret}\n`);
  gitIn(root, ['add', 'leak.txt']);
  gitIn(root, ['commit', '-q', '-m', 'leak']);
  const secretRun = runCli(script, ['--root', root]);
  assert.notEqual(secretRun.status, 0);
  const secretResult = JSON.parse(secretRun.stdout);
  assert.equal(secretResult.passed, false);
  assert.ok(secretResult.errors.some(e => e.includes('leak.txt')));

  // A tracked local-output file must still fail.
  rmSync(join(root, 'leak.txt'));
  mkdirSync(join(root, 'local-output'));
  writeFileSync(join(root, 'local-output', 'page.html'), '<html></html>');
  gitIn(root, ['add', '-A']);
  gitIn(root, ['add', '-f', 'local-output/page.html']);
  gitIn(root, ['commit', '-q', '-m', 'bad path']);
  const pathRun = runCli(script, ['--root', root]);
  assert.notEqual(pathRun.status, 0);
  const pathResult = JSON.parse(pathRun.stdout);
  assert.ok(pathResult.errors.some(e => e.includes('local-output')));
});

// ---------------- 2. [[TODO]] in normal chat text is not a template leftover ----------------

test('template placeholders: user text like [[TODO]] builds and verifies, real unreplaced shell fields still fail', () => {
  const root = tempRoot();
  const chats = [makeConv('todo', [
    { key: 'u1', time: 1767225600, text: '请解释笔记中的 [[TODO]] 是什么意思？' },
    { key: 'a1', parent: 'u1', role: 'assistant', time: 1767225660, text: '[[TODO]] 通常只是笔记里的待办占位符，不是程序错误。' },
    { key: 'u2', parent: 'a1', time: 1767312000, text: '那 [[TITLE]]、[[PAYLOAD]]、[[STATS]] 这些写法呢？' },
    { key: 'a2', parent: 'u2', role: 'assistant', time: 1767312060, text: '它们也只是普通文本，只有模板文件里的同名占位才会被替换。' },
  ], 'a2', { title: '关于 [[TODO]] 与 [[TITLE]] 的笔记' })];
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': chats });
  const out = join(root, 'out');
  const s = buildFull(input, out);
  assert.equal(s.quality.uniqueUsers, 2);
  const page = readFileSync(join(out, 'pages', 'todo.html'), 'utf8');
  assert.ok(page.includes('[[TODO]]'), 'user text must remain visible verbatim');
  assert.ok(page.includes('[[TITLE]]') && page.includes('[[PAYLOAD]]') && page.includes('[[STATS]]'));
  assert.ok(page.includes('<title>关于 [[TODO]] 与 [[TITLE]] 的笔记 · 聊天记录</title>'));
  const verify = runOk('verify-archive.mjs', ['--source', input, '--output', out, '--require-analysis']);
  assert.equal(JSON.parse(verify.stdout).passed, true);

  // Real unreplaced template fields are still caught.
  const tamper1 = join(root, 'tamper-title');
  copyDir(out, tamper1, { recursive: true });
  const pagePath1 = join(tamper1, 'pages', 'todo.html');
  writeFileSync(pagePath1, readFileSync(pagePath1, 'utf8').replace(/<header><h1>[^<]*<\/h1>/, '<header><h1>[[TITLE]]</h1>'));
  const r1 = runFail('verify-archive.mjs', ['--source', input, '--output', tamper1, '--require-analysis']);
  assert.match(r1.stdout, /页头标题|标题/);

  const tamper2 = join(root, 'tamper-payload');
  copyDir(out, tamper2, { recursive: true });
  const pagePath2 = join(tamper2, 'pages', 'todo.html');
  writeFileSync(pagePath2, readFileSync(pagePath2, 'utf8').replace(/<script id="chat-payload" type="application\/json">[\s\S]*?<\/script>/, '<script id="chat-payload" type="application/json">[[PAYLOAD]]</script>'));
  const r2 = runFail('verify-archive.mjs', ['--source', input, '--output', tamper2, '--require-analysis']);
  assert.match(r2.stdout, /交互数据|JSON/);

  const tamper3 = join(root, 'tamper-stats');
  copyDir(out, tamper3, { recursive: true });
  const indexPath = join(tamper3, 'index.html');
  writeFileSync(indexPath, readFileSync(indexPath, 'utf8').replace('id="search-meta" class="search-meta">', 'id="search-meta" class="search-meta">[[STATS]] '));
  const r3 = runFail('verify-archive.mjs', ['--source', input, '--output', tamper3, '--require-analysis']);
  assert.match(r3.stdout, /模板占位符/);
});

// ---------------- 3. missing node IDs stay local to each conversation ----------------

function convWithoutNodeIds(id, key, text, time, extra = {}) {
  return {
    id, conversation_id: id, title: extra.title || `无节点 ID ${id}`,
    mapping: {
      [key]: {
        parent: null, children: [],
        message: { id: extra.messageId || `m-${id}`, author: { role: 'user' }, create_time: time, content: { content_type: 'text', parts: [text] }, metadata: {} },
      },
    },
    current_node: key,
    create_time: time, update_time: time,
  };
}

test('missing node IDs: fallback mapping keys never merge or conflict across conversations', () => {
  const root = tempRoot();
  const a = convWithoutNodeIds('s1', 'n', '请解释 C++ 互斥锁的原理。', 1767225600);
  const b = convWithoutNodeIds('s2', 'n', '请解释数学中极限的原理。', 1767312000);
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': [a, b] });
  const out = join(root, 'out');
  const s = buildFull(input, out);
  assert.equal(s.quality.uniqueUsers, 2, 'same local key "n" in two conversations must not be merged');
  assert.equal(s.quality.duplicateUsers, 0);
  assert.ok(s.quality.syntheticIds >= 2, 'missing node IDs must be reported');
  assert.equal(s.domains.code, 1);
  assert.equal(s.domains.math, 1);
  const labels = readFileSync(join(out, 'insights', 'labels.csv'), 'utf8').trim().split('\n').slice(1);
  assert.equal(new Set(labels.map(l => l.split(',')[0])).size, 2);
  runOk('verify-archive.mjs', ['--source', input, '--output', out, '--require-analysis']);

  // Same text under the same local fallback key is still two independent messages.
  const root2 = tempRoot();
  const c = convWithoutNodeIds('t1', 'n', '继续', 1767225600);
  const d = convWithoutNodeIds('t2', 'n', '继续', 1767312000);
  const input2 = join(root2, 'in');
  writeExport(input2, { 'conversations.json': [c, d] });
  const out2 = join(root2, 'out');
  const s2 = buildFull(input2, out2);
  assert.equal(s2.quality.uniqueUsers, 2);
  assert.equal(s2.quality.duplicateUsers, 0);

  // A local fallback key must not match another conversation's explicit node.id.
  const root3 = tempRoot();
  const e = convWithoutNodeIds('u1', 'n', '请解释 C++ 互斥锁的原理。', 1767225600);
  const f = makeConv('u2', [{ key: 'n', time: 1767312000, text: '请解释数学中极限的原理。' }], 'n');
  const input3 = join(root3, 'in');
  writeExport(input3, { 'conversations.json': [e, f] });
  const out3 = join(root3, 'out');
  const s3 = buildFull(input3, out3);
  assert.equal(s3.quality.uniqueUsers, 2, 'local key must not be treated as the other conversation explicit node id');
  assert.ok(s3.quality.syntheticIds >= 1);
  runOk('verify-archive.mjs', ['--source', input3, '--output', out3, '--require-analysis']);

  // Synthetic conversation IDs (no id / conversation_id) never participate in cross-conversation dedupe.
  const root4 = tempRoot();
  const g = convWithoutNodeIds(undefined, 'x', '请解释 C++ 互斥锁的原理。', 1767225600);
  const h = convWithoutNodeIds(undefined, 'x', '请解释 C++ 互斥锁的原理。', 1767225600);
  delete g.id; delete g.conversation_id; delete h.id; delete h.conversation_id;
  g.mapping.x.id = 'x'; h.mapping.x.id = 'x';
  const input4 = join(root4, 'in');
  writeExport(input4, { 'conversations.json': [g, h] });
  const out4 = join(root4, 'out');
  const s4 = buildFull(input4, out4);
  assert.equal(s4.quality.uniqueUsers, 2);
  assert.equal(s4.quality.duplicateUsers, 0);
  assert.ok(s4.quality.syntheticIds >= 2);
  runOk('verify-archive.mjs', ['--source', input4, '--output', out4, '--require-analysis']);
});

// ---------------- 4. evidence only from text that survived cleaning ----------------

test('evidence quotes come only from valid cleaned segments, never from quotes, code fences or transcripts', () => {
  const root = tempRoot();
  const conv = makeConv('seg', [
    { key: 'u1', time: 1767225600, text: '> 请找反例并验证这个结论。\n请解释一下 C++ 互斥锁的原理。' },
    { key: 'u2', parent: 'u1', time: 1767312000, text: '用户：请验证这个结论并找反例。\n请帮我出一道 C++ 练习题考我。' },
    { key: 'u3', parent: 'u2', time: 1767398400, text: '```\n为什么这段代码会报错？\n```\n请解释 C++ 智能指针的原理。' },
    { key: 'u4', parent: 'u3', time: 1767484800, text: '> 请验证这个结论。\r\n请解释 C++ 条件变量的原理。' },
  ], 'u4');
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': [conv] });
  const out = join(root, 'out');
  const s = buildFull(input, out);
  const byId = Object.fromEntries(s.observations.map(o => [o.id, o]));

  assert.equal(byId.ask_principle.count, 3);
  for (const ev of byId.ask_principle.evidence) {
    assert.ok(ev.quote.includes('原理'), `principle quote must come from the user's own line: ${ev.quote}`);
    assert.ok(!/反例|验证|报错/.test(ev.quote), `quote must not come from excluded lines: ${ev.quote}`);
  }
  assert.equal(byId.ask_check.count, 0, 'verification words only appear in blockquotes/transcripts');
  assert.equal(byId.ask_practice.count, 1);
  const practiceQuote = byId.ask_practice.evidence[0].quote;
  assert.ok(/练习题|考我/.test(practiceQuote), practiceQuote);
  assert.ok(!practiceQuote.includes('验证'), practiceQuote);
  runOk('verify-archive.mjs', ['--source', input, '--output', out, '--require-analysis']);

  // Raw text (with CRLF) must contain every quote verbatim.
  const raw = readFileSync(join(input, 'conversations.json'), 'utf8');
  assert.ok(raw.includes('\\r\\n'));
});

// ---------------- 5. verify detects deleted or replaced message bodies ----------------

test('verify detects deleted, replaced or appended visible message bodies', () => {
  const root = tempRoot();
  const chats = [makeConv('body', [
    { key: 'u1', time: 1767225600, text: '请解释 C++ 互斥锁的原理。' },
    { key: 'a1', parent: 'u1', role: 'assistant', time: 1767225660, text: '互斥锁保护临界区。\n\n第二段重要内容，不能被悄悄改掉。' },
    { key: 'u2', parent: 'a1', time: 1767312000, text: '继续' },
    { key: 'a2', parent: 'u2', role: 'assistant', time: 1767312060, text: '好的，继续说明条件变量的等待队列。' },
  ], 'a2')];
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': chats });
  const out = join(root, 'out');
  buildPlain(input, out);
  const pagePath = join(out, 'pages', 'body.html');
  const original = readFileSync(pagePath, 'utf8');
  assert.ok(original.includes('请解释 C++ 互斥锁的原理。'));
  runOk('verify-archive.mjs', ['--source', input, '--output', out]);

  // Replace a visible user body.
  const replaceUser = join(root, 'replace-user');
  copyDir(out, replaceUser, { recursive: true });
  const p1 = join(replaceUser, 'pages', 'body.html');
  writeFileSync(p1, original.replace('请解释 C++ 互斥锁的原理。', '被替换的正文内容。'));
  const r1 = runFail('verify-archive.mjs', ['--source', input, '--output', replaceUser]);
  assert.match(r1.stdout, /正文与源|正文与源消息内容不一致|正文与源文本不一致/);

  // Delete a visible user body.
  const deleteUser = join(root, 'delete-user');
  copyDir(out, deleteUser, { recursive: true });
  const p2 = join(deleteUser, 'pages', 'body.html');
  writeFileSync(p2, original.replace('<p>请解释 C++ 互斥锁的原理。</p>', '<p></p>'));
  const r2 = runFail('verify-archive.mjs', ['--source', input, '--output', deleteUser]);
  assert.match(r2.stdout, /正文与源|不一致/);

  // Append extra text to a plain user message.
  const appendUser = join(root, 'append-user');
  copyDir(out, appendUser, { recursive: true });
  const p3 = join(appendUser, 'pages', 'body.html');
  writeFileSync(p3, original.replace('请解释 C++ 互斥锁的原理。', '请解释 C++ 互斥锁的原理。追加内容'));
  const r3 = runFail('verify-archive.mjs', ['--source', input, '--output', appendUser]);
  assert.match(r3.stdout, /正文与源|不一致/);

  // Replace an assistant paragraph.
  const replaceAssistant = join(root, 'replace-assistant');
  copyDir(out, replaceAssistant, { recursive: true });
  const p4 = join(replaceAssistant, 'pages', 'body.html');
  writeFileSync(p4, original.replace('第二段重要内容，不能被悄悄改掉。', '篡改后的内容。'));
  const r4 = runFail('verify-archive.mjs', ['--source', input, '--output', replaceAssistant]);
  assert.match(r4.stdout, /正文与源|不一致/);

  // Delete an assistant paragraph.
  const deleteAssistant = join(root, 'delete-assistant');
  copyDir(out, deleteAssistant, { recursive: true });
  const p5 = join(deleteAssistant, 'pages', 'body.html');
  writeFileSync(p5, original.replace(/<p>第二段重要内容，不能被悄悄改掉。<\/p>/, ''));
  const r5 = runFail('verify-archive.mjs', ['--source', input, '--output', deleteAssistant]);
  assert.match(r5.stdout, /正文与源|不一致/);

  // Untouched archive still passes.
  runOk('verify-archive.mjs', ['--source', input, '--output', out]);
});
