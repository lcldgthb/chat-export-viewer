import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync, existsSync, cpSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  repoRoot, tempRoot, runOk, runFail, runCli, makeConv, handoffFixture, writeExport,
  buildFull, buildPlain, stripGenerated,
} from './_helpers.mjs';

function summaryOf(out) { return JSON.parse(readFileSync(join(out, 'insights', 'summary.json'), 'utf8')); }
function fields(actual, expected) { for (const [k, v] of Object.entries(expected)) assert.equal(actual[k], v, k); }

test('handoff variants: conversation order does not change attribution or counts', () => {
  const root = tempRoot();
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': handoffFixture().slice().reverse() });
  const out = join(root, 'out');
  const s = buildFull(input, out);
  fields(s.quality, { grossUsers: 8, duplicateUsers: 1, uniqueUsers: 7, unknownTime: 1, branchUsers: 1 });
  fields(s.domains, { code: 3, math: 2, unknown: 2 });
  fields(s.purposes, { explain: 2, debug: 1, practice: 2, unknown: 2 });
  const principle = s.observations.find(o => o.id === 'ask_principle');
  assert.deepEqual(principle.evidence.map(e => [e.conversationId, e.nodeId, e.anchor]).sort(), [['c-a', 'u1', 'm0'], ['c-b', 'v1', 'm2']]);
  assert.equal(principle.multiDay, true);
  runOk('verify-archive.mjs', ['--source', input, '--output', out, '--require-analysis']);
});

test('handoff variants: UTC timezone buckets are correct and differ from Asia/Shanghai', () => {
  const root = tempRoot();
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': handoffFixture() });
  const out = join(root, 'utc');
  runOk('build-archive.mjs', ['--source', input, '--output', out, '--analysis', '--timezone', 'UTC']);
  const s = summaryOf(out);
  assert.equal(s.timezone, 'UTC');
  assert.deepEqual(s.daily.map(d => [d.date, d.count]), [['2026-01-01', 4], ['2026-01-02', 0], ['2026-01-03', 2]]);
  fields(s.range, { days: 3, activeDays: 2, longestStreak: 1, meanAll: 2, meanActive: 3 });
  const principle = s.observations.find(o => o.id === 'ask_principle');
  assert.equal(principle.evidence.find(e => e.nodeId === 'v1').date, '2026-01-03');
  assert.equal(principle.evidence.find(e => e.nodeId === 'u1').date, '2026-01-01');
  runOk('verify-archive.mjs', ['--source', input, '--output', out, '--require-analysis']);
});

test('handoff variants: removing one practice request lowers count and drops multi-day claim', () => {
  const root = tempRoot();
  const chats = handoffFixture();
  const cb = chats.find(c => c.id === 'c-b');
  cb.mapping.v2.message.content.parts = ['继续'];
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': chats });
  const out = join(root, 'out');
  const s = buildFull(input, out);
  assert.deepEqual(s.daily.map(d => [d.date, d.count]), [['2026-01-01', 1], ['2026-01-02', 3], ['2026-01-03', 0], ['2026-01-04', 2]]);
  assert.equal(s.quality.uniqueUsers, 7);
  const practice = s.observations.find(o => o.id === 'ask_practice');
  assert.equal(practice.count, 1);
  assert.equal(practice.conversationCount, 1);
  assert.equal(practice.multiDay, false);
  assert.ok(!practice.statement.includes('多个日期'), practice.statement);
  assert.ok(!/在\s*多个日期出现/.test(practice.statement));
  const html = readFileSync(join(out, 'insights', 'index.html'), 'utf8');
  const md = readFileSync(join(out, 'insights', 'report.md'), 'utf8');
  assert.ok(!html.includes('id="obs-ask_practice"') || html.includes('一次性或证据不足'));
  assert.ok(md.includes('### 索要练习（一次性或证据不足）'));
  assert.ok(!md.includes('### 索要练习（在多个日期出现）'));
  runOk('verify-archive.mjs', ['--source', input, '--output', out, '--require-analysis']);
});

