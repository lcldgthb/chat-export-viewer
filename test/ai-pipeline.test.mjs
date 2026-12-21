import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempRoot, writeExport, makeConv, buildPlain, repoRoot, copyDir, runCli } from './_helpers.mjs';
import { runAiCli } from '../src/ai/cli.mjs';
import { loadAiContext, parseFilters, selectMessages } from '../src/ai/selection.mjs';
import { buildPlan } from '../src/ai/plan.mjs';
import { normalizeBaseUrl } from '../src/ai/url.mjs';
import { EXIT } from '../src/ai/errors.mjs';

const FAKE_KEY = ['sk-', 'test-FAKEKEY0123456789abcdef'].join('');
const DEMO_INPUT = path.join(repoRoot, 'examples', 'demo-export');
const DEMO_ARCHIVE = (() => {
  const root = tempRoot('lca-ai-pipe-demo-');
  const archive = path.join(root, 'reader');
  buildPlain(DEMO_INPUT, archive, ['--timezone', 'Asia/Shanghai']);
  return archive;
})();

function makeIO({ send = true, synthesis = true, resume = true, view = null, tty = true } = {}) {
  const out = [], err = [];
  let viewed = false;
  return {
    isTTY: tty,
    write(s) { out.push(String(s)); },
    writeErr(s) { err.push(String(s)); },
    async readLine(prompt) {
      out.push(String(prompt));
      const phrase = /确认-[0-9A-F]{8}/.exec(prompt);
      if (!phrase) return null;
      if (prompt.includes('发送前核对')) {
        if (view && !viewed) { viewed = true; return 'v ' + view; }
        return send ? phrase[0] : '';
      }
      if (prompt.includes('综合轮需单独确认')) return synthesis ? phrase[0] : '';
      if (prompt.includes('继续')) return resume ? phrase[0] : '';
      return null;
    },
    close() {},
    get out() { return out.join(''); },
    get err() { return err.join(''); },
  };
}

function chatResponse(contentObj, usage = { prompt_tokens: 50, completion_tokens: 20 }) {
  return { kind: 'response', status: 200, bodyText: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(contentObj) } }], usage }) };
}

function defaultBatchResult(content) {
  const items = content.items;
  return {
    batchId: content.batchId,
    labels: items.map((it, i) => ({ ref: it.ref, domain: 'code', purpose: i === 0 ? 'explain' : 'debug', reason: '测试替身标签' })),
    uncertain: [],
    observations: [{ kind: 'thinking', claim: '测试替身观察：先追问原理', support: [items[0].ref], counter: [], limits: '仅测试选区', suggestion: '下一步先写原因假设' }],
  };
}
function defaultSynthResult(content) {
  const refs = content.allowedRefs;
  return { observations: [{ kind: 'learning', claim: '综合测试观察：先问原理再排错', support: refs.slice(0, 2), counter: [], limits: '仅测试选区', suggestion: '综合建议：先写下假设' }] };
}

function makeTransport({ handler, valid = true } = {}) {
  const calls = [];
  const transport = async req => {
    const body = JSON.parse(req.body);
    const content = JSON.parse(body.messages[1].content);
    const call = { url: req.url, headers: req.headers, body, content, batchId: content.batchId || 'SYN' };
    calls.push(call);
    if (handler) { const r = await handler(call, calls.length); if (r) return r; }
    if (!valid) return { kind: 'response', status: 200, bodyText: JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '{}' } }] }) };
    return chatResponse(content.task === 'classify_and_extract' ? defaultBatchResult(content) : defaultSynthResult(content));
  };
  return { transport, calls };
}

const fakeClock = { now: () => Date.parse('2026-12-21T12:00:00Z'), sleep: async () => {} };

function baseSendArgs(output, extra = []) {
  return [
    '--source', DEMO_INPUT, '--archive', DEMO_ARCHIVE, '--send', '--output', output,
    '--conversation', 'demo-algo', '--from', '2026-11-02', '--to', '2026-11-02',
    '--base-url', 'https://gateway.example/v1', '--model', 'demo-model', ...extra,
  ];
}
const goodEnv = { LOCALCHAT_API_KEY: FAKE_KEY, LOCALCHAT_KEY_FOR: 'https://gateway.example/v1' };

function depsWith(transport, extra = {}) {
  return { transport, clock: fakeClock, simulated: true, ...extra };
}

function findTwoBatchOptions() {
  const ctx = loadAiContext({ source: DEMO_INPUT, archive: DEMO_ARCHIVE });
  const sel = selectMessages(ctx, parseFilters({ conversation: 'demo-algo', from: '2026-11-02', to: '2026-11-02' }));
  const url = normalizeBaseUrl('https://gateway.example/v1');
  for (let maxInputBytes = 4000; maxInputBytes >= 700; maxInputBytes -= 50) {
    try {
      const plan = buildPlan({
        context: ctx, selection: sel,
        options: { url, model: 'demo-model', limitField: 'max_completion_tokens', maxRequests: 10, maxInputBytes, maxOutputTokens: 512, maxTotalTokens: 60000, pricing: { known: false }, maxCost: null },
      });
      if (plan.batches.length === 2) return { maxInputBytes };
    } catch { /* try smaller */ }
  }
  throw new Error('could not force two batches');
}

