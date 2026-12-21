import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { tempRoot, writeExport, makeConv, buildPlain, copyDir, repoRoot } from './_helpers.mjs';
import { runAiCli, parseCliOptions } from '../src/ai/cli.mjs';
import { loadAiContext, parseFilters, selectMessages } from '../src/ai/selection.mjs';
import { buildPlan } from '../src/ai/plan.mjs';
import { normalizeBaseUrl } from '../src/ai/url.mjs';
import { redactText, redactUserMessage, meaningfulText, containsPlaceholder } from '../src/ai/redact.mjs';
import { createChatAdapter } from '../src/ai/adapter.mjs';
import { EXIT } from '../src/ai/errors.mjs';

const FAKE_KEY = ['sk-', 'test-REVIEWFIX0123456789abcdef'].join('');
const URL_ROOT = 'https://gateway.example/v1';
const ENV = { LOCALCHAT_API_KEY: FAKE_KEY, LOCALCHAT_KEY_FOR: URL_ROOT };
const CLOCK = { now: () => Date.parse('2026-12-21T12:00:00Z'), sleep: async () => {} };
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

function makeIO({ send = true, synthesis = true, resume = true, view = [], tty = true } = {}) {
  const out = [];
  const views = [...view];
  return {
    isTTY: tty,
    write(s) { out.push(String(s)); },
    writeErr(s) { out.push(String(s)); },
    async readLine(prompt) {
      out.push(String(prompt));
      const phrase = /确认-[0-9A-F]{8}/.exec(prompt);
      if (!phrase) return null;
      if (prompt.includes('发送前核对')) {
        if (views.length) return 'v ' + views.shift();
        return send ? phrase[0] : '';
      }
      if (prompt.includes('综合轮需单独确认')) return synthesis ? phrase[0] : '';
      if (prompt.includes('继续')) {
        if (views.length) return 'v ' + views.shift();
        return resume ? phrase[0] : '';
      }
      return null;
    },
    close() {},
    get out() { return out.join(''); },
  };
}

function chatResponse(result, extra = {}, usage = { prompt_tokens: 45, completion_tokens: 15, total_tokens: 60 }) {
  return {
    kind: 'response', status: 200,
    bodyText: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(result), ...extra } }], usage }),
  };
}

function defaultBatch(call) {
  const d = call.content;
  return {
    batchId: d.batchId,
    labels: d.items.map(it => ({ ref: it.ref, domain: 'code', purpose: 'explain', reason: '虚构测试标签' })),
    uncertain: [],
    observations: [{ kind: 'thinking', claim: '虚构观察：先问原理', support: [d.items[0].ref], counter: [], limits: '仅本批', suggestion: '先写假设' }],
  };
}
function defaultSynth(call) {
  return { observations: [{ kind: 'learning', claim: '虚构综合观察', support: call.content.allowedRefs.slice(0, 2), counter: [], limits: '仅本次选区', suggestion: '记录错题' }] };
}

function makeTransport({ handler, extra = {} } = {}) {
  const calls = [];
  const transport = async req => {
    const body = JSON.parse(req.body);
    const content = JSON.parse(body.messages[1].content);
    const call = { url: req.url, headers: req.headers, body, content, batchId: content.batchId || 'SYN', timeoutMs: req.timeoutMs };
    calls.push(call);
    if (handler) { const r = await handler(call, calls.length); if (r) return r; }
    return chatResponse(content.task === 'classify_and_extract' ? defaultBatch(call) : defaultSynth(call), extra);
  };
  return { transport, calls };
}

// ---------- shared fictional fixtures ----------

const FIX = (() => {
  const root = tempRoot('lca-reviewfix-');
  const source = path.join(root, 'in');
  const archive = path.join(root, 'reader');
  const longE = '请讲解排序原理。\n' + '排序比较方法需要核对。'.repeat(24) + '\n请比较最后一段的内存开销。' + '还有速度。'.repeat(60);
  const conv = (id, text) => makeConv(id, [{ key: 'n' + id, role: 'user', time: 1770000000, text }], 'n' + id);
  writeExport(source, {
    'conversations.json': [
      conv('A', '请解释互斥锁为什么有效。'),
      conv('C1', '请比较两种解题思路。'),
      conv('D', '请解释这些材料吗？\n![IMG_SENTINEL](sandbox:/mnt/data/graph.png)\n[DOC_SENTINEL.pdf](sandbox:/mnt/data/DOC_SENTINEL.pdf)\n文件位置 D:\\Study Notes\\PATH_SENTINEL.txt'),
      conv('E', longE),
      conv('F', '请解释这个配置。\nAPI_KEY=\n' + ['sk-', 'crosslineFAKE0123456789'].join('') + '\n密码：\nnot-a-real-password-xyz'),
    ],
  });
  buildPlain(source, archive, ['--timezone', 'Asia/Shanghai']);
  const ctx = loadAiContext({ source, archive });
  return { root, source, archive, ctx, longE };
})();

const FIX_DATE = (() => {
  const u = FIX.ctx.users.find(x => x.conversationId === 'A');
  return u.date;
})();

function sendArgs(output, extra = [], conv = 'A') {
  return [
    '--source', FIX.source, '--archive', FIX.archive, '--send', '--output', output,
    '--conversation', conv, '--base-url', URL_ROOT, '--model', 'fictional', ...extra,
  ];
}

function splitOptionsForE() {
  const opt = parseCliOptions({ 'base-url': URL_ROOT, model: 'fictional' });
  const sel = selectMessages(FIX.ctx, parseFilters({ conversation: 'E' }));
  const whole = buildPlan({ context: FIX.ctx, selection: sel, options: opt });
  const cap = whole.batches[0].bodyBytes - 100;
  return { cap, args: ['--max-input-bytes', String(cap), '--max-requests', '6'] };
}

// ---------- P0-1: conversation alias / ID collisions ----------