test('handoff variants: manifest shards, export_files, unmanifested shards and no attachment map match single-file build', () => {
  const root = tempRoot();
  const chats = handoffFixture();
  const singleIn = join(root, 'single');
  writeExport(singleIn, { 'conversations.json': chats });
  const singleOut = join(root, 'single-out');
  const base = buildFull(singleIn, singleOut);
  const baseSummary = stripGenerated(base);
  const baseReport = readFileSync(join(singleOut, 'insights', 'report.md'), 'utf8');
  const baseHtml = readFileSync(join(singleOut, 'insights', 'index.html'), 'utf8');

  const variants = {
    manifestLogical: {
      'export_manifest.json': { logical_files: { 'conversations.json': { files: ['conversations-000.json', 'conversations-001.json'] } } },
      'conversations-000.json': [chats[0]],
      'conversations-001.json': [chats[1]],
    },
    manifestExportFiles: {
      'export_manifest.json': { export_files: [{ path: 'conversations-001.json' }, { path: 'conversations-000.json' }] },
      'conversations-000.json': [chats[0]],
      'conversations-001.json': [chats[1]],
    },
    directoryShards: {
      'conversations-0.json': [chats[0]],
      'conversations-1.json': [chats[1]],
    },
    bomSingle: {
      'conversations.json': '\uFEFF' + JSON.stringify(chats),
    },
  };
  for (const [name, files] of Object.entries(variants)) {
    const input = join(root, 'in-' + name);
    writeExport(input, files);
    const out = join(root, 'out-' + name);
    const s = buildFull(input, out);
    assert.deepEqual(stripGenerated(s), baseSummary, name);
    assert.equal(readFileSync(join(out, 'insights', 'report.md'), 'utf8'), baseReport, name);
    assert.equal(readFileSync(join(out, 'insights', 'index.html'), 'utf8'), baseHtml, name);
    assert.equal(readFileSync(join(out, 'insights', 'daily.csv'), 'utf8'), readFileSync(join(singleOut, 'insights', 'daily.csv'), 'utf8'), name);
    assert.equal(readFileSync(join(out, 'insights', 'labels.csv'), 'utf8'), readFileSync(join(singleOut, 'insights', 'labels.csv'), 'utf8'), name);
    for (const id of ['c-a', 'c-b']) {
      assert.equal(readFileSync(join(out, 'pages', id + '.html'), 'utf8'), readFileSync(join(singleOut, 'pages', id + '.html'), 'utf8'), `${name}:${id}`);
    }
    runOk('verify-archive.mjs', ['--source', input, '--output', out, '--require-analysis']);
  }
});

test('DST, cross-month and cross-year bucketing stay calendar-correct', () => {
  const root = tempRoot();
  const conv = makeConv('dst', [
    { key: 'a', parent: null, time: Date.parse('2026-03-08T06:30:00Z') / 1000, text: '为什么需要夏令时？请解释原理。' },
    { key: 'b', parent: 'a', time: Date.parse('2026-03-08T07:30:00Z') / 1000, text: '继续' },
    { key: 'c', parent: 'b', time: Date.parse('2026-11-01T05:30:00Z') / 1000, text: '请验证这个边界条件。' },
    { key: 'd', parent: 'c', time: Date.parse('2026-11-01T06:30:00Z') / 1000, text: '继续' },
    { key: 'e', parent: 'd', time: Date.parse('2025-12-31T16:30:00Z') / 1000, text: '请出一道数学题考我。' },
  ], 'e');
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': [conv] });
  const ny = join(root, 'ny');
  runOk('build-archive.mjs', ['--source', input, '--output', ny, '--analysis', '--timezone', 'America/New_York']);
  const s = summaryOf(ny);
  const dates = s.daily.map(d => d.date);
  assert.equal(new Set(dates).size, dates.length, 'no duplicate calendar days across DST');
  assert.equal(dates[0], '2025-12-31');
  assert.equal(dates[dates.length - 1], '2026-11-01');
  assert.equal(s.daily.length, 306, '2025-12-31..2026-11-01 inclusive');
  const byDate = Object.fromEntries(s.daily.map(d => [d.date, d.count]));
  assert.equal(byDate['2025-12-31'], 1);
  assert.equal(byDate['2026-03-08'], 2);
  assert.equal(byDate['2026-11-01'], 2);
  assert.equal(byDate['2026-03-09'], 0);
  assert.equal(s.hours.find(h => h.hour === 1).count, 3, 'hour 01 on Mar 8 plus the two repeated 01:30 hours on Nov 1');
  assert.equal(s.hours.find(h => h.hour === 3).count, 1, 'spring-forward skips 02 and lands at 03');
  const monthly = Object.fromEntries(s.monthly.map(m => [m.month, m.count]));
  assert.equal(monthly['2025-12'], 1);
  assert.equal(monthly['2026-03'], 2);
  assert.equal(monthly['2026-11'], 2);
  assert.equal(s.weekly.reduce((a, w) => a + w.count, 0), 5);
  assert.equal(s.weekly[0].weekStart, '2025-12-29', 'Monday-start week for 2025-12-31');
  runOk('verify-archive.mjs', ['--source', input, '--output', ny, '--require-analysis']);

  const sh = join(root, 'sh');
  runOk('build-archive.mjs', ['--source', input, '--output', sh, '--analysis', '--timezone', 'Asia/Shanghai']);
  const ss = summaryOf(sh);
  assert.equal(ss.daily[0].date, '2026-01-01');
  assert.equal(ss.daily[0].count, 1, '2025-12-31T16:30Z is 2026-01-01 00:30 in Shanghai');
  assert.equal(ss.monthly[0].month, '2026-01');
  assert.equal(ss.hours.find(h => h.hour === 0).count, 1);
});