test('case 12/5: end-to-end send runs batch then synthesis and writes offline report with verified links', async () => {
  const root = tempRoot('lca-ai-e2e-');
  const output = path.join(root, 'insights-ai', 'run-01');
  const io = makeIO({ view: 'B01' });
  const { transport, calls } = makeTransport();
  const code = await runAiCli(baseSendArgs(output, ['--max-output-tokens', '512']), { io, env: goodEnv, transport, ...depsWith(transport) });
  assert.equal(code, EXIT.OK, io.out + io.err);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].batchId, 'B01');
  assert.equal(calls[1].batchId, 'SYN');
  // Request contract: exact URL, header, field whitelist, only redacted refs/codenames.
  assert.equal(calls[0].url, 'https://gateway.example/v1/chat/completions');
  assert.equal(calls[0].headers.authorization, 'Bearer ' + FAKE_KEY);
  assert.deepEqual(Object.keys(calls[0].body).sort(), ['max_completion_tokens', 'messages', 'model', 'stream'].sort());
  assert.ok(!('tools' in calls[0].body) && !('response_format' in calls[0].body));
  assert.equal(calls[0].content.task, 'classify_and_extract');
  assert.deepEqual(calls[0].content.items.map(i => i.ref), ['U01', 'U02']);
  assert.ok(calls[0].content.items.every(i => i.conversation === 'C1' && i.period === 'D1'));
  assert.ok(!JSON.stringify(calls[0].body).includes('demo-algo') && !JSON.stringify(calls[0].body).includes('2026-11-02'));
  assert.equal(calls[1].content.task, 'synthesis');
  assert.deepEqual(calls[1].content.allowedRefs, ['U01', 'U02']);

  // Report files and contents.
  assert.deepEqual(fs.readdirSync(output).sort(), ['coverage.json', 'index.html', 'report.md', 'summary.json']);
  const summary = JSON.parse(fs.readFileSync(path.join(output, 'summary.json'), 'utf8'));
  const coverage = JSON.parse(fs.readFileSync(path.join(output, 'coverage.json'), 'utf8'));
  const html = fs.readFileSync(path.join(output, 'index.html'), 'utf8');
  const md = fs.readFileSync(path.join(output, 'report.md'), 'utf8');
  assert.equal(summary.simulated, true);
  assert.equal(summary.partial, false);
  assert.equal(summary.synthesis.status, 'done');
  assert.deepEqual(coverage.totals, { total: 15, selected: 2, excluded: 0, classified: 2, pending: 0, failed: 0, unprocessed: 0, equationHolds: true });
  assert.equal(summary.observations.length, 2);
  const expectedLink = path.relative(output, path.join(DEMO_ARCHIVE, 'pages', 'demo-algo.html')).split(path.sep).join('/') + '#m0';
  assert.ok(expectedLink.endsWith('reader/pages/demo-algo.html#m0'), expectedLink);
  assert.equal(summary.observations[0].supportEvidence[0].link, expectedLink);
  assert.ok(html.includes(expectedLink) && md.includes(expectedLink), 'report HTML and Markdown must contain relative evidence link');
  assert.ok(html.includes('模拟传输测试报告') && md.includes('模拟传输测试报告'));
  assert.ok(!/<script\b/i.test(html) && html.includes("connect-src 'none'"));
  assert.ok(html.includes('覆盖恒等式'));
  // Quotes are verbatim in raw source and <=80 chars.
  const raw = fs.readFileSync(path.join(DEMO_INPUT, 'conversations-001.json'), 'utf8');
  for (const o of summary.observations) for (const ev of o.supportEvidence) {
    assert.ok(Array.from(ev.quote).length <= 80 && raw.includes(ev.quote));
  }
  // State is private, has no key or chat text or full requests.
  const stateDir = path.join(path.dirname(output), '.run-01.ai-state');
  const stateText = fs.readFileSync(path.join(stateDir, 'state.json'), 'utf8');
  assert.ok(!stateText.includes(FAKE_KEY) && !stateText.includes('互斥锁') && !stateText.includes('"body"'));
  const state = JSON.parse(stateText);
  assert.equal(state.published, true);
  assert.equal(state.status, 'completed');
  assert.equal(state.ledger.requestsUsed, 2);
  assert.equal(state.ledger.tokensOutstanding, 0);
  assert.equal(state.ledger.tokensActual, 140);
  // No fake key anywhere in outputs/stdout/stderr.
  for (const text of [io.out, io.err, html, md, JSON.stringify(summary), JSON.stringify(coverage), stateText]) assert.ok(!text.includes(FAKE_KEY));
  // V1 archive still verifies and source/archive untouched by AI run.
  assert.equal(JSON.parse(runCli('verify-archive.mjs', ['--source', DEMO_INPUT, '--output', DEMO_ARCHIVE]).stdout).passed, true);

  // Non-interactive send: zero requests, no output, no state dir.
  const out2 = path.join(root, 'noninteractive');
  const io2 = makeIO({ tty: false });
  const t2 = makeTransport();
  const c2 = await runAiCli(baseSendArgs(out2, ['--max-output-tokens', '512']), { io: io2, env: goodEnv, transport: t2.transport, ...depsWith(t2.transport) });
  assert.equal(c2, EXIT.CANCELLED);
  assert.equal(t2.calls.length, 0);
  assert.ok(!fs.existsSync(out2) && !fs.existsSync(path.join(root, '.noninteractive.ai-state')));

  // Missing / mismatched key after confirmation: zero requests, no state.
  for (const env of [{}, { LOCALCHAT_API_KEY: FAKE_KEY, LOCALCHAT_KEY_FOR: 'https://gateway.example/v2' }, { OPENAI_API_KEY: FAKE_KEY, LOCALCHAT_KEY_FOR: 'https://gateway.example/v1' }]) {
    const out3 = path.join(root, 'badkey-' + Math.random().toString(16).slice(2));
    const io3 = makeIO();
    const t3 = makeTransport();
    const c3 = await runAiCli(baseSendArgs(out3, ['--max-output-tokens', '512']), { io: io3, env, transport: t3.transport, ...depsWith(t3.transport) });
    assert.equal(c3, EXIT.CANCELLED, io3.out + io3.err);
    assert.equal(t3.calls.length, 0);
    assert.ok(!fs.existsSync(out3));
  }

  // Wrong confirmation phrase cancels with zero requests.
  const out4 = path.join(root, 'wrongphrase');
  const t4 = makeTransport();
  const io4 = makeIO();
  io4.readLine = async prompt => { io4.write(prompt); return /确认-/.test(prompt) ? '确认-00000000' : null; };
  const c4 = await runAiCli(baseSendArgs(out4, ['--max-output-tokens', '512']), { io: io4, env: goodEnv, transport: t4.transport, ...depsWith(t4.transport) });
  assert.equal(c4, EXIT.CANCELLED);
  assert.equal(t4.calls.length, 0);
  assert.ok(!fs.existsSync(out4));

  // Changing budget/model/selection changes the confirmation phrase.
  const ctx = loadAiContext({ source: DEMO_INPUT, archive: DEMO_ARCHIVE });
  const sel = selectMessages(ctx, parseFilters({ conversation: 'demo-algo', from: '2026-11-02', to: '2026-11-02' }));
  const baseOpts = { url: normalizeBaseUrl('https://gateway.example/v1'), model: 'demo-model', limitField: 'max_completion_tokens', maxRequests: 4, maxInputBytes: 12000, maxOutputTokens: 512, maxTotalTokens: 24000, pricing: { known: false }, maxCost: null };
  const p0 = buildPlan({ context: ctx, selection: sel, options: baseOpts });
  assert.notEqual(buildPlan({ context: ctx, selection: sel, options: { ...baseOpts, maxOutputTokens: 1024 } }).confirmationPhrase, p0.confirmationPhrase);
  assert.notEqual(buildPlan({ context: ctx, selection: sel, options: { ...baseOpts, model: 'other-model' } }).confirmationPhrase, p0.confirmationPhrase);
  assert.notEqual(buildPlan({ context: ctx, selection: sel, options: { ...baseOpts, maxTotalTokens: 30000 } }).confirmationPhrase, p0.confirmationPhrase);
  const selEx = selectMessages(ctx, parseFilters({ conversation: 'demo-algo', from: '2026-11-02', to: '2026-11-02', exclude: 'U02' }));
  assert.notEqual(buildPlan({ context: ctx, selection: selEx, options: baseOpts }).confirmationPhrase, p0.confirmationPhrase);
  // Old phrase from a different plan is rejected without any request.
  const out5 = path.join(root, 'oldphrase');
  const t5 = makeTransport();
  const io5 = makeIO();
  io5.readLine = async prompt => { io5.write(prompt); const m = /确认-[0-9A-F]{8}/.exec(prompt); return m ? p0.confirmationPhrase : null; };
  const c5 = await runAiCli(baseSendArgs(out5, ['--max-output-tokens', '1024']), { io: io5, env: goodEnv, transport: t5.transport, ...depsWith(t5.transport) });
  assert.equal(c5, EXIT.CANCELLED);
  assert.equal(t5.calls.length, 0);

  // Cancel synthesis: only batch request, partial report marked.
  const out6 = path.join(root, 'cancel-synth');
  const t6 = makeTransport();
  const io6 = makeIO({ synthesis: false });
  const c6 = await runAiCli(baseSendArgs(out6, ['--max-output-tokens', '512']), { io: io6, env: goodEnv, transport: t6.transport, ...depsWith(t6.transport) });
  assert.equal(c6, EXIT.PARTIAL, io6.out + io6.err);
  assert.equal(t6.calls.length, 1);
  const s6 = JSON.parse(fs.readFileSync(path.join(out6, 'summary.json'), 'utf8'));
  assert.equal(s6.partial, true);
  assert.equal(s6.synthesis.status, 'skipped');
  assert.equal(s6.synthesis.failureReason, 'cancelled');
  assert.ok(fs.readFileSync(path.join(out6, 'index.html'), 'utf8').includes('局部报告'));
  assert.ok(!io6.out.includes('综合测试观察'));
});