test('P0-1 alias: ambiguous bare C1 is rejected; code:/id: are explicit; list is copyable; summary shows code and date range', async () => {
  const ctx = FIX.ctx;
  assert.equal(ctx.convByCode.get('c1'), 'A', 'fixture: code C1 belongs to real ID A');
  assert.throws(() => selectMessages(ctx, parseFilters({ conversation: 'C1' })), /歧义/);
  assert.throws(() => selectMessages(ctx, parseFilters({ conversation: 'c1' })), /歧义/);
  assert.equal(selectMessages(ctx, parseFilters({ conversation: 'code:C1' })).messages[0].user.conversationId, 'A');
  assert.equal(selectMessages(ctx, parseFilters({ conversation: 'code:c1' })).messages[0].user.conversationId, 'A');
  assert.equal(selectMessages(ctx, parseFilters({ conversation: 'id:C1' })).messages[0].user.conversationId, 'C1');
  assert.equal(selectMessages(ctx, parseFilters({ conversation: 'A' })).messages[0].user.conversationId, 'A', 'non-colliding ID stays usable');
  const multi = selectMessages(ctx, parseFilters({ conversation: 'code:C1,code:C2' }));
  assert.deepEqual(multi.messages.map(m => m.user.conversationId).sort(), ['A', 'C1']);
  assert.throws(() => selectMessages(ctx, parseFilters({ conversation: 'code:C99' })), /不存在/);
  assert.throws(() => selectMessages(ctx, parseFilters({ conversation: 'id:NOPE' })), /不存在/);

  // Anchor exclusion shares the same unambiguous resolver.
  assert.throws(() => selectMessages(ctx, parseFilters({ all: true, exclude: 'C1#m0' })), /歧义/);
  const exCode = selectMessages(ctx, parseFilters({ all: true, exclude: 'code:C1#m0' }));
  assert.equal(exCode.counts.selected, 4);
  assert.ok(!exCode.messages.some(m => m.user.conversationId === 'A'));
  assert.equal(exCode.counts.included, 4);
  const exId = selectMessages(ctx, parseFilters({ all: true, exclude: 'id:C1#m0' }));
  assert.ok(!exId.messages.some(m => m.user.conversationId === 'C1'));
  assert.ok(exId.messages.some(m => m.user.conversationId === 'A'));

  // List gives directly copyable selection syntax.
  const listIO = makeIO({ tty: false });
  assert.equal(await runAiCli(['--source', FIX.source, '--archive', FIX.archive, '--list'], { io: listIO, env: {} }), 0);
  assert.ok(listIO.out.includes('--conversation code:C1') && listIO.out.includes('--conversation id:A'));

  // Preview/send summary shows the actual selected conversation code and date range, not the real ID.
  const prevIO = makeIO({ tty: false });
  assert.equal(await runAiCli(['--source', FIX.source, '--archive', FIX.archive, '--preview', '--conversation', 'code:C1'], { io: prevIO, env: {} }), 0);
  assert.ok(prevIO.out.includes(`已选会话：code:C1 日期范围 ${FIX_DATE}..${FIX_DATE}`));
  assert.ok(!prevIO.out.includes('（A）'), 'preview scope should not print the real conversation ID');

  // Ambiguous send stops before reading the key with zero requests.
  const out = path.join(FIX.root, 'ambiguous-send');
  const t = makeTransport();
  const guardedEnv = new Proxy({}, { get() { throw new Error('key must not be read for ambiguous selection'); } });
  const code = await runAiCli(sendArgs(out, [], 'C1'), { io: makeIO(), env: guardedEnv, transport: t.transport, clock: CLOCK, simulated: true });
  assert.equal(code, EXIT.USAGE);
  assert.equal(t.calls.length, 0);
  assert.ok(!fs.existsSync(out) && !fs.existsSync(path.join(FIX.root, '.ambiguous-send.ai-state')));
});

// ---------- P0-2: redaction of images, attachments, paths, credentials ----------

test('P0-2 redaction: images/attachments/nested & reference links/paths with spaces/CJK/short names/cross-line credentials', () => {
  const d = redactText('请解释这些材料吗？\n![IMG_SENTINEL](sandbox:/mnt/data/graph.png)\n[DOC_SENTINEL.pdf](sandbox:/mnt/data/DOC_SENTINEL.pdf)\n文件位置 D:\\Study Notes\\PATH_SENTINEL.txt');
  for (const s of ['IMG_SENTINEL', 'DOC_SENTINEL', 'PATH_SENTINEL']) assert.ok(!d.text.includes(s), s);
  assert.ok(d.text.includes('请解释这些材料吗？'));
  assert.ok(containsPlaceholder(d.text));

  const nested = redactText('请看 ![图 [嵌套] 说明](sandbox:/mnt/data/a(b)c.png) 和 [报告](sandbox:/mnt/data/My Report.pdf) 以及 [链接](https://example.com/a(b))');
  assert.ok(!/IMG|嵌套|a\(b\)c|My Report|example\.com|sandbox:/.test(nested.text), nested.text);
  assert.ok(nested.text.includes('请看') && nested.text.includes('链接'));

  const ref = redactText('[使用手册][manual]\n\n[manual]: https://example.invalid/docs');
  assert.ok(!/manual|example\.invalid|https?:/.test(ref.text), ref.text);
  assert.equal(meaningfulText(ref.text), '');

  const paths = redactText('路径 "D:\\Study Notes\\secret file.txt"');
  assert.ok(!/Study Notes|secret file|\.txt/.test(paths.text), paths.text);
  const cjk = redactText('见 D:\\学习 资料\\报告.pdf 请查收');
  assert.ok(!/学习|资料|报告|\.pdf/.test(cjk.text), cjk.text);
  assert.ok(cjk.text.includes('见'));
  const posix = redactText('位置 /Users/John Doe/secret.txt 请查收');
  assert.ok(!/John|secret|\.txt/.test(posix.text), posix.text);
  const shortNames = redactText('见 a.pdf 和 短.md 以及 "My File.docx"');
  assert.ok(!/a\.pdf|短\.md|My File|\.docx/.test(shortNames.text), shortNames.text);

  // Cross-line credential cue + value lines are fully excluded from fragments.
  const raw = '请解释这个配置。\nAPI_KEY=\n' + ['sk-', 'crosslineFAKE0123456789'].join('') + '\n密码：\nnot-a-real-password-xyz';
  const user = { rawText: raw, analysisText: raw, cleanReason: null, segments: [] };
  let pos = 0;
  for (const line of raw.split('\n')) { user.segments.push({ start: pos, end: pos + line.length }); pos += line.length + 1; }
  const red = redactUserMessage(user, 'U01');
  const joined = red.fragments.map(f => f.text).join('\n');
  assert.equal(red.status, 'included');
  assert.ok(joined.includes('请解释这个配置。'));
  assert.ok(!/crosslineFAKE|not-a-real-password|API_KEY|密码/.test(joined), joined);
  assert.ok(red.excludedFragments.some(f => f.reason === 'credential_cue' || f.reason === 'credential_value'));
  const onlyCred = redactUserMessage({
    rawText: '密码：\nhunter2-secret', analysisText: '密码：\nhunter2-secret', cleanReason: null,
    segments: [{ start: 0, end: 3 }, { start: 4, end: 18 }],
  }, 'U02');
  assert.equal(onlyCred.status, 'excluded');
});

