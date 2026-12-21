import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync, existsSync, cpSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  tempRoot, runOk, runFail, runCli, makeConv, handoffFixture, writeExport, buildFull, buildPlain,
} from './_helpers.mjs';

const summaryOf = out => JSON.parse(readFileSync(join(out, 'insights', 'summary.json'), 'utf8'));

test('empty set, assistant-only, image-only and invalid timestamps do not crash or fabricate dates', () => {
  const root = tempRoot();
  const chats = [
    makeConv('only-a', [{ key: 'a1', role: 'assistant', time: 1767225600, text: '只有助手回答，没有用户消息。' }], 'a1'),
    { id: 'empty', conversation_id: 'empty', title: '空对话', mapping: {}, current_node: null, create_time: null, update_time: null },
    makeConv('img-only', [{ key: 'p1', time: null, contentType: 'multimodal_text', parts: [{ content_type: 'image_asset_pointer', asset_pointer: 'file-missing-image', width: 64, height: 64 }] }], 'p1'),
    makeConv('bad-time', [
      { key: 'b1', parent: null, time: null, text: '继续' },
      { key: 'b2', parent: 'b1', time: '', text: '继续' },
      { key: 'b3', parent: 'b2', time: 'not-a-number', text: '继续' },
      { key: 'b4', parent: 'b3', time: 0, text: '继续' },
    ], 'b4'),
    makeConv('valid', [{ key: 'v1', time: Date.parse('2026-02-01T04:00:00Z') / 1000, text: '请解释一下 C++ 智能指针的原理。' }], 'v1'),
  ];
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': chats });
  const out = join(root, 'out');
  const s = buildFull(input, out);
  assert.equal(s.quality.conversations, 5);
  assert.equal(s.quality.grossUsers, 6);
  assert.equal(s.quality.uniqueUsers, 6);
  assert.equal(s.quality.unknownTime, 5);
  assert.equal(Object.values(s.domains).reduce((a, b) => a + b, 0), 6);
  assert.equal(s.domains.code, 1);
  assert.equal(s.domains.unknown, 5);
  assert.equal(s.purposes.unknown, 5);
  assert.deepEqual(s.daily.map(d => [d.date, d.count]), [['2026-02-01', 1]]);
  assert.deepEqual(s.range, { start: '2026-02-01', end: '2026-02-01', days: 1, activeDays: 1, longestStreak: 1, meanAll: 1, meanActive: 1 });
  assert.equal(s.conversationCreation.invalid, 3);
  assert.equal(s.conversationCreation.outsideWindow, 1);
  const labels = readFileSync(join(out, 'insights', 'labels.csv'), 'utf8').trim().split('\n');
  assert.equal(labels.length, 7);
  assert.ok(labels.some(l => l.includes('image_only')));
  const html = readFileSync(join(out, 'insights', 'index.html'), 'utf8');
  const md = readFileSync(join(out, 'insights', 'report.md'), 'utf8');
  for (const text of [html, md, readFileSync(join(out, 'insights', 'summary.json'), 'utf8')]) {
    assert.ok(!/NaN|1970-01-01|Infinity/.test(text), 'must not contain NaN, Infinity or fabricated 1970 dates');
  }
  const imgPage = readFileSync(join(out, 'pages', 'img-only.html'), 'utf8');
  assert.ok(imgPage.includes('missing-media') && imgPage.includes('file-missing-image'));
  const emptyPage = readFileSync(join(out, 'pages', 'empty.html'), 'utf8');
  assert.ok(!emptyPage.includes('class="user-message"') && !emptyPage.includes('class="assistant-message"'));
  runOk('verify-archive.mjs', ['--source', input, '--output', out, '--require-analysis']);

  // No valid date at all → empty arrays, null means, explicit "无有效日期".
  const root2 = tempRoot();
  const input2 = join(root2, 'in');
  writeExport(input2, { 'conversations.json': [chats[0], chats[1], chats[3]] });
  const out2 = join(root2, 'out');
  const s2 = buildFull(input2, out2);
  assert.deepEqual(s2.daily, []);
  assert.deepEqual(s2.weekly, []);
  assert.deepEqual(s2.monthly, []);
  assert.equal(s2.range.meanAll, null);
  assert.equal(s2.range.meanActive, null);
  assert.equal(s2.range.days, 0);
  assert.equal(s2.hours.reduce((a, h) => a + h.count, 0), 0);
  const html2 = readFileSync(join(out2, 'insights', 'index.html'), 'utf8');
  const md2 = readFileSync(join(out2, 'insights', 'report.md'), 'utf8');
  assert.ok(html2.includes('无有效日期') && md2.includes('无有效日期'));
  assert.ok(!/NaN/.test(html2 + md2));
  runOk('verify-archive.mjs', ['--source', input2, '--output', out2, '--require-analysis']);
});