test('case 7: request/token limits, cost caps, 429 retry once, 401/403 stop without retry', async () => {
  const root = tempRoot('lca-ai-limits-');
  const { maxInputBytes } = findTwoBatchOptions();

  // Two batches with max-requests 2: both batches sent, synthesis blocked (third request never sent).
  const out1 = path.join(root, 'two-batches');
  const t1 = makeTransport();
  const io1 = makeIO();
  const c1 = await runAiCli(baseSendArgs(out1, ['--max-input-bytes', String(maxInputBytes), '--max-requests', '2', '--max-output-tokens', '512', '--max-total-tokens', '60000']), { io: io1, env: goodEnv, transport: t1.transport, ...depsWith(t1.transport) });
  assert.equal(c1, EXIT.PARTIAL, io1.out + io1.err);
  assert.equal(t1.calls.length, 2, 'third (synthesis) request must never be sent\n' + io1.out + io1.err);
  assert.deepEqual(t1.calls.map(c => c.batchId), ['B01', 'B02']);
  const s1 = JSON.parse(fs.readFileSync(path.join(out1, 'summary.json'), 'utf8'));
  assert.equal(s1.partial, true);
  assert.equal(s1.synthesis.status, 'skipped');
  assert.equal(s1.synthesis.failureReason, 'budget_max_requests');
  assert.equal(s1.usage.requestsUsed, 2);

  // Round-1 batches alone exceed max-requests: refused before any request.
  const out2 = path.join(root, 'over-requests');
  const t2 = makeTransport();
  const io2 = makeIO();
  const c2 = await runAiCli(baseSendArgs(out2, ['--max-input-bytes', String(maxInputBytes), '--max-requests', '1', '--max-output-tokens', '512', '--max-total-tokens', '60000']), { io: io2, env: goodEnv, transport: t2.transport, ...depsWith(t2.transport) });
  assert.equal(c2, EXIT.USAGE);
  assert.equal(t2.calls.length, 0);
  assert.ok(!fs.existsSync(out2));

  // Token budget too small for round 1: refused.
  const out3 = path.join(root, 'over-tokens');
  const t3 = makeTransport();
  const io3 = makeIO();
  const c3 = await runAiCli(baseSendArgs(out3, ['--max-output-tokens', '512', '--max-total-tokens', '900']), { io: io3, env: goodEnv, transport: t3.transport, ...depsWith(t3.transport) });
  assert.equal(c3, EXIT.USAGE);
  assert.equal(t3.calls.length, 0);

  // max-cost without prices: forbidden to send; preview shows 费用未知 not 0.
  const out4 = path.join(root, 'cost-noprice');
  const t4 = makeTransport();
  const io4 = makeIO();
  const c4 = await runAiCli(baseSendArgs(out4, ['--max-cost', '1']), { io: io4, env: goodEnv, transport: t4.transport, ...depsWith(t4.transport) });
  assert.equal(c4, EXIT.USAGE);
  assert.equal(t4.calls.length, 0);
  assert.ok(io4.out.includes('费用未知') && io4.out.includes('无法发送'));
  const prevIO = makeIO({ tty: false });
  await runAiCli(['--source', DEMO_INPUT, '--archive', DEMO_ARCHIVE, '--preview', '--conversation', 'demo-algo', '--from', '2026-11-02', '--to', '2026-11-02', '--base-url', 'https://gateway.example/v1', '--model', 'demo-model', '--max-cost', '1'], { io: prevIO, env: {}, transport: t4.transport });
  assert.ok(prevIO.out.includes('费用未知') && !prevIO.out.includes('0.000000 USD'));

  // Complete pricing + tiny max-cost: estimate shown, send refused.
  const out5 = path.join(root, 'cost-cap');
  const t5 = makeTransport();
  const io5 = makeIO();
  const priceArgs = ['--price-input', '1000', '--price-output', '1000', '--currency', 'USD', '--max-cost', '0.000001'];
  const c5 = await runAiCli(baseSendArgs(out5, priceArgs), { io: io5, env: goodEnv, transport: t5.transport, ...depsWith(t5.transport) });
  assert.equal(c5, EXIT.USAGE);
  assert.equal(t5.calls.length, 0);
  assert.ok(io5.out.includes('USD') && !io5.out.includes('费用未知'));
  const prev5 = makeIO({ tty: false });
  await runAiCli(['--source', DEMO_INPUT, '--archive', DEMO_ARCHIVE, '--preview', '--conversation', 'demo-algo', '--from', '2026-11-02', '--to', '2026-11-02', '--base-url', 'https://gateway.example/v1', '--model', 'demo-model', ...priceArgs], { io: prev5, env: {}, transport: t5.transport });
  assert.ok(/费用估算上限：\d+\.\d{6} USD/.test(prev5.out) && prev5.out.includes('不是账单上限'));

  // 429 once → one retry succeeds; retry counts toward requests/tokens.
  const out6 = path.join(root, 'retry-ok');
  const t6 = makeTransport({ handler: (call, n) => (n === 1 ? { kind: 'response', status: 429, bodyText: '' } : null) });
  const io6 = makeIO();
  const c6 = await runAiCli(baseSendArgs(out6, ['--max-output-tokens', '512']), { io: io6, env: goodEnv, transport: t6.transport, ...depsWith(t6.transport) });
  assert.equal(c6, EXIT.OK, io6.out + io6.err);
  assert.deepEqual(t6.calls.map(c => c.batchId), ['B01', 'B01', 'SYN']);
  const st6 = JSON.parse(fs.readFileSync(path.join(path.dirname(out6), '.retry-ok.ai-state', 'state.json'), 'utf8'));
  assert.equal(st6.batches.B01.attempts, 2);
  assert.equal(st6.batches.B01.retryUsed, 1);
  assert.equal(st6.ledger.requestsUsed, 3);

  // 429 twice → at most one retry, then failed with no synthesis.
  const out7 = path.join(root, 'retry-fail');
  const t7 = makeTransport({ handler: () => ({ kind: 'response', status: 429, bodyText: '' }) });
  const io7 = makeIO();
  const c7 = await runAiCli(baseSendArgs(out7, ['--max-output-tokens', '512']), { io: io7, env: goodEnv, transport: t7.transport, ...depsWith(t7.transport) });
  assert.equal(c7, EXIT.PARTIAL);
  assert.equal(t7.calls.length, 2);
  const st7 = JSON.parse(fs.readFileSync(path.join(path.dirname(out7), '.retry-fail.ai-state', 'state.json'), 'utf8'));
  assert.equal(st7.batches.B01.status, 'failed');
  assert.equal(st7.batches.B01.failureReason, 'rate_limited');
  assert.equal(st7.batches.B01.retryUsed, 2);
  assert.ok(!fs.existsSync(out7));

  // Retry must respect max-requests: with quota 1 a 429 cannot be retried.
  const out8 = path.join(root, 'retry-quota');
  const t8 = makeTransport({ handler: () => ({ kind: 'response', status: 429, bodyText: '' }) });
  const io8 = makeIO();
  const c8 = await runAiCli(baseSendArgs(out8, ['--max-output-tokens', '512', '--max-requests', '1']), { io: io8, env: goodEnv, transport: t8.transport, ...depsWith(t8.transport) });
  assert.equal(c8, EXIT.PARTIAL);
  assert.equal(t8.calls.length, 1, 'retry must not exceed max-requests');
  const st8 = JSON.parse(fs.readFileSync(path.join(path.dirname(out8), '.retry-quota.ai-state', 'state.json'), 'utf8'));
  assert.equal(st8.batches.B01.status, 'failed');
  assert.equal(st8.batches.B01.failureReason, 'budget_max_requests');

  // 401 / 403: stop immediately, no retry, reservation released.
  for (const status of [401, 403]) {
    const out9 = path.join(root, 'auth-' + status);
    const t9 = makeTransport({ handler: () => ({ kind: 'response', status, bodyText: 'auth error' }) });
    const io9 = makeIO();
    const c9 = await runAiCli(baseSendArgs(out9, ['--max-output-tokens', '512']), { io: io9, env: goodEnv, transport: t9.transport, ...depsWith(t9.transport) });
    assert.equal(c9, EXIT.PARTIAL);
    assert.equal(t9.calls.length, 1);
    const st9 = JSON.parse(fs.readFileSync(path.join(path.dirname(out9), `.auth-${status}.ai-state`, 'state.json'), 'utf8'));
    assert.equal(st9.batches.B01.status, 'auth_failed');
    assert.equal(st9.batches.B01.attempts, 1);
    assert.equal(st9.ledger.requestsUsed, 1);
    assert.equal(st9.ledger.tokensOutstanding, 0);
    assert.ok(!fs.existsSync(out9));
  }
});