test('P0-2 end-to-end: redacted fixture sends no sentinels in preview/view/requests/report; sensitive-only message sends zero', async () => {
  const prevIO = makeIO({ tty: false });
  assert.equal(await runAiCli(['--source', FIX.source, '--archive', FIX.archive, '--preview', '--conversation', 'D'], { io: prevIO, env: {} }), 0);
  assert.ok(!/IMG_SENTINEL|DOC_SENTINEL|PATH_SENTINEL/.test(prevIO.out));

  const out = path.join(FIX.root, 'redact-D');
  const t = makeTransport();
  const viewIO = makeIO({ view: ['U01', 'B01'] });
  const code = await runAiCli(sendArgs(out, [], 'D'), { io: viewIO, env: ENV, transport: t.transport, clock: CLOCK, simulated: true });
  assert.equal(code, EXIT.OK, viewIO.out);
  const allRequestText = t.calls.map(c => JSON.stringify(c.body)).join('\n');
  for (const s of ['IMG_SENTINEL', 'DOC_SENTINEL', 'PATH_SENTINEL']) {
    assert.ok(!allRequestText.includes(s), `request leaked ${s}`);
    assert.ok(!viewIO.out.includes(s), `interactive view leaked ${s}`);
  }
  assert.ok(t.calls[0].content.items.some(i => i.text.includes('请解释这些材料吗？')));
  for (const f of ['index.html', 'report.md', 'summary.json', 'coverage.json']) {
    const text = fs.readFileSync(path.join(out, f), 'utf8');
    for (const s of ['IMG_SENTINEL', 'DOC_SENTINEL', 'PATH_SENTINEL']) assert.ok(!text.includes(s), `${f} leaked ${s}`);
  }

  // Conversation F: cross-line credentials never sent; question survives.
  const outF = path.join(FIX.root, 'redact-F');
  const tF = makeTransport();
  const codeF = await runAiCli(sendArgs(outF, [], 'F'), { io: makeIO(), env: ENV, transport: tF.transport, clock: CLOCK, simulated: true });
  assert.equal(codeF, EXIT.OK);
  const bodyF = JSON.stringify(tF.calls[0].body);
  assert.ok(bodyF.includes('请解释这个配置。'));
  assert.ok(!/crosslineFAKE|not-a-real-password|API_KEY/.test(bodyF));

  // A message with only sensitive content is fully excluded: zero requests and non-zero exit.
  const onlyRoot = tempRoot('lca-review-onlys-');
  const onlySource = path.join(onlyRoot, 'in'), onlyArchive = path.join(onlyRoot, 'reader');
  writeExport(onlySource, { 'conversations.json': [makeConv('S', [{ key: 's1', role: 'user', time: 1770000000, text: ['sk-', 'onlysecret0123456789abcdef'].join('') }], 's1')] });
  buildPlain(onlySource, onlyArchive, ['--timezone', 'Asia/Shanghai']);
  const outS = path.join(onlyRoot, 'out');
  const tS = makeTransport();
  const codeS = await runAiCli(['--source', onlySource, '--archive', onlyArchive, '--send', '--output', outS, '--conversation', 'S', '--base-url', URL_ROOT, '--model', 'fictional'], { io: makeIO(), env: ENV, transport: tS.transport, clock: CLOCK, simulated: true });
  assert.equal(codeS, EXIT.CANCELLED);
  assert.equal(tS.calls.length, 0);
  assert.ok(!fs.existsSync(outS));
});

// ---------- P0-3: resume argument whitelist, path consistency, confirmation display ----------