test('shared node ids, different ids with identical text, duplicates and conflicts follow the spec', () => {
  const root = tempRoot();
  // Different node IDs with identical text must not be merged.
  const a = makeConv('d1', [{ key: 'a1', time: 1767225600, text: '继续' }], 'a1');
  const b = makeConv('d2', [{ key: 'b1', time: 1767312000, text: '继续' }], 'b1');
  const input = join(root, 'same-text');
  writeExport(input, { 'conversations.json': [a, b] });
  const out = join(root, 'same-text-out');
  const s = buildFull(input, out);
  assert.equal(s.quality.uniqueUsers, 2);
  assert.equal(s.domains.unknown, 2);
  assert.equal(s.purposes.unknown, 2);

  // Identical duplicate conversation objects are deduped once.
  const root2 = tempRoot();
  const input2 = join(root2, 'dup');
  const chats = handoffFixture();
  writeExport(input2, { 'conversations.json': [chats[0], chats[1], JSON.parse(JSON.stringify(chats[0]))] });
  const out2 = join(root2, 'dup-out');
  const s2 = buildFull(input2, out2);
  assert.equal(s2.quality.conversations, 2);
  assert.equal(s2.quality.duplicateConversations, 1);
  assert.equal(s2.quality.grossUsers, 8);
  assert.equal(s2.quality.uniqueUsers, 7);

  // Same conversation ID with different content → explicit failure.
  const root3 = tempRoot();
  const input3 = join(root3, 'conflict');
  const modified = JSON.parse(JSON.stringify(chats[0]));
  modified.title = '另一个标题';
  writeExport(input3, { 'conversations.json': [chats[0], chats[1], modified] });
  const r3 = runFail('build-archive.mjs', ['--source', input3, '--output', join(root3, 'out')]);
  assert.match(r3.stderr, /会话 ID 冲突/);
  assert.ok(!existsSync(join(root3, 'out')));

  // Same node ID with different content across conversations → analysis stops with conflict; reader still works.
  const root4 = tempRoot();
  const input4 = join(root4, 'node-conflict');
  const c1 = makeConv('x1', [{ key: 'shared', messageId: 'm-same', time: 1767225600, text: '请解释原理。' }], 'shared');
  const c2 = makeConv('x2', [{ key: 'shared', messageId: 'm-same', time: 1767225600, text: '完全不同的内容。' }], 'shared');
  writeExport(input4, { 'conversations.json': [c1, c2] });
  const r4 = runFail('build-archive.mjs', ['--source', input4, '--output', join(root4, 'full'), '--analysis', '--timezone', 'Asia/Shanghai']);
  assert.match(r4.stderr, /节点 ID 冲突/);
  assert.ok(!existsSync(join(root4, 'full')));
  const plainOut = join(root4, 'plain');
  runOk('build-archive.mjs', ['--source', input4, '--output', plainOut]);
  runOk('verify-archive.mjs', ['--source', input4, '--output', plainOut]);
  assert.ok(!existsSync(join(plainOut, 'insights')));
});