test('different inputs produce different numbers, reports and suggestions', () => {
  const root = tempRoot();
  const aIn = join(root, 'a-in');
  writeExport(aIn, { 'conversations.json': handoffFixture() });
  const aOut = join(root, 'a-out');
  const a = buildFull(aIn, aOut);

  const chats = handoffFixture();
  const c = makeConv('c-c', [
    { key: 'x1', parent: null, time: Date.parse('2026-01-06T02:00:00Z') / 1000, text: '请验证这个边界条件，并找反例。' },
    { key: 'x2', parent: 'x1', time: Date.parse('2026-01-07T02:00:00Z') / 1000, text: '为什么这个方案更稳定？请解释底层机制。' },
  ], 'x2');
  chats.push(c);
  const bIn = join(root, 'b-in');
  writeExport(bIn, { 'conversations.json': chats });
  const bOut = join(root, 'b-out');
  const b = buildFull(bIn, bOut);
  assert.equal(b.quality.uniqueUsers, a.quality.uniqueUsers + 2);
  assert.equal(b.quality.conversations, a.quality.conversations + 1);
  assert.equal(Object.values(b.domains).reduce((x, y) => x + y, 0), b.quality.uniqueUsers);
  assert.equal(Object.values(b.purposes).reduce((x, y) => x + y, 0), b.quality.uniqueUsers);
  const checkA = a.observations.find(o => o.id === 'ask_check');
  const checkB = b.observations.find(o => o.id === 'ask_check');
  assert.equal(checkA.count, 0);
  assert.equal(checkB.count, 1);
  assert.equal(checkB.multiDay, false);
  assert.notEqual(readFileSync(join(aOut, 'insights', 'index.html'), 'utf8'), readFileSync(join(bOut, 'insights', 'index.html'), 'utf8'));
  assert.notEqual(readFileSync(join(aOut, 'insights', 'report.md'), 'utf8'), readFileSync(join(bOut, 'insights', 'report.md'), 'utf8'));
  assert.notEqual(readFileSync(join(aOut, 'insights', 'daily.csv'), 'utf8'), readFileSync(join(bOut, 'insights', 'daily.csv'), 'utf8'));
  assert.notEqual(readFileSync(join(aOut, 'insights', 'labels.csv'), 'utf8'), readFileSync(join(bOut, 'insights', 'labels.csv'), 'utf8'));
  runOk('verify-archive.mjs', ['--source', bIn, '--output', bOut, '--require-analysis']);
});

test('deterministic rebuild: same input gives identical reports in a fresh output directory', () => {
  const root = tempRoot();
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': handoffFixture() });
  const out1 = join(root, 'one'), out2 = join(root, 'two');
  const s1 = buildFull(input, out1), s2 = buildFull(input, out2);
  assert.deepEqual(stripGenerated(s1), stripGenerated(s2));
  for (const f of ['index.html', 'report.md', 'daily.csv', 'labels.csv']) {
    assert.equal(readFileSync(join(out1, 'insights', f), 'utf8'), readFileSync(join(out2, 'insights', f), 'utf8'), f);
  }
  for (const f of ['c-a.html', 'c-b.html']) assert.equal(readFileSync(join(out1, 'pages', f), 'utf8'), readFileSync(join(out2, 'pages', f), 'utf8'), f);
});