test('P0-3 resume: rejects changed scope/cost/timeout/config with zero requests, preserves state/lock, shows target/scope/policy, supports view/cancel', async () => {
  const root = tempRoot('lca-review-resume-');
  const out = path.join(root, 'run');
  const stateDir = path.join(root, '.run.ai-state');
  const paused = await runAiCli(sendArgs(out, ['--timeout-ms', '1234']), { io: makeIO(), env: ENV, transport: makeTransport().transport, clock: CLOCK, simulated: true, shouldStop: () => true });
  assert.equal(paused, EXIT.PARTIAL);
  assert.ok(fs.existsSync(stateDir) && !fs.existsSync(out));
  const statePath = path.join(stateDir, 'state.json');
  const stateBefore = fs.readFileSync(statePath, 'utf8');
  const lockAbsent = !fs.existsSync(path.join(stateDir, 'lock'));
  assert.ok(lockAbsent, 'lock released after paused send');

  const blockedVariants = [
    ['--exclude', 'U01'], ['--max-cost', '0'], ['--timeout-ms', '4321'], ['--max-requests', '5'],
    ['--max-input-bytes', '9000'], ['--max-output-tokens', '128'], ['--max-total-tokens', '20000'],
    ['--price-input', '1', '--price-output', '2', '--currency', 'USD'], ['--model', 'other-model'],
    ['--base-url', 'https://other.example/v1'], ['--conversation', 'code:C1'], ['--from', '2026-01-01'],
  ];
  for (const extra of blockedVariants) {
    const t = makeTransport();
    const io = makeIO();
    const code = await runAiCli(['--resume', stateDir, '--send', ...extra], { io, env: ENV, transport: t.transport, clock: CLOCK, simulated: true });
    assert.notEqual(code, 0, extra.join(' '));
    assert.equal(t.calls.length, 0, 'zero requests for ' + extra.join(' '));
    assert.equal(fs.readFileSync(statePath, 'utf8'), stateBefore, 'state must be untouched for ' + extra.join(' '));
    assert.ok(!fs.existsSync(path.join(stateDir, 'lock')), 'no lock left for ' + extra.join(' '));
  }

  // Non-interactive or cancelled resume: zero requests, state untouched, lock released.
  for (const io of [makeIO({ tty: false }), makeIO({ resume: false })]) {
    const t = makeTransport();
    const code = await runAiCli(['--resume', stateDir, '--send'], { io, env: ENV, transport: t.transport, clock: CLOCK, simulated: true });
    assert.equal(code, EXIT.CANCELLED);
    assert.equal(t.calls.length, 0);
    assert.equal(fs.readFileSync(statePath, 'utf8'), stateBefore);
    assert.ok(!fs.existsSync(path.join(stateDir, 'lock')));
  }

  // A lock owned by another process is refused and must not be deleted.
  fs.writeFileSync(path.join(stateDir, 'lock'), JSON.stringify({ pid: 999999 }));
  const tLock = makeTransport();
  const codeLock = await runAiCli(['--resume', stateDir, '--send'], { io: makeIO(), env: ENV, transport: tLock.transport, clock: CLOCK, simulated: true });
  assert.equal(codeLock, EXIT.VALIDATION);
  assert.equal(tLock.calls.length, 0);
  assert.ok(fs.existsSync(path.join(stateDir, 'lock')), 'foreign lock must be preserved');
  fs.rmSync(path.join(stateDir, 'lock'));

  // Valid resume: shows normalized full URL, model, scope/date, pending batches, view hint, budget, policy, view command.
  const tOk = makeTransport();
  const ioOk = makeIO({ view: ['B01'] });
  const codeOk = await runAiCli(['--resume', stateDir, '--send'], { io: ioOk, env: ENV, transport: tOk.transport, clock: CLOCK, simulated: true });
  assert.equal(codeOk, EXIT.OK, ioOk.out);
  assert.ok(ioOk.out.includes(URL_ROOT + '/chat/completions'), 'resume summary shows full target URL');
  assert.ok(ioOk.out.includes('模型：fictional'));
  assert.ok(ioOk.out.includes(`已选会话：code:C1 日期范围 ${FIX_DATE}..${FIX_DATE}`));
  assert.ok(ioOk.out.includes('待发送批次：B01'));
  assert.ok(ioOk.out.includes('v B01') && ioOk.out.includes('待发内容查看方式'));
  assert.ok(ioOk.out.includes('剩余') && ioOk.out.includes('费用未知'));
  assert.ok(/数据政策|留存政策|政策未核实/.test(ioOk.out));
  assert.ok(ioOk.out.includes('请解释互斥锁为什么有效。'), 'v B01 view shows pending content during resume');
  assert.deepEqual(tOk.calls.map(c => c.batchId), ['B01', 'SYN']);
  assert.ok(tOk.calls.every(c => c.timeoutMs === 1234), 'resume keeps confirmed timeout');

  // State directory / output directory correspondence and overlap checks.
  const snap = path.join(root, 'snap');
  copyDir(stateDir, snap);
  const mismatch = path.join(root, 'moved-state');
  copyDir(snap, mismatch);
  const tMismatch = makeTransport();
  const codeMismatch = await runAiCli(['--resume', mismatch, '--send'], { io: makeIO(), env: ENV, transport: tMismatch.transport, clock: CLOCK, simulated: true });
  assert.equal(codeMismatch, EXIT.VALIDATION);
  assert.equal(tMismatch.calls.length, 0);
  for (const mutate of [
    s => { s.outputDir = path.join(FIX.archive, 'inside'); },
    s => { s.schemaVersion = 1; },
    s => { s.outputDir = path.join(root, 'other-output'); },
  ]) {
    const dir = path.join(root, 'bad-' + Math.random().toString(16).slice(2));
    copyDir(snap, dir);
    const s = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
    mutate(s);
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(s));
    const t = makeTransport();
    const code = await runAiCli(['--resume', dir, '--send'], { io: makeIO(), env: ENV, transport: t.transport, clock: CLOCK, simulated: true });
    assert.equal(code, EXIT.VALIDATION);
    assert.equal(t.calls.length, 0);
  }
});

// ---------- P0-4: ledger consistency ----------

