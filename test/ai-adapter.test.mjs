import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBaseUrl, validateLimitField, readKeyBinding, keyErrorText } from '../src/ai/url.mjs';
import { createChatAdapter } from '../src/ai/adapter.mjs';
import { validateBatchResult, validateSynthesisResult } from '../src/ai/validate.mjs';
import { buildPlan } from '../src/ai/plan.mjs';
import { AiError } from '../src/ai/errors.mjs';

const FAKE_KEY = ['sk-', 'test-FAKEKEY0123456789abcdef'].join('');
const REFS = ['U01', 'U02'];

test('case 4: base URL normalization keeps port/subpath, appends endpoint once, rejects unsafe forms', () => {
  assert.deepEqual(normalizeBaseUrl('https://gateway.example/team/v1/'), {
    root: 'https://gateway.example/team/v1', endpoint: 'https://gateway.example/team/v1/chat/completions', host: 'gateway.example', path: '/team/v1',
  });
  assert.equal(normalizeBaseUrl('https://gateway.example:8443/proxy/v2').endpoint, 'https://gateway.example:8443/proxy/v2/chat/completions');
  assert.equal(normalizeBaseUrl('https://gateway.example/').endpoint, 'https://gateway.example/chat/completions');
  assert.equal(normalizeBaseUrl('https://gateway.example').endpoint, 'https://gateway.example/chat/completions', 'must not auto-add /v1');
  assert.equal(normalizeBaseUrl('https://GATEWAY.example/v1///').root, 'https://gateway.example/v1');

  const bad = [
    'http://gateway.example/v1',
    'https://user:pass@gateway.example/v1',
    'https://gateway.example/v1?key=1',
    'https://gateway.example/v1#frag',
    'https://gateway.example/v1\\evil',
    'https://gateway.example/v1/chat/completions',
    'https://gateway.example/a//b',
    'https://gateway.example/a/../b',
    'https://gateway.example/%2e%2e/v1',
    'https://gateway.example/v1/chat/completions/extra',
    'https://gateway.example/' + ['sk-', 'abcdefghijklmnop'].join(''),
    'not a url',
    'ftp://gateway.example/v1',
  ];
  for (const raw of bad) {
    assert.throws(() => normalizeBaseUrl(raw), e => e instanceof AiError && e.exitCode === 2, raw);
  }
  try { normalizeBaseUrl('https://gateway.example/v1/chat/completions'); }
  catch (e) { assert.match(e.message, /只填写服务根路径/); assert.ok(!e.message.includes('chat/completions/extra')); }
  assert.equal(validateLimitField(undefined), 'max_completion_tokens');
  assert.equal(validateLimitField('max_tokens'), 'max_tokens');
  assert.throws(() => validateLimitField('max_output_tokens'), AiError);
});

test('case 4/6: key binding requires LOCALCHAT_KEY_FOR to match the exact normalized service root', () => {
  const root = 'https://gateway.example/team/v1';
  assert.equal(readKeyBinding({ LOCALCHAT_API_KEY: FAKE_KEY, LOCALCHAT_KEY_FOR: 'https://gateway.example/team/v1/' }, root).ok, true);
  assert.equal(readKeyBinding({ LOCALCHAT_API_KEY: FAKE_KEY, LOCALCHAT_KEY_FOR: 'https://gateway.example/team/v2' }, root).reason, 'binding_mismatch');
  assert.equal(readKeyBinding({ LOCALCHAT_API_KEY: FAKE_KEY, LOCALCHAT_KEY_FOR: 'https://gateway.example:8443/team/v1' }, root).reason, 'binding_mismatch');
  assert.equal(readKeyBinding({ LOCALCHAT_API_KEY: FAKE_KEY }, root).reason, 'missing_binding');
  assert.equal(readKeyBinding({ LOCALCHAT_KEY_FOR: root }, root).reason, 'missing_key');
  assert.equal(readKeyBinding({ LOCALCHAT_API_KEY: FAKE_KEY, LOCALCHAT_KEY_FOR: 'http://gateway.example/team/v1' }, root).reason, 'invalid_binding');
  // No fallback to common provider keys.
  assert.equal(readKeyBinding({ OPENAI_API_KEY: FAKE_KEY, LOCALCHAT_KEY_FOR: root }, root).reason, 'missing_key');
  for (const reason of ['missing_key', 'missing_binding', 'binding_mismatch', 'invalid_binding']) {
    assert.ok(!keyErrorText(reason).includes(FAKE_KEY));
    assert.match(keyErrorText(reason), /未发送任何请求/);
  }
});