test('broken chains, cycles and corrupt data fail explicitly instead of looking like empty sets', () => {
  const root = tempRoot();
  const broken = { id: 'broken', mapping: { a: { id: 'a', parent: 'missing', children: [], message: { id: 'm1', author: { role: 'user' }, create_time: 1767225600, content: { content_type: 'text', parts: ['继续'] }, metadata: {} } } }, current_node: 'a', create_time: 1767225600, update_time: 1767225600 };
  const input = join(root, 'broken');
  writeExport(input, { 'conversations.json': [broken] });
  const r = runFail('build-archive.mjs', ['--source', input, '--output', join(root, 'broken-out')]);
  assert.match(r.stderr, /断链/);
  assert.ok(!existsSync(join(root, 'broken-out')));

  const cycle = { id: 'cycle', mapping: {
    a: { id: 'a', parent: 'b', children: [], message: { id: 'm1', author: { role: 'user' }, create_time: 1767225600, content: { content_type: 'text', parts: ['继续'] }, metadata: {} } },
    b: { id: 'b', parent: 'a', children: [], message: { id: 'm2', author: { role: 'assistant' }, create_time: 1767225601, content: { content_type: 'text', parts: ['好'] }, metadata: {} } },
  }, current_node: 'a', create_time: 1767225600, update_time: 1767225601 };
  const input2 = join(root, 'cycle');
  writeExport(input2, { 'conversations.json': [cycle] });
  const r2 = runFail('build-archive.mjs', ['--source', input2, '--output', join(root, 'cycle-out')]);
  assert.match(r2.stderr, /循环/);

  const input3 = join(root, 'corrupt');
  mkdirSync(input3, { recursive: true });
  writeFileSync(join(input3, 'conversations.json'), '[{"id":"ok","mapping":{},"current_node":null}, BROKEN "SECRET-CHAT-MARKER-123"]');
  const r3 = runFail('build-archive.mjs', ['--source', input3, '--output', join(root, 'corrupt-out')]);
  assert.match(r3.stderr, /无法解析/);
  assert.ok(!(r3.stderr + r3.stdout).includes('SECRET-CHAT-MARKER-123'), 'errors must not echo chat content');
  assert.ok(!existsSync(join(root, 'corrupt-out')));

  // Manifest pointing to a missing shard must fail, not silently read the first shard.
  const input4 = join(root, 'missing-shard');
  writeExport(input4, {
    'export_manifest.json': { logical_files: { 'conversations.json': { files: ['conversations-000.json', 'conversations-001.json'] } } },
    'conversations-000.json': handoffFixture().slice(0, 1),
  });
  const r4 = runFail('build-archive.mjs', ['--source', input4, '--output', join(root, 'missing-shard-out')]);
  assert.match(r4.stderr, /分片/);
  assert.ok(!existsSync(join(root, 'missing-shard-out')));

  // Ambiguous sources without manifest.
  const input5 = join(root, 'ambiguous');
  writeExport(input5, { 'conversations.json': handoffFixture(), 'conversations-0.json': handoffFixture() });
  const r5 = runFail('build-archive.mjs', ['--source', input5, '--output', join(root, 'ambiguous-out')]);
  assert.match(r5.stderr, /不明确/);

  // Manifest path traversal / bad shard name.
  const input6 = join(root, 'traversal');
  writeExport(input6, { 'export_manifest.json': { logical_files: { 'conversations.json': { files: ['../outside.json'] } } } });
  const r6 = runFail('build-archive.mjs', ['--source', input6, '--output', join(root, 'traversal-out')]);
  assert.match(r6.stderr, /不合法|不存在/);
});