test('P0-4 ledger: tampered aggregate or per-attempt records are rejected before requests; valid resume still works', async () => {
  const { cap, args: splitArgs } = splitOptionsForE();
  const root = tempRoot('lca-review-ledger-');
  const out = path.join(root, 'run');
  const stateDir = path.join(root, '.run.ai-state');
  const t = makeTransport();
  // Stop after first batch completes: transport resolves first call, shouldStop becomes true afterwards.
  const io = makeIO();
  const code = await runAiCli(sendArgs(out, splitArgs, 'E'), {
    io, env: ENV, transport: t.transport, clock: CLOCK, simulated: true,
    shouldStop: () => t.calls.length >= 1,
  });
  assert.equal(code, EXIT.PARTIAL, io.out);
  assert.equal(t.calls.length, 1);
  const statePath = path.join(stateDir, 'state.json');
  const base = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  assert.equal(base.schemaVersion, 2);
  assert.equal(base.ledger.tokensActual, 60);
  assert.equal(base.batches.B01.attemptsLog.length, 1);
  assert.equal(base.batches.B01.attemptsLog[0].outcome, 'ok');
  assert.equal(base.batches.B01.attemptsLog[0].actualTokens, 60);
  assert.equal(base.batches.B02.attemptsLog.length, 0);

  const snapshot = path.join(root, 'snap');
  copyDir(stateDir, snapshot);
  const tampers = [
    ['tokensActual zeroed', s => { s.ledger.tokensActual = 0; }],
    ['tokensOutstanding inflated', s => { s.ledger.tokensOutstanding += 100; }],
    ['requestsUsed off by one', s => { s.ledger.requestsUsed += 1; }],
    ['costReserved altered', s => { s.ledger.costReserved += 0.5; }],
    ['attempt actual altered', s => { s.batches.B01.attemptsLog[0].actualTokens = 0; }],
    ['attempt outcome changed', s => { s.batches.B01.attemptsLog[0].outcome = 'failed'; }],
    ['retry count without 429', s => { s.batches.B01.retryUsed = 1; }],
    ['status pending despite ok', s => { s.batches.B01.status = 'pending'; }],
    ['schema downgraded', s => { s.schemaVersion = 1; }],
  ];
  for (const [name, mutate] of tampers) {
    const dir = path.join(root, 'tamper-' + Math.random().toString(16).slice(2));
    copyDir(snapshot, dir);
    const s = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
    mutate(s);
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(s));
    const tt = makeTransport();
    const cc = await runAiCli(['--resume', dir, '--send'], { io: makeIO(), env: ENV, transport: tt.transport, clock: CLOCK, simulated: true });
    assert.equal(cc, EXIT.VALIDATION, name);
    assert.equal(tt.calls.length, 0, name);
  }

  // Valid resume on the original state: B01 not resent; remaining batch and synthesis run.
  const t2 = makeTransport();
  const io2 = makeIO();
  const code2 = await runAiCli(['--resume', stateDir, '--send'], { io: io2, env: ENV, transport: t2.transport, clock: CLOCK, simulated: true });
  assert.equal(code2, EXIT.OK, io2.out);
  assert.ok(t2.calls.every(c => c.batchId !== 'B01'), 'succeeded batch must not be resent');
  assert.ok(t2.calls.some(c => c.batchId === 'B02'));
  const final = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const logs = [...Object.values(final.batches).flatMap(b => b.attemptsLog), ...final.synthesis.attemptsLog];
  assert.equal(final.ledger.requestsUsed, logs.length);
  assert.equal(final.ledger.tokensActual, logs.reduce((n, r) => n + (r.actualTokens ?? 0), 0));
  assert.equal(final.ledger.tokensOutstanding, 0);
});

// ---------- P1: refusal null, timeout, metrics, evidence-before-synthesis, per-batch quote, stop after 429 ----------

test('P1 refusal: undefined/null/empty accepted, real refusal and real tool calls rejected; two-round flow with refusal:null succeeds', async () => {
  const a = createChatAdapter({ transport: async () => chatResponse({ observations: [] }, { refusal: null }) });
  assert.equal((await a.complete({ endpoint: URL_ROOT + '/chat/completions', apiKey: FAKE_KEY, body: '{}' })).ok, true);
  for (const extra of [{ refusal: undefined }, { refusal: '' }, { tool_calls: null }, { tool_calls: [] }, { function_call: null }]) {
    const ad = createChatAdapter({ transport: async () => chatResponse({ observations: [] }, extra) });
    assert.equal((await ad.complete({ endpoint: URL_ROOT + '/chat/completions', apiKey: FAKE_KEY, body: '{}' })).ok, true, JSON.stringify(extra));
  }
  for (const extra of [{ refusal: 'declined' }, { tool_calls: [{ id: '1', type: 'function' }] }, { function_call: { name: 'x' } }]) {
    const ad = createChatAdapter({ transport: async () => chatResponse({ observations: [] }, extra) });
    const r = await ad.complete({ endpoint: URL_ROOT + '/chat/completions', apiKey: FAKE_KEY, body: '{}' });
    assert.deepEqual([r.ok, r.code], [false, 'response_invalid'], JSON.stringify(extra));
  }
  const root = tempRoot('lca-review-refusal-');
  const out = path.join(root, 'run');
  const t = makeTransport({ extra: { refusal: null, tool_calls: null } });
  const io = makeIO();
  const code = await runAiCli(sendArgs(out), { io, env: ENV, transport: t.transport, clock: CLOCK, simulated: true });
  assert.equal(code, EXIT.OK, io.out);
  assert.deepEqual(t.calls.map(c => c.batchId), ['B01', 'SYN']);
  assert.ok(fs.existsSync(path.join(out, 'index.html')));
});

test('P1 timeout: --timeout-ms applies to initial, retry, synthesis and resume; confirmation binds it', async () => {
  const root = tempRoot('lca-review-timeout-');
  const out = path.join(root, 'run');
  const t = makeTransport({ handler: (call, n) => (n === 1 ? { kind: 'response', status: 429 } : null) });
  const io = makeIO();
  const code = await runAiCli(sendArgs(out, ['--timeout-ms', '1234']), { io, env: ENV, transport: t.transport, clock: CLOCK, simulated: true });
  assert.equal(code, EXIT.OK, io.out);
  assert.deepEqual(t.calls.map(c => c.batchId), ['B01', 'B01', 'SYN']);
  assert.ok(t.calls.every(c => c.timeoutMs === 1234), JSON.stringify(t.calls.map(c => c.timeoutMs)));

  // Timeout is part of the plan hash / confirmation phrase.
  const ctx = FIX.ctx;
  const sel = selectMessages(ctx, parseFilters({ conversation: 'A' }));
  const base = { url: normalizeBaseUrl(URL_ROOT), model: 'fictional', limitField: 'max_completion_tokens', maxRequests: 4, maxInputBytes: 12000, maxOutputTokens: 2048, maxTotalTokens: 24000, pricing: { known: false }, maxCost: null };
  const p1 = buildPlan({ context: ctx, selection: sel, options: { ...base, timeoutMs: 1234 } });
  const p2 = buildPlan({ context: ctx, selection: sel, options: { ...base, timeoutMs: 4321 } });
  assert.equal(p1.timeoutMs, 1234);
  assert.notEqual(p1.confirmationPhrase, p2.confirmationPhrase);
});