test('case 8: resume after timeout never resends done/held batches, keeps budget, detects lock/tamper', async () => {
  const root = tempRoot('lca-ai-resume-');
  const { maxInputBytes } = findTwoBatchOptions();
  const out = path.join(root, 'run');
  const stateDir = path.join(root, '.run.ai-state');
  const t = makeTransport({ handler: (call, n) => (n === 2 ? { kind: 'timeout' } : null) });
  const io = makeIO();
  const c1 = await runAiCli(baseSendArgs(out, ['--max-input-bytes', String(maxInputBytes), '--max-requests', '4', '--max-output-tokens', '512', '--max-total-tokens', '60000']), { io: io, env: goodEnv, transport: t.transport, ...depsWith(t.transport) });
  assert.equal(c1, EXIT.PARTIAL, io.out + io.err);
  assert.equal(t.calls.length, 2);
  assert.deepEqual(t.calls.map(c => c.batchId), ['B01', 'B02']);
  assert.ok(!fs.existsSync(out), 'no partial output before resume');
  const snap = path.join(root, 'state-snapshot');
  copyDir(stateDir, snap);
  const st1 = JSON.parse(fs.readFileSync(path.join(stateDir, 'state.json'), 'utf8'));
  assert.equal(st1.batches.B01.status, 'done');
  assert.equal(st1.batches.B02.status, 'needs_reconciliation');
  assert.equal(st1.batches.B02.failureReason, 'timeout');
  assert.equal(st1.ledger.requestsUsed, 2);
  assert.ok(st1.ledger.tokensOutstanding > 0, 'unknown billing keeps pre-reservation');
  const reservedAfterTimeout = st1.ledger.tokensOutstanding;

  // Concurrent lock: another process holds lock → resume refuses with zero requests.
  fs.writeFileSync(path.join(stateDir, 'lock'), JSON.stringify({ pid: 999999 }));
  const tLock = makeTransport();
  const ioLock = makeIO();
  const cLock = await runAiCli(['--resume', stateDir, '--send'], { io: ioLock, env: goodEnv, transport: tLock.transport, ...depsWith(tLock.transport) });
  assert.equal(cLock, EXIT.VALIDATION);
  assert.equal(tLock.calls.length, 0);
  fs.rmSync(path.join(stateDir, 'lock'));

  // Non-interactive or cancelled resume: zero requests.
  for (const cancel of [makeIO({ tty: false }), makeIO({ resume: false })]) {
    const tc = makeTransport();
    const cc = await runAiCli(['--resume', stateDir, '--send'], { io: cancel, env: goodEnv, transport: tc.transport, ...depsWith(tc.transport) });
    assert.equal(cc, EXIT.CANCELLED);
    assert.equal(tc.calls.length, 0);
  }

  // Tampered state copies are rejected before any request.
  const tamperCases = [
    s => { s.batches.B01.result.labels[0].ref = 'U99'; },
    s => { s.ledger.requestsUsed = -1; },
    s => { s.planHash = '0'.repeat(64); },
    s => { s.outputDir = DEMO_ARCHIVE; },
  ];
  for (let i = 0; i < tamperCases.length; i++) {
    const dir = path.join(root, 'tamper-' + i);
    copyDir(snap, dir);
    const s = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
    tamperCases[i](s);
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(s));
    const tt = makeTransport();
    const io2 = makeIO();
    const ct = await runAiCli(['--resume', dir, '--send'], { io: io2, env: goodEnv, transport: tt.transport, ...depsWith(tt.transport) });
    assert.equal(ct, EXIT.VALIDATION, `tamper case ${i}: ${io2.out}${io2.err}`);
    assert.equal(tt.calls.length, 0);
  }

  // Resume: B01 not resent, B02 held (needs reconciliation) not resent; only synthesis is sent.
  const tResume = makeTransport();
  const ioResume = makeIO();
  const c2 = await runAiCli(['--resume', stateDir, '--send'], { io: ioResume, env: goodEnv, transport: tResume.transport, ...depsWith(tResume.transport) });
  assert.equal(c2, EXIT.PARTIAL, ioResume.out + ioResume.err);
  assert.equal(tResume.calls.length, 1, 'only synthesis request on resume');
  assert.equal(tResume.calls[0].batchId, 'SYN');
  assert.deepEqual(tResume.calls[0].content.allowedRefs, ['U01']);
  assert.ok(fs.existsSync(out));
  const s2 = JSON.parse(fs.readFileSync(path.join(out, 'summary.json'), 'utf8'));
  const cov = JSON.parse(fs.readFileSync(path.join(out, 'coverage.json'), 'utf8'));
  assert.equal(s2.partial, true);
  assert.equal(s2.synthesis.status, 'done');
  assert.equal(cov.totals.classified, 1);
  assert.equal(cov.totals.failed, 1);
  assert.equal(cov.totals.equationHolds, true);
  const failedEntry = cov.messages.find(m => m.status === 'failed');
  assert.ok(failedEntry.reasons.includes('batch_needs_reconciliation'));
  const st2 = JSON.parse(fs.readFileSync(path.join(stateDir, 'state.json'), 'utf8'));
  assert.equal(st2.batches.B01.attempts, 1);
  assert.equal(st2.batches.B02.attempts, 1);
  assert.equal(st2.ledger.requestsUsed, 3);
  assert.ok(st2.ledger.tokensOutstanding >= reservedAfterTimeout, 'held reservation is not reset');
  assert.ok(fs.readFileSync(path.join(out, 'index.html'), 'utf8').includes('局部报告'));

  // Completed state cannot be resumed again.
  const tAgain = makeTransport();
  const c3 = await runAiCli(['--resume', stateDir, '--send'], { io: makeIO(), env: goodEnv, transport: tAgain.transport, ...depsWith(tAgain.transport) });
  assert.equal(c3, EXIT.VALIDATION);
  assert.equal(tAgain.calls.length, 0);

  // Interrupt signal stops dispatch; resume sends only remaining pending batch.
  const outI = path.join(root, 'interrupt');
  const tI = makeTransport();
  let checks = 0;
  const ioI = makeIO();
  const cI = await runAiCli(baseSendArgs(outI, ['--max-input-bytes', String(maxInputBytes), '--max-output-tokens', '512', '--max-total-tokens', '60000']), { io: ioI, env: goodEnv, transport: tI.transport, ...depsWith(tI.transport, { shouldStop: () => (++checks > 1) }) });
  assert.equal(cI, EXIT.PARTIAL);
  assert.deepEqual(tI.calls.map(c => c.batchId), ['B01']);
  const tI2 = makeTransport();
  const cI2 = await runAiCli(['--resume', path.join(root, '.interrupt.ai-state'), '--send'], { io: makeIO(), env: goodEnv, transport: tI2.transport, ...depsWith(tI2.transport) });
  assert.equal(cI2, EXIT.OK, ioI.err);
  assert.deepEqual(tI2.calls.map(c => c.batchId), ['B02', 'SYN']);
});