test('case 4: plan sends exactly one limit field and the adapter builds the exact POST request', async () => {
  const ctxStub = { timezone: 'Asia/Shanghai', sourceFingerprint: 's'.repeat(64), archiveFingerprint: 'a'.repeat(64) };
  const selectionStub = {
    filters: { all: false, conversations: [], from: null, to: null, domains: [], purposes: [], excludes: [] },
    userExcluded: [],
    messages: [{
      ref: 'U01', status: 'included', reasons: [], excludedFragments: [],
      fragments: [{ index: 1, text: '请解释 C++ 互斥锁的原理。' }],
      user: { conversationId: 'demo-algo', date: '2026-11-02', anchor: 'm0', nodeId: 'u1', rawText: '请解释 C++ 互斥锁的原理。' },
    }],
    includedMessages: [],
  };
  selectionStub.includedMessages = [selectionStub.messages[0]];
  const url = normalizeBaseUrl('https://gateway.example/team/v1/');
  for (const limitField of ['max_completion_tokens', 'max_tokens']) {
    const plan = buildPlan({
      context: ctxStub, selection: selectionStub,
      options: { url, model: 'demo-model', limitField, maxRequests: 4, maxInputBytes: 12000, maxOutputTokens: 512, maxTotalTokens: 24000, pricing: { known: false }, maxCost: null },
    });
    assert.equal(plan.batches.length, 1);
    const body = plan.batches[0].body;
    const parsed = JSON.parse(body);
    assert.deepEqual(Object.keys(parsed).sort(), ['messages', 'model', 'stream', limitField].sort());
    assert.equal(parsed.stream, false);
    assert.equal(parsed.model, 'demo-model');
    assert.equal(parsed[limitField], 512);
    assert.ok(!('max_tokens' in parsed) || limitField === 'max_tokens');
    assert.ok(!('max_completion_tokens' in parsed) || limitField === 'max_completion_tokens');
    assert.equal(parsed.messages.length, 2);
    assert.equal(parsed.messages[0].role, 'system');
    assert.equal(parsed.messages[1].role, 'user');

    const calls = [];
    const adapter = createChatAdapter({ transport: async req => { calls.push(req); return { kind: 'response', status: 200, bodyText: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"ok":true}' } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }) }; } });
    const res = await adapter.complete({ endpoint: plan.endpoint, apiKey: FAKE_KEY, body, batchId: 'B01' });
    assert.equal(res.ok, true);
    assert.equal(res.content, '{"ok":true}');
    assert.equal(res.actualTokens, 120);
    assert.equal(calls.length, 1);
    const req = calls[0];
    assert.equal(req.url, 'https://gateway.example/team/v1/chat/completions');
    assert.equal(req.method, 'POST');
    assert.equal(req.body, body);
    assert.deepEqual(Object.keys(req.headers).sort(), ['accept', 'authorization', 'content-type']);
    assert.equal(req.headers.authorization, 'Bearer ' + FAKE_KEY);
    assert.equal(req.headers['content-type'], 'application/json');
    assert.ok(!req.body.includes(FAKE_KEY), 'key must never be in the request body');
  }
});

test('case 4/6: adapter classifies redirects, errors, truncation, tool calls and oversized responses without leaking key', async () => {
  const seen = [];
  const make = (reply, opts = {}) => createChatAdapter({ transport: async req => { seen.push(req); if (reply instanceof Error) throw reply; return reply; }, ...opts });
  const base = { endpoint: 'https://gateway.example/v1/chat/completions', apiKey: FAKE_KEY, body: '{"x":1}', batchId: 'B01' };

  let r = await make({ kind: 'response', status: 401, bodyText: '{"error":"bad key ' + FAKE_KEY + '"}' }).complete(base);
  assert.deepEqual([r.ok, r.code, r.retryable], [false, 'auth_failed', false]);
  r = await make({ kind: 'response', status: 429, bodyText: '' }).complete(base);
  assert.deepEqual([r.code, r.retryable], ['rate_limited', true]);
  r = await make({ kind: 'response', status: 503, bodyText: 'echo ' + FAKE_KEY }).complete(base);
  assert.deepEqual([r.code, r.billingUnknown], ['server_error', true]);
  r = await make({ kind: 'response', status: 400, bodyText: 'bad' }).complete(base);
  assert.deepEqual([r.code, r.billingUnknown], ['http_error', false]);
  r = await make({ kind: 'timeout' }).complete(base);
  assert.deepEqual([r.code, r.billingUnknown], ['timeout', true]);
  r = await make(new TypeError('network down')).complete(base);
  assert.deepEqual([r.code, r.billingUnknown], ['network', true]);
  r = await make({ kind: 'response', status: 200, tooLarge: true }).complete(base);
  assert.equal(r.code, 'response_too_large');

  const invalidBodies = [
    'not json',
    JSON.stringify({ choices: [] }),
    JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '{}' } }] }),
    JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{}', tool_calls: [{ id: '1' }] } }] }),
    JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{}', refusal: 'no' } }] }),
    JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: [{ type: 'text', text: '{}' }] } }] }),
    JSON.stringify({ choices: [{ finish_reason: 'stop', message: {} }] }),
  ];
  for (const bodyText of invalidBodies) {
    const out = await make({ kind: 'response', status: 200, bodyText }).complete(base);
    assert.equal(out.code, 'response_invalid', bodyText.slice(0, 60));
    assert.ok(!JSON.stringify(out).includes(FAKE_KEY));
  }
  // All error objects are serialized without the fake key.
  for (const out of [r]) assert.ok(!JSON.stringify(out).includes(FAKE_KEY));
  assert.ok(seen.every(req => !req.body.includes(FAKE_KEY) || req.headers.authorization === 'Bearer ' + FAKE_KEY));
});