test('P1 metrics: synthesis receives minimal previewed relative-period metrics; sparse long range fits without silent skip', async () => {
  const t = makeTransport();
  const out = path.join(FIX.root, 'metrics-A');
  const io = makeIO();
  const code = await runAiCli(sendArgs(out), { io, env: ENV, transport: t.transport, clock: CLOCK, simulated: true });
  assert.equal(code, EXIT.OK, io.out);
  const synth = t.calls.find(c => c.batchId === 'SYN');
  const m = synth.content.localMetrics;
  assert.ok(m && Object.keys(m).length > 0);
  assert.equal(m.includedMessages, 1);
  assert.equal(m.selectedConversations, 1);
  assert.equal(m.knownPeriods, 1);
  assert.deepEqual(m.periods, [{ period: 'D1', messages: 1, conversations: 1 }]);
  assert.deepEqual(m.ruleDomains, { code: 1 });
  assert.deepEqual(m.rulePurposes, { explain: 1 });
  const synthText = JSON.stringify(synth.content);
  assert.ok(!synthText.includes(FIX_DATE) && !/2026-\d\d-\d\d/.test(synthText), 'no absolute dates in synthesis payload');
  assert.ok(!synthText.includes('"A"') && !synthText.includes('nA') && !synthText.includes('msg-'), 'no real IDs in synthesis payload');
  assert.ok(io.out.includes('综合轮将附带的最少选区统计：纳入 1 条'));

  // Sparse long range: two messages years apart must not produce zero-filled daily metrics.
  const root = tempRoot('lca-review-sparse-');
  const source = path.join(root, 'in'), archive = path.join(root, 'reader');
  const sparse = makeConv('SP', [
    { key: 's1', role: 'user', time: Date.parse('2020-01-01T04:00:00Z') / 1000, text: '请解释 C++ 内存模型。' },
    { key: 's2', role: 'user', parent: 's1', time: Date.parse('2026-01-01T04:00:00Z') / 1000, text: '请比较两种垃圾回收策略。' },
  ], 's2');
  writeExport(source, { 'conversations.json': [sparse] });
  buildPlain(source, archive, ['--timezone', 'Asia/Shanghai']);
  const outS = path.join(root, 'run');
  const tS = makeTransport();
  const ioS = makeIO();
  const codeS = await runAiCli(['--source', source, '--archive', archive, '--send', '--output', outS, '--all', '--base-url', URL_ROOT, '--model', 'fictional'], { io: ioS, env: ENV, transport: tS.transport, clock: CLOCK, simulated: true });
  assert.equal(codeS, EXIT.OK, ioS.out);
  const synthS = tS.calls.find(c => c.batchId === 'SYN');
  assert.ok(synthS, 'synthesis must still run for sparse long-range selection');
  const ms = synthS.content.localMetrics;
  assert.equal(ms.includedMessages, 2);
  assert.equal(ms.periods.length, 2, 'only active relative periods, no zero-filled calendar');
  assert.ok(!/20(20|26)-\d\d-\d\d/.test(JSON.stringify(synthS.content)));
  const sSummary = JSON.parse(fs.readFileSync(path.join(outS, 'summary.json'), 'utf8'));
  assert.equal(sSummary.synthesis.status, 'done');
  assert.equal(sSummary.partial, false);
});

test('P1 evidence before synthesis: rejected observations never reach the synthesis request', async () => {
  const root = tempRoot('lca-review-evidence-');
  const out = path.join(root, 'run');
  const t = makeTransport({
    handler: call => {
      if (call.content.task !== 'classify_and_extract') return null;
      const base = defaultBatch(call);
      base.observations = [
        { kind: 'thinking', claim: '每天都要求解释原理', support: ['U01'], counter: [], limits: '仅本批', suggestion: '核实' },
        { kind: 'thinking', claim: '有效观察：先追问原理', support: ['U01'], counter: [], limits: '仅本批', suggestion: '先写假设' },
      ];
      return chatResponse(base);
    },
  });
  const io = makeIO();
  const code = await runAiCli(sendArgs(out), { io, env: ENV, transport: t.transport, clock: CLOCK, simulated: true });
  assert.equal(code, EXIT.OK, io.out);
  const synth = t.calls.find(c => c.batchId === 'SYN');
  assert.ok(synth, 'synthesis request sent');
  const synthJson = JSON.stringify(synth.content);
  assert.ok(!synthJson.includes('每天都要求解释原理'), 'rejected multi-day claim must not be sent to synthesis');
  assert.ok(synthJson.includes('有效观察：先追问原理'));
  const cands = synth.content.verifiedCandidates;
  assert.equal(cands.length, 1);
  assert.deepEqual(cands[0].observations.map(o => o.claim), ['有效观察：先追问原理']);
  const summary = JSON.parse(fs.readFileSync(path.join(out, 'summary.json'), 'utf8'));
  assert.equal(summary.rejectedObservations.reasons.multi_day_unsupported, 1);
  assert.ok(!JSON.stringify(summary.observations).includes('每天都要求解释原理'));
});