test('case 9: invalid model results rejected; evidence, multi-day and injection safeguards hold', async () => {
  const root = tempRoot('lca-ai-valid-');

  // Unauthorized ref in labels → batch failed, no report.
  {
    const out = path.join(root, 'badref');
    const t = makeTransport({ handler: call => {
      const res = defaultBatchResult(call.content);
      res.labels[0].ref = 'U99';
      return chatResponse(res);
    } });
    const io = makeIO();
    const code = await runAiCli(baseSendArgs(out), { io, env: goodEnv, transport: t.transport, ...depsWith(t.transport) });
    assert.equal(code, EXIT.PARTIAL);
    assert.equal(t.calls.length, 1);
    assert.ok(!fs.existsSync(out));
    const st = JSON.parse(fs.readFileSync(path.join(root, '.badref.ai-state', 'state.json'), 'utf8'));
    assert.equal(st.batches.B01.status, 'failed');
    assert.equal(st.batches.B01.failureReason, 'invalid_result_invalid_ref');
  }

  // Forbidden diagnosis claim → rejected by validator.
  {
    const out = path.join(root, 'diagnosis');
    const t = makeTransport({ handler: call => {
      const res = defaultBatchResult(call.content);
      res.observations[0].claim = '此人有抑郁症，属于人格障碍';
      return chatResponse(res);
    } });
    const code = await runAiCli(baseSendArgs(out), { io: makeIO(), env: goodEnv, transport: t.transport, ...depsWith(t.transport) });
    assert.equal(code, EXIT.PARTIAL);
    const st = JSON.parse(fs.readFileSync(path.join(root, '.diagnosis.ai-state', 'state.json'), 'utf8'));
    assert.equal(st.batches.B01.failureReason, 'invalid_result_forbidden_claim');
  }

  // Truncated (finish_reason=length) response → response_invalid, no report.
  {
    const out = path.join(root, 'truncated');
    const t = makeTransport({ handler: () => ({ kind: 'response', status: 200, bodyText: JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '{"batchId":"B01"}' } }] }) }) });
    const code = await runAiCli(baseSendArgs(out), { io: makeIO(), env: goodEnv, transport: t.transport, ...depsWith(t.transport) });
    assert.equal(code, EXIT.PARTIAL);
    const st = JSON.parse(fs.readFileSync(path.join(root, '.truncated.ai-state', 'state.json'), 'utf8'));
    assert.equal(st.batches.B01.failureReason, 'response_invalid');
  }

  // Multi-day claim with single support → observation dropped; injection/script/remote image escaped.
  {
    const out = path.join(root, 'escape');
    const t = makeTransport({ handler: call => {
      const res = defaultBatchResult(call.content);
      res.observations = [
        { kind: 'thinking', claim: '你每天都会先追问原理', support: ['U01'], counter: [], limits: '测试', suggestion: '' },
        { kind: 'thinking', claim: '注入测试 <script>alert(1)</script> [链接](https://evil.example/x) ![图](https://evil.example/x.png)', support: ['U01'], counter: ['U02'], limits: '仅测试', suggestion: '看 [这里](https://evil.example/y)' },
      ];
      return chatResponse(res);
    } });
    const io = makeIO({ synthesis: false });
    const code = await runAiCli(baseSendArgs(out, ['--max-output-tokens', '512']), { io, env: goodEnv, transport: t.transport, ...depsWith(t.transport) });
    assert.equal(code, EXIT.PARTIAL);
    assert.equal(t.calls.length, 1);
    // No tools/files/browsing fields are ever sent; system and data messages are separate.
    assert.ok(t.calls.every(c => !('tools' in c.body) && !('functions' in c.body) && !('response_format' in c.body)));
    assert.equal(t.calls[0].body.messages[0].role, 'system');
    assert.equal(t.calls[0].body.messages[1].role, 'user');
    assert.doesNotThrow(() => JSON.parse(t.calls[0].body.messages[1].content));
    const summary = JSON.parse(fs.readFileSync(path.join(out, 'summary.json'), 'utf8'));
    const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    const md = fs.readFileSync(path.join(out, 'report.md'), 'utf8');
    assert.equal(summary.observations.length, 1, 'multi-day unsupported observation must be dropped');
    assert.ok(!summary.observations.some(o => o.claim.includes('每天')));
    assert.equal(summary.rejectedObservations.reasons.multi_day_unsupported, 1);
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(!/<a\s[^>]*href="https?:\/\//i.test(html));
    assert.ok(!/<img\b[^>]*src="https?:\/\//i.test(html));
    assert.ok(!md.includes('](https://evil') && !md.includes('![图]('), 'model markdown links/images must be escaped');
    assert.ok(summary.observations[0].counterEvidence.length === 1);
  }

  // Fake key echoed in model response must be redacted everywhere (stdout, state, report).
  {
    const out = path.join(root, 'keyecho');
    const t = makeTransport({ handler: call => {
      if (call.content.task === 'synthesis') return null;
      const res = defaultBatchResult(call.content);
      res.labels[0].reason = '回显 ' + FAKE_KEY + ' Bearer ' + FAKE_KEY;
      res.observations[0].claim = '模型回显 ' + FAKE_KEY;
      return chatResponse(res);
    } });
    const io = makeIO({ synthesis: false });
    const code = await runAiCli(baseSendArgs(out, ['--max-output-tokens', '512']), { io, env: goodEnv, transport: t.transport, ...depsWith(t.transport) });
    assert.equal(code, EXIT.PARTIAL);
    const files = ['index.html', 'report.md', 'summary.json', 'coverage.json'];
    const stateText = fs.readFileSync(path.join(root, '.keyecho.ai-state', 'state.json'), 'utf8');
    assert.ok(!stateText.includes(FAKE_KEY));
    assert.ok(!io.out.includes(FAKE_KEY) && !io.err.includes(FAKE_KEY));
    for (const f of files) assert.ok(!fs.readFileSync(path.join(out, f), 'utf8').includes(FAKE_KEY), f);
    const s = JSON.parse(fs.readFileSync(path.join(out, 'summary.json'), 'utf8'));
    assert.ok(s.observations[0].claim.includes('[已隐藏]'));
  }
});