test('CLI rejects unknown flags, bad values, existing outputs and overlapping paths; source stays untouched', () => {
  const root = tempRoot();
  const input = join(root, '输入 目录');
  writeExport(input, { 'conversations.json': handoffFixture() });
  const sourceFile = join(input, 'conversations.json');
  const before = readFileSync(sourceFile, 'utf8');
  const mtimeBefore = statSync(sourceFile).mtimeMs;

  for (const args of [
    ['--source', input, '--output', join(root, 'o1'), '--ai'],
    ['--source', input, '--output', join(root, 'o2'), '--anlaysis'],
    ['--source', input, '--output', join(root, 'o3'), '--analysis=yes'],
    ['--source', input, '--output'],
    ['--source', '--output', join(root, 'o4')],
    ['--source=', '--output', join(root, 'o5')],
    ['--source', input, '--output', join(root, 'o6'), '--timezone', 'Mars/Olympus'],
    ['--source', input, '--output', join(root, 'o7'), '--timezone', '+08:00'],
    ['--source', input, '--output', join(root, 'o8'), 'extra'],
  ]) {
    const r = runFail('build-archive.mjs', args);
    assert.ok(r.status > 0, args.join(' '));
  }
  for (const name of ['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'o8']) assert.ok(!existsSync(join(root, name)), name);

  // Existing output directory with a sentinel file must be preserved.
  const existing = join(root, 'existing');
  mkdirSync(existing);
  writeFileSync(join(existing, 'sentinel.txt'), 'do-not-touch');
  const rExist = runFail('build-archive.mjs', ['--source', input, '--output', existing]);
  assert.match(rExist.stderr, /已存在/);
  assert.equal(readFileSync(join(existing, 'sentinel.txt'), 'utf8'), 'do-not-touch');
  assert.deepEqual(readdirSync(existing), ['sentinel.txt']);

  // Output inside source, equal to source, or an ancestor.
  for (const target of [input, join(input, 'nested-out')]) {
    const r = runFail('build-archive.mjs', ['--source', input, '--output', target]);
    assert.ok(r.status > 0);
  }
  assert.ok(!existsSync(join(input, 'nested-out')));

  // Successful builds never modify the source, and leave no staging dirs behind.
  const out = join(root, 'ok-out');
  runOk('build-archive.mjs', ['--source', input, '--output', out]);
  runOk('verify-archive.mjs', ['--source', input, '--output', out]);
  assert.equal(readFileSync(sourceFile, 'utf8'), before);
  assert.equal(statSync(sourceFile).mtimeMs, mtimeBefore);
  assert.ok(!readdirSync(root).some(n => n.includes('.staging-')));

  // --help exits 0 and documents the two modes.
  const help = runOk('build-archive.mjs', ['--help']);
  assert.match(help.stdout, /--analysis/);
  assert.match(help.stdout, /--timezone/);
  const helpV = runOk('verify-archive.mjs', ['--help']);
  assert.match(helpV.stdout, /--require-analysis/);
  // verify rejects unknown flags
  runFail('verify-archive.mjs', ['--source', input, '--output', out, '--ai']);
  runFail('verify-archive.mjs', ['--source', input, '--output', join(root, 'nope')]);
});

test('verify detects tampering and enforces --require-analysis', () => {
  const root = tempRoot();
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': handoffFixture() });
  const plain = join(root, 'plain');
  buildPlain(input, plain);
  runOk('verify-archive.mjs', ['--source', input, '--output', plain]);
  const rReq = runFail('verify-archive.mjs', ['--source', input, '--output', plain, '--require-analysis']);
  assert.match(rReq.stdout + rReq.stderr, /require-analysis|insights/);
  assert.ok(!readFileSync(join(plain, 'index.html'), 'utf8').includes('insights/index.html'));

  const full = join(root, 'full');
  buildFull(input, full);
  runOk('verify-archive.mjs', ['--source', input, '--output', full, '--require-analysis']);

  const tamper1 = join(root, 'tamper-summary');
  cpSync(full, tamper1, { recursive: true });
  const summary = JSON.parse(readFileSync(join(tamper1, 'insights', 'summary.json'), 'utf8'));
  summary.domains.code += 1;
  writeFileSync(join(tamper1, 'insights', 'summary.json'), JSON.stringify(summary, null, 2));
  const r1 = runFail('verify-archive.mjs', ['--source', input, '--output', tamper1, '--require-analysis']);
  assert.match(r1.stdout, /不一致/);

  const tamper2 = join(root, 'tamper-md');
  cpSync(full, tamper2, { recursive: true });
  writeFileSync(join(tamper2, 'insights', 'report.md'), readFileSync(join(tamper2, 'insights', 'report.md'), 'utf8').replace('本地分析报告', '被改过的报告'));
  const r2 = runFail('verify-archive.mjs', ['--source', input, '--output', tamper2, '--require-analysis']);
  assert.match(r2.stdout, /report\.md/);

  const tamper3 = join(root, 'tamper-page');
  cpSync(full, tamper3, { recursive: true });
  writeFileSync(join(tamper3, 'pages', 'c-a.html'), readFileSync(join(tamper3, 'pages', 'c-a.html'), 'utf8').replace('data-node-id="u4"', 'data-node-id="zz"'));
  const r3 = runFail('verify-archive.mjs', ['--source', input, '--output', tamper3, '--require-analysis']);
  assert.match(r3.stdout, /不一致|锚点|节点/);

  // verify must never modify the archive it checks
  const before = readFileSync(join(full, 'insights', 'summary.json'), 'utf8');
  runOk('verify-archive.mjs', ['--source', input, '--output', full, '--require-analysis']);
  assert.equal(readFileSync(join(full, 'insights', 'summary.json'), 'utf8'), before);
  assert.deepEqual(readdirSync(join(full, 'insights')).sort(), ['daily.csv', 'index.html', 'labels.csv', 'report.md', 'summary.json']);
});