test('P1 per-batch quote: split message quotes stay inside their batch; cross-batch conflicts/missing pieces are not classified', async () => {
  const { cap, args: splitArgs } = splitOptionsForE();
  const root = tempRoot('lca-review-split-');
  // Normal split run: every batch observation's quote must come from that batch's own item text.
  const out = path.join(root, 'split');
  const t = makeTransport();
  const io = makeIO();
  const code = await runAiCli(sendArgs(out, ['--max-input-bytes', String(cap), '--max-requests', '6'], 'E'), { io, env: ENV, transport: t.transport, clock: CLOCK, simulated: true });
  assert.equal(code, EXIT.OK, io.out);
  const parts = t.calls.filter(c => c.content.task === 'classify_and_extract');
  assert.ok(parts.length >= 2, 'message must be split across at least two batches');
  const summary = JSON.parse(fs.readFileSync(path.join(out, 'summary.json'), 'utf8'));
  const batchObs = summary.observations.filter(o => o.batchId);
  assert.ok(batchObs.length >= 2);
  for (const o of batchObs) {
    for (const ev of o.supportEvidence) {
      const batch = parts.find(p => p.content.batchId === o.batchId);
      assert.ok(batch.content.items.some(it => it.ref === ev.ref && it.text.includes(ev.quote)), `quote of ${o.batchId} must be inside its batch item text`);
    }
  }
  const coverage = JSON.parse(fs.readFileSync(path.join(out, 'coverage.json'), 'utf8'));
  assert.equal(coverage.messages.length, 1);
  assert.equal(coverage.messages[0].status, 'classified', 'agreeing split labels count the message once');
  assert.equal(coverage.totals.selected, 1);

  // Conflicting labels across splits → pending split_conflict, never classified.
  const outC = path.join(root, 'conflict');
  const tC = makeTransport({
    handler: call => {
      if (call.content.task !== 'classify_and_extract') return null;
      const b = defaultBatch(call);
      if (call.content.batchId === 'B02') b.labels[0] = { ref: b.labels[0].ref, domain: 'math', purpose: 'practice', reason: '冲突标签' };
      return chatResponse(b);
    },
  });
  const ioC = makeIO({ synthesis: false });
  const codeC = await runAiCli(sendArgs(outC, ['--max-input-bytes', String(cap), '--max-requests', '6'], 'E'), { io: ioC, env: ENV, transport: tC.transport, clock: CLOCK, simulated: true });
  assert.equal(codeC, EXIT.PARTIAL, ioC.out);
  const covC = JSON.parse(fs.readFileSync(path.join(outC, 'coverage.json'), 'utf8'));
  assert.equal(covC.messages[0].status, 'pending');
  assert.ok(covC.messages[0].reasons.includes('split_conflict'));
  assert.equal(covC.totals.classified, 0);

  // One split batch fails after another succeeded → message failed, not classified; resume publishes partial.
  const outF = path.join(root, 'missing');
  const stateF = path.join(root, '.missing.ai-state');
  const tF = makeTransport({
    handler: (call, n) => {
      if (call.content.task === 'classify_and_extract' && call.content.batchId === 'B02') {
        return { kind: 'response', status: 200, bodyText: JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '{}' } }] }) };
      }
      return null;
    },
  });
  const codeF = await runAiCli(sendArgs(outF, ['--max-input-bytes', String(cap), '--max-requests', '6'], 'E'), { io: makeIO(), env: ENV, transport: tF.transport, clock: CLOCK, simulated: true });
  assert.equal(codeF, EXIT.PARTIAL);
  const tF2 = makeTransport();
  const ioF2 = makeIO({ synthesis: false });
  const codeF2 = await runAiCli(['--resume', stateF, '--send'], { io: ioF2, env: ENV, transport: tF2.transport, clock: CLOCK, simulated: true });
  assert.equal(codeF2, EXIT.PARTIAL, ioF2.out);
  const covF = JSON.parse(fs.readFileSync(path.join(outF, 'coverage.json'), 'utf8'));
  assert.equal(covF.messages[0].status, 'failed');
  assert.ok(covF.messages[0].reasons.includes('batch_failed'));
  assert.equal(covF.totals.classified, 0);
});

test('P1 stop after 429: interrupt stops retry and synthesis with no further requests', async () => {
  const root = tempRoot('lca-review-stop-');
  const out = path.join(root, 'run');
  const t = makeTransport({ handler: (call, n) => (n === 1 ? { kind: 'response', status: 429 } : null) });
  const io = makeIO();
  const code = await runAiCli(sendArgs(out), {
    io, env: ENV, transport: t.transport, clock: CLOCK, simulated: true,
    shouldStop: () => t.calls.length > 0,
  });
  assert.equal(code, EXIT.PARTIAL, io.out);
  assert.equal(t.calls.length, 1, 'no retry and no synthesis after stop');
  assert.ok(!fs.existsSync(out));
  const st = JSON.parse(fs.readFileSync(path.join(root, '.run.ai-state', 'state.json'), 'utf8'));
  assert.equal(st.batches.B01.status, 'pending');
  assert.equal(st.batches.B01.attemptsLog.length, 1);
  assert.equal(st.batches.B01.attemptsLog[0].outcome, 'rate_limited');
  assert.equal(st.batches.B01.retryUsed, 1);
  assert.equal(st.ledger.requestsUsed, 1);
  assert.ok(st.ledger.tokensOutstanding > 0, '429 pre-reservation stays held');
  assert.ok(!fs.existsSync(path.join(root, '.run.ai-state', 'lock')));
});

// ---------- P1 real child-process SIGINT ----------

function runChildAndSignal(code, trigger, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
      cwd: repoRoot, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '', signaled = false;
    const timer = setTimeout(() => { child.kill(); reject(new Error('child timeout\n' + stdout + '\n' + stderr)); }, 20000);
    const onData = d => {
      stdout += d.toString();
      if (!signaled && trigger(stdout)) { signaled = true; child.stdin.write('TRIGGER_SIGINT\n'); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', d => { stderr += d.toString(); if (!signaled && trigger(stdout + stderr)) { signaled = true; child.stdin.write('TRIGGER_SIGINT\n'); } });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('exit', (codeExit, signal) => { clearTimeout(timer); resolve({ code: codeExit, signal, stdout, stderr }); });
  });
}