test('case 4/6: default fetch transport keeps TLS, refuses redirects, times out and caps response bytes', async () => {
  const captured = [];
  const fetchImpl = async (url, init) => {
    captured.push({ url, init });
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"a":1}' } }] }), { status: 200 });
  };
  const adapter = createChatAdapter({ fetchImpl, timeoutMs: 500 });
  const res = await adapter.complete({ endpoint: 'https://gateway.example/v1/chat/completions', apiKey: FAKE_KEY, body: '{"x":1}', batchId: 'B01' });
  assert.equal(res.ok, true);
  assert.equal(captured[0].url, 'https://gateway.example/v1/chat/completions');
  assert.equal(captured[0].init.redirect, 'error');
  assert.equal(captured[0].init.method, 'POST');
  assert.ok(captured[0].init.signal instanceof AbortSignal);
  assert.equal(captured[0].init.headers.authorization, 'Bearer ' + FAKE_KEY);
  assert.equal(captured[0].init.body, '{"x":1}');

  // Oversized response rejected before JSON parsing.
  const big = createChatAdapter({ fetchImpl: async () => new Response('x'.repeat(5000), { status: 200 }), maxResponseBytes: 100 });
  assert.equal((await big.complete({ endpoint: 'https://gateway.example/v1/chat/completions', apiKey: FAKE_KEY, body: '{}', batchId: 'B01' })).code, 'response_too_large');

  // Timeout via abort.
  const slow = createChatAdapter({ timeoutMs: 30, fetchImpl: (url, init) => new Promise((resolve, reject) => { init.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); }); }) });
  const t = await slow.complete({ endpoint: 'https://gateway.example/v1/chat/completions', apiKey: FAKE_KEY, body: '{}', batchId: 'B01' });
  assert.deepEqual([t.code, t.billingUnknown], ['timeout', true]);
  // Network failure (including rejected redirects) is reported as network with unknown billing.
  const net = createChatAdapter({ fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  const n = await net.complete({ endpoint: 'https://gateway.example/v1/chat/completions', apiKey: FAKE_KEY, body: '{}', batchId: 'B01' });
  assert.deepEqual([n.code, n.billingUnknown], ['network', true]);
});