test('case 10: both V1 archive types, Chinese/space paths, existing outputs and publish collisions stay safe', async () => {
  const root = tempRoot('lca-ai-paths-');
  // Full V1 archive (with local insights) is accepted too.
  const fullArchive = path.join(root, 'full');
  buildPlain(DEMO_INPUT, fullArchive, ['--timezone', 'Asia/Shanghai', '--analysis']);
  const listIO = makeIO({ tty: false });
  assert.equal(await runAiCli(['--source', DEMO_INPUT, '--archive', fullArchive, '--list'], { io: listIO, env: {} }), 0);

  // Chinese/space directories: archive dir name contains space and Chinese → link must be encoded and valid.
  const zhRoot = path.join(root, '中文 目录');
  const zhArchive = path.join(zhRoot, 'reader 档案');
  buildPlain(DEMO_INPUT, zhArchive, ['--timezone', 'Asia/Shanghai']);
  const zhOut = path.join(zhRoot, '输出 结果', 'run-01');
  const tZh = makeTransport();
  const code = await runAiCli([
    '--source', DEMO_INPUT, '--archive', zhArchive, '--send', '--output', zhOut,
    '--conversation', 'demo-algo', '--from', '2026-11-02', '--to', '2026-11-02',
    '--base-url', 'https://gateway.example/v1', '--model', 'demo-model', '--max-output-tokens', '512',
  ], { io: makeIO(), env: goodEnv, transport: tZh.transport, ...depsWith(tZh.transport) });
  assert.equal(code, EXIT.OK);
  const zhSummary = JSON.parse(fs.readFileSync(path.join(zhOut, 'summary.json'), 'utf8'));
  const link = zhSummary.observations[0].supportEvidence[0].link;
  assert.ok(link.startsWith('../../reader%20%E6%A1%A3%E6%A1%88/pages/demo-algo.html#m0'), link);
  const zhHtml = fs.readFileSync(path.join(zhOut, 'index.html'), 'utf8');
  assert.ok(zhHtml.includes(link));

  // Existing output directory is refused and untouched; overlapping paths refused.
  const existing = path.join(root, 'existing');
  fs.mkdirSync(existing);
  fs.writeFileSync(path.join(existing, 'sentinel.txt'), 'keep');
  const tEx = makeTransport();
  const cEx = await runAiCli(baseSendArgs(existing), { io: makeIO(), env: goodEnv, transport: tEx.transport, ...depsWith(tEx.transport) });
  assert.equal(cEx, EXIT.USAGE);
  assert.equal(tEx.calls.length, 0);
  assert.deepEqual(fs.readdirSync(existing), ['sentinel.txt']);
  const overlap = path.join(DEMO_ARCHIVE, 'inside-ai');
  const cOv = await runAiCli(baseSendArgs(overlap), { io: makeIO(), env: goodEnv, transport: makeTransport().transport, ...depsWith(makeTransport().transport) });
  assert.equal(cOv, EXIT.USAGE);
  assert.ok(!fs.existsSync(overlap));

  // Output appears concurrently during generation: publish refuses, no pseudo-success, sentinel intact.
  const raceOut = path.join(root, 'race');
  const tRace = makeTransport({ handler: () => {
    if (!fs.existsSync(raceOut)) { fs.mkdirSync(raceOut, { recursive: true }); fs.writeFileSync(path.join(raceOut, 'sentinel.txt'), 'race'); }
    return null;
  } });
  const cRace = await runAiCli(baseSendArgs(raceOut, ['--max-output-tokens', '512']), { io: makeIO(), env: goodEnv, transport: tRace.transport, ...depsWith(tRace.transport) });
  assert.notEqual(cRace, EXIT.OK);
  assert.ok(fs.existsSync(path.join(raceOut, 'sentinel.txt')));
  assert.ok(!fs.existsSync(path.join(raceOut, 'index.html')));
  const parentEntries = fs.readdirSync(root);
  assert.ok(!parentEntries.some(n => n.includes('.staging-')), 'staging directory must be cleaned up');
  const stRace = JSON.parse(fs.readFileSync(path.join(root, '.race.ai-state', 'state.json'), 'utf8'));
  assert.equal(stRace.published, false);
  assert.equal(stRace.status, 'failed');
});