test('P1 SIGINT child process: SIGINT handler stops dispatch, releases own lock and stays resumable', async () => {
  const root = tempRoot('lca-review-sigint-');
  const out = path.join(root, 'run');
  const stateDir = path.join(root, '.run.ai-state');
  const { cap, args: splitArgs } = splitOptionsForE();
  const urls = {
    cli: pathToFileURL(path.join(repoRoot, 'src/ai/cli.mjs')).href,
    signals: pathToFileURL(path.join(repoRoot, 'src/ai/signals.mjs')).href,
  };
  const args = JSON.stringify(sendArgs(out, ['--max-input-bytes', String(cap), '--max-requests', '6'], 'E'));
  const childCode = `
    import { runAiCli } from ${JSON.stringify(urls.cli)};
    import { installInterruptHandler } from ${JSON.stringify(urls.signals)};
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', d => { if (String(d).includes('TRIGGER_SIGINT')) process.emit('SIGINT'); });
    const out = [];
    const io = { isTTY: true, write(s) { out.push(String(s)); process.stdout.write(String(s)); }, writeErr(s) { out.push(String(s)); process.stderr.write(String(s)); },
      async readLine(p) { out.push(String(p)); process.stdout.write(String(p)); const m = /确认-[0-9A-F]{8}/.exec(p); return m ? m[0] : ''; }, close() {} };
    const interrupts = installInterruptHandler(io);
    const transport = async req => {
      const body = JSON.parse(req.body); const content = JSON.parse(body.messages[1].content);
      if (content.task === 'classify_and_extract') await new Promise(r => setTimeout(r, 180));
      let result;
      if (content.task === 'classify_and_extract') result = { batchId: content.batchId, labels: content.items.map(i => ({ ref: i.ref, domain: 'code', purpose: 'explain', reason: '测试' })), uncertain: [], observations: [] };
      else result = { observations: [] };
      return { kind: 'response', status: 200, bodyText: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(result) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }) };
    };
    const code = await runAiCli(${args}, { io, env: { LOCALCHAT_API_KEY: ${JSON.stringify(FAKE_KEY)}, LOCALCHAT_KEY_FOR: ${JSON.stringify(URL_ROOT)} }, transport, simulated: true, shouldStop: interrupts.shouldStop });
    interrupts.dispose();
    process.exit(code);
  `;
  const res = await runChildAndSignal(childCode, s => s.includes('[发送] 批次 B01'));
  assert.equal(res.code, EXIT.PARTIAL, res.stdout + res.stderr);
  assert.ok(!fs.existsSync(out), 'no output before resume');
  assert.ok(!fs.existsSync(path.join(stateDir, 'lock')), 'own lock released after SIGINT');
  const st = JSON.parse(fs.readFileSync(path.join(stateDir, 'state.json'), 'utf8'));
  assert.equal(st.status, 'incomplete');
  assert.equal(st.batches.B01.status, 'done');
  assert.equal(st.batches.B02.status, 'pending');
  assert.equal(st.ledger.requestsUsed, 1);

  // Resume completes the remaining batch and synthesis without resending B01.
  const t2 = makeTransport();
  const io2 = makeIO();
  const code2 = await runAiCli(['--resume', stateDir, '--send'], { io: io2, env: ENV, transport: t2.transport, clock: CLOCK, simulated: true });
  assert.equal(code2, EXIT.OK, io2.out);
  assert.ok(t2.calls.every(c => c.batchId !== 'B01'));
  assert.ok(t2.calls.some(c => c.batchId === 'B02') && t2.calls.some(c => c.batchId === 'SYN'));
  assert.ok(fs.existsSync(path.join(out, 'index.html')));
});

test('P1 SIGINT child process: SIGINT at confirmation prompt cancels with zero requests and no lock/state/output', async () => {
  const root = tempRoot('lca-review-sigint-cancel-');
  const out = path.join(root, 'run');
  const urls = { cli: pathToFileURL(path.join(repoRoot, 'src/ai/cli.mjs')).href, signals: pathToFileURL(path.join(repoRoot, 'src/ai/signals.mjs')).href };
  const args = JSON.stringify(sendArgs(out));
  const childCode = `
    import { runAiCli } from ${JSON.stringify(urls.cli)};
    import { installInterruptHandler } from ${JSON.stringify(urls.signals)};
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', d => { if (String(d).includes('TRIGGER_SIGINT')) process.emit('SIGINT'); });
    let resolveWait;
    const io = { isTTY: true, write(s) { process.stdout.write(String(s)); }, writeErr(s) { process.stderr.write(String(s)); },
      readLine(p) { process.stdout.write(String(p)); return new Promise(r => { resolveWait = r; }); },
      cancel() { if (resolveWait) resolveWait(null); }, close() {} };
    const interrupts = installInterruptHandler(io);
    let calls = 0;
    const transport = async () => { calls++; throw new Error('must not send'); };
    const code = await runAiCli(${args}, { io, env: { LOCALCHAT_API_KEY: ${JSON.stringify(FAKE_KEY)}, LOCALCHAT_KEY_FOR: ${JSON.stringify(URL_ROOT)} }, transport, simulated: true, shouldStop: interrupts.shouldStop });
    interrupts.dispose();
    process.stdout.write('CALLS=' + calls + '\\n');
    process.exit(code);
  `;
  const res = await runChildAndSignal(childCode, s => s.includes('发送前核对'));
  assert.equal(res.code, EXIT.CANCELLED, res.stdout + res.stderr);
  assert.ok(res.stdout.includes('CALLS=0'));
  assert.ok(!fs.existsSync(out) && !fs.existsSync(path.join(root, '.run.ai-state')));
});