test('case 9 (validation): batch and synthesis results enforce schema, refs, enums, lengths and claim rules', () => {
  const good = {
    batchId: 'B01',
    labels: [
      { ref: 'U01', domain: 'code', purpose: 'explain', reason: '请求解释原理' },
      { ref: 'U02', domain: 'code', purpose: 'debug', reason: '报告编译错误' },
    ],
    uncertain: [],
    observations: [{ kind: 'thinking', claim: '这次排错前先问原理', support: ['U01'], counter: [], limits: '只见一次提问', suggestion: '下次先写下原因假设' }],
  };
  let r = validateBatchResult(JSON.stringify(good), { batchId: 'B01', refs: REFS });
  assert.equal(r.ok, true);
  assert.equal(r.result.labels.length, 2);
  assert.equal(r.result.observations[0].support[0], 'U01');

  const variants = [
    [{ ...good, batchId: 'B02' }, 'batch_mismatch'],
    [{ ...good, extra: 1 }, 'schema'],
    [{ ...good, labels: [{ ...good.labels[0], ref: 'U99' }] }, 'invalid_ref'],
    [{ ...good, labels: [good.labels[0], good.labels[0]], uncertain: [] }, 'duplicate_ref'],
    [{ ...good, uncertain: ['U02'] }, 'label_uncertain_overlap'],
    [{ ...good, uncertain: [], labels: [good.labels[0]] }, 'coverage_mismatch'],
    [{ ...good, labels: [{ ...good.labels[0], domain: 'unknown_domain' }] }, 'enum'],
    [{ ...good, labels: [{ ...good.labels[0], reason: '' }] }, 'length'],
    [{ ...good, observations: [{ ...good.observations[0], support: [] }] }, 'invalid_ref'],
    [{ ...good, observations: [{ ...good.observations[0], counter: ['U01'] }] }, 'support_counter_overlap'],
    [{ ...good, observations: [{ ...good.observations[0], kind: 'other' }] }, 'enum'],
    [{ ...good, observations: [{ ...good.observations[0], claim: 'x'.repeat(500) }] }, 'length'],
    [{ ...good, observations: [{ ...good.observations[0], claim: '此人有抑郁症，属于人格障碍' }] }, 'forbidden_claim'],
    [{ ...good, observations: Array.from({ length: 6 }, () => good.observations[0]) }, 'too_many_observations'],
  ];
  for (const [obj, reason] of variants) {
    const out = validateBatchResult(JSON.stringify(obj), { batchId: 'B01', refs: REFS });
    assert.equal(out.ok, false, JSON.stringify(obj).slice(0, 80));
    assert.equal(out.reason, reason);
  }
  assert.equal(validateBatchResult('```json\n' + JSON.stringify(good) + '\n```', { batchId: 'B01', refs: REFS }).reason, 'invalid_json');
  assert.equal(validateBatchResult(JSON.stringify(good), { batchId: 'B01', refs: ['U01'] }).ok, false);

  const syn = { observations: [{ kind: 'learning', claim: '会先索要练习再复习', support: ['U01', 'U02'], counter: [], limits: '仅本次选区', suggestion: '继续保持' }] };
  assert.equal(validateSynthesisResult(JSON.stringify(syn), { allowedRefs: REFS }).ok, true);
  assert.equal(validateSynthesisResult(JSON.stringify({ ...syn, extra: 1 }), { allowedRefs: REFS }).reason, 'schema');
  assert.equal(validateSynthesisResult(JSON.stringify({ observations: [{ ...syn.observations[0], support: ['U03'] }] }), { allowedRefs: REFS }).reason, 'invalid_ref');
  assert.equal(validateSynthesisResult(JSON.stringify({ observations: [{ ...syn.observations[0], support: [] }] }), { allowedRefs: REFS }).reason, 'invalid_ref');
  assert.equal(validateSynthesisResult(JSON.stringify({ observations: Array.from({ length: 7 }, () => syn.observations[0]) }), { allowedRefs: REFS }).reason, 'too_many_observations');
  assert.ok(!JSON.stringify(validateBatchResult('bad', { batchId: 'B01', refs: REFS })).includes(FAKE_KEY));
});