test('case 2/5 CLI: real non-interactive send never sends, help lists key env names, V1 --ai still rejected', () => {
  const root = tempRoot('lca-ai-cli-');
  const out = path.join(root, 'out');
  const r = spawnSync(process.execPath, [
    'analyze-ai.mjs', '--source', DEMO_INPUT, '--archive', DEMO_ARCHIVE, '--send', '--output', out,
    '--conversation', 'demo-algo', '--from', '2026-11-02', '--to', '2026-11-02',
    '--base-url', 'https://gateway.example/v1', '--model', 'demo-model',
  ], {
    cwd: repoRoot, encoding: 'utf8', timeout: 60000,
    input: '确认-00000000\n',
    env: { ...process.env, LOCALCHAT_API_KEY: FAKE_KEY, LOCALCHAT_KEY_FOR: 'https://gateway.example/v1' },
  });
  assert.equal(r.status, EXIT.CANCELLED, r.stdout + r.stderr);
  assert.ok(!fs.existsSync(out));
  assert.ok(!fs.existsSync(path.join(root, '.out.ai-state')));
  assert.ok(!(r.stdout + r.stderr).includes(FAKE_KEY));

  const help = runCli('analyze-ai.mjs', ['--help']);
  assert.equal(help.status, 0);
  assert.ok(help.stdout.includes('LOCALCHAT_API_KEY') && help.stdout.includes('LOCALCHAT_KEY_FOR'));
  assert.ok(help.stdout.includes('--resume') && help.stdout.includes('PowerShell') && help.stdout.includes('Bash'));
  assert.ok(!help.stdout.includes(FAKE_KEY));

  const build = runCli('build-archive.mjs', ['--source', DEMO_INPUT, '--output', path.join(root, 'x'), '--ai']);
  assert.notEqual(build.status, 0);
  assert.ok(!fs.existsSync(path.join(root, 'x')));
});
