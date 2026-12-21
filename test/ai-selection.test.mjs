import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { tempRoot, writeExport, makeConv, buildPlain, repoRoot } from './_helpers.mjs';
import { runAiCli } from '../src/ai/cli.mjs';
import { loadAiContext, parseFilters, selectMessages } from '../src/ai/selection.mjs';
import { buildPlan } from '../src/ai/plan.mjs';
import { redactText, meaningfulText, containsPlaceholder } from '../src/ai/redact.mjs';

function makeIO(answers = []) {
  const out = [], err = [];
  let i = 0;
  return {
    isTTY: answers.length > 0,
    write(s) { out.push(String(s)); },
    writeErr(s) { err.push(String(s)); },
    async readLine() { return i < answers.length ? answers[i++] : null; },
    close() {},
    get out() { return out.join(''); },
    get err() { return err.join(''); },
  };
}

function guardedEnv(extra = {}) {
  return new Proxy({ ...extra }, {
    get(target, prop) {
      if (prop === 'LOCALCHAT_API_KEY' || prop === 'LOCALCHAT_KEY_FOR') throw new Error('preview must not read key variables');
      return target[prop];
    },
  });
}

const fakeTransport = { calls: 0, async send() { this.calls++; throw new Error('no network allowed'); } };

function buildArchiveFrom(chats, extraArgs = []) {
  const root = tempRoot('lca-ai-a-');
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': chats });
  const archive = join(root, 'reader');
  buildPlain(input, archive, ['--timezone', 'Asia/Shanghai', ...extraArgs]);
  return { root, input, archive };
}

function demoArgs(input, archive) {
  return ['--source', input, '--archive', archive];
}

const DEMO_INPUT = join(repoRoot, 'examples', 'demo-export');

test('case 1: list and preview select 2 messages (demo-algo m0, m2) without key or network', async () => {
  const root = tempRoot('lca-ai-demo-');
  const archive = join(root, 'reader');
  buildPlain(DEMO_INPUT, archive, ['--timezone', 'Asia/Shanghai']);

  const listIO = makeIO();
  const listCode = await runAiCli([...demoArgs(DEMO_INPUT, archive), '--list'], { io: listIO, env: guardedEnv(), transport: fakeTransport });
  assert.equal(listCode, 0, listIO.err);
  assert.match(listIO.out, /3 段对话，15 条独立主线用户消息/);
  assert.match(listIO.out, /C1\s+demo-algo/);
  assert.ok(!listIO.out.includes('互斥锁') && !listIO.out.includes('编译报错'), 'list must not print message bodies or titles');

  const previewIO = makeIO();
  const previewCode = await runAiCli([
    ...demoArgs(DEMO_INPUT, archive), '--preview', '--conversation', 'demo-algo', '--from', '2026-11-02', '--to', '2026-11-02',
    '--base-url', 'https://gateway.example/v1', '--model', 'demo-model',
  ], { io: previewIO, env: guardedEnv(), transport: fakeTransport });
  assert.equal(previewCode, 0, previewIO.err);
  assert.equal(fakeTransport.calls, 0);
  assert.match(previewIO.out, /选中 2 条；完全排除 0 条；纳入发送 2 条/);
  assert.match(previewIO.out, /选中编号：U01, U02/);
  assert.match(previewIO.out, /目标：https:\/\/gateway\.example\/v1\/chat\/completions/);
  assert.match(previewIO.out, /费用未知/);
  assert.ok(!previewIO.out.includes('互斥锁') && !previewIO.out.includes('编译报错'), 'non-interactive preview must only print safe summary');

  // Selection anchors match V1 attribution.
  const ctx = loadAiContext({ source: DEMO_INPUT, archive });
  const sel = selectMessages(ctx, parseFilters({ conversation: 'demo-algo', from: '2026-11-02', to: '2026-11-02' }));
  assert.deepEqual(sel.includedMessages.map(m => [m.user.conversationId, m.user.anchor, m.user.nodeId]), [
    ['demo-algo', 'm0', 'u1'], ['demo-algo', 'm2', 'u2'],
  ]);
  assert.deepEqual(sel.includedMessages.map(m => m.ref), ['U01', 'U02']);

  // Excluding one leaves exactly one.
  const selOne = selectMessages(ctx, parseFilters({ conversation: 'demo-algo', from: '2026-11-02', to: '2026-11-02', exclude: 'U01' }));
  assert.equal(selOne.counts.selected, 1);
  assert.equal(selOne.counts.included, 1);
  assert.equal(selOne.includedMessages[0].ref, 'U02');

  // Excluding the only fragment of U02 leaves no sendable text.
  const selFrag = selectMessages(ctx, parseFilters({ conversation: 'demo-algo', from: '2026-11-02', to: '2026-11-02', exclude: 'U01,U02.1' }));
  assert.equal(selFrag.counts.selected, 1);
  assert.equal(selFrag.counts.included, 0);
  assert.equal(selFrag.counts.excluded, 1);
  const fragIO = makeIO();
  await runAiCli([...demoArgs(DEMO_INPUT, archive), '--preview', '--conversation', 'demo-algo', '--from', '2026-11-02', '--to', '2026-11-02', '--exclude', 'U01,U02.1'], { io: fragIO, env: guardedEnv(), transport: fakeTransport });
  assert.match(fragIO.out, /没有可发送的脱敏片段/);

  // Default selection is empty; only explicit --all selects everything.
  const emptyIO = makeIO();
  await runAiCli([...demoArgs(DEMO_INPUT, archive), '--preview'], { io: emptyIO, env: guardedEnv(), transport: fakeTransport });
  assert.match(emptyIO.out, /选中 0 条；完全排除 0 条；纳入发送 0 条/);
  const allIO = makeIO();
  await runAiCli([...demoArgs(DEMO_INPUT, archive), '--preview', '--all'], { io: allIO, env: guardedEnv(), transport: fakeTransport });
  assert.match(allIO.out, /选中 15 条/);
});

test('case 2: unknown time, dedupe, fallback keys, mismatched/tampered archive and empty/sensitive selections stay local', async () => {
  const base = [
    { key: 'u1', messageId: 'm-u1', parent: null, time: null, text: '请解释 C++ 的 RAII 原理。' },
    { key: 'a1', parent: 'u1', role: 'assistant', time: 1767225660, text: 'RAII 是资源获取即初始化。' },
    { key: 'u2', parent: 'a1', time: 1767225600, text: '数学中的极限为什么能这样求？请解释原理。' },
  ];
  const convA = makeConv('shared', base, 'u2');
  const convB = makeConv('other', [
    { key: 'u1', messageId: 'm-u1', parent: null, time: null, text: '请解释 C++ 的 RAII 原理。' },
    { key: 'v2', parent: 'u1', time: 1767312000, text: '这段 C++ 编译报错，请帮我排查。' },
  ], 'v2');
  const convSensitive = makeConv('sens', [{ key: 's1', time: 1767398400, text: ['sk-', 'abcdefghijklmnopqrstuvwxyz012345'].join('') }], 's1');
  const { input, archive } = buildArchiveFrom([convA, convB, convSensitive]);

  const ctx = loadAiContext({ source: input, archive });
  // shared prefix node u1 counted once → 4 unique users, 1 unknown time (same as V1 dedupe rules).
  assert.equal(ctx.users.length, 4);
  assert.equal(ctx.users.filter(u => !u.date).length, 1);

  const all = selectMessages(ctx, parseFilters({ all: true }));
  assert.equal(all.counts.selected, 4);
  const unknown = all.includedMessages.find(m => m.ref === ctx.users.find(u => !u.date).ref);
  assert.ok(unknown, 'unknown-time message with real text should be included');
  assert.equal(unknown.user.date, null);
  const plan = buildPlan({
    context: ctx, selection: all,
    options: {
      url: { root: 'https://gateway.example/v1', endpoint: 'https://gateway.example/v1/chat/completions', host: 'gateway.example', path: '/v1' },
      model: 'demo-model', limitField: 'max_completion_tokens', maxRequests: 4, maxInputBytes: 12000, maxOutputTokens: 2048, maxTotalTokens: 24000,
      pricing: { known: false }, maxCost: null,
    },
  });
  const items = plan.batches.flatMap(b => b.items);
  assert.equal(items.find(i => i.ref === unknown.ref).period, 'unknown');
  assert.ok(items.every(i => !/^\d{4}-\d{2}-\d{2}$/.test(i.period)));

  // Date filter excludes messages without valid time.
  const dated = selectMessages(ctx, parseFilters({ from: '2026-01-01', to: '2026-12-31' }));
  assert.equal(dated.counts.selected, 3);
  assert.ok(dated.messages.every(m => m.user.date));

  // Sensitive-only message is fully excluded and counted.
  const sens = all.messages.find(m => m.user.conversationId === 'sens');
  assert.equal(sens.status, 'excluded');
  assert.ok(sens.reasons.includes('sensitive_only'));
  assert.ok(!plan.batches.some(b => b.refs.includes(sens.ref)));
  assert.ok(!plan.batches.map(b => b.body).join('\n').includes(['sk-', 'abcdefghijklmnopqrstuvwxyz012345'].join('')));

  // Fallback node keys without explicit node.id stay separate across conversations (same as V1).
  const noIdA = { id: 'na', conversation_id: 'na', title: 'na', mapping: { n: { parent: null, children: [], message: { id: 'm-na', author: { role: 'user' }, create_time: 1767225600, content: { content_type: 'text', parts: ['请解释 C++ 互斥锁的原理。'] }, metadata: {} } } }, current_node: 'n', create_time: 1767225600, update_time: 1767225600 };
  const noIdB = JSON.parse(JSON.stringify(noIdA)); noIdB.id = 'nb'; noIdB.conversation_id = 'nb';
  const built2 = buildArchiveFrom([noIdA, noIdB]);
  const ctx2 = loadAiContext({ source: built2.input, archive: built2.archive });
  assert.equal(ctx2.users.length, 2);
  assert.deepEqual(selectMessages(ctx2, parseFilters({ all: true })).counts.selected, 2);

  // Mismatched archive: archive was built from another source → validation error, zero requests.
  const mismatchIO = makeIO();
  const mismatchCode = await runAiCli(['--source', input, '--archive', built2.archive, '--preview', '--all'], { io: mismatchIO, env: guardedEnv(), transport: fakeTransport });
  assert.equal(mismatchCode, 3);

  const crossRoot = tempRoot('lca-ai-cross-');
  const crossInput = join(crossRoot, 'in');
  writeExport(crossInput, { 'conversations.json': [convA] });
  const mismatchIO2 = makeIO();
  const mismatchCode2 = await runAiCli(['--source', crossInput, '--archive', archive, '--preview', '--all'], { io: mismatchIO2, env: guardedEnv(), transport: fakeTransport });
  assert.equal(mismatchCode2, 3);
  assert.equal(fakeTransport.calls, 0);

  // Tampered archive page → validation error, zero requests.
  const tamperRoot = tempRoot('lca-ai-tamper-');
  const tamperArchive = join(tamperRoot, 'reader');
  buildPlain(DEMO_INPUT, tamperArchive, ['--timezone', 'Asia/Shanghai']);
  const pagePath = join(tamperArchive, 'pages', 'demo-algo.html');
  const fs = await import('node:fs');
  fs.writeFileSync(pagePath, fs.readFileSync(pagePath, 'utf8').replace('互斥锁', '被篡改'));
  const tamperIO = makeIO();
  const tamperCode = await runAiCli([...demoArgs(DEMO_INPUT, tamperArchive), '--preview', '--all'], { io: tamperIO, env: guardedEnv(), transport: fakeTransport });
  assert.equal(tamperCode, 3);
  assert.equal(fakeTransport.calls, 0);

  // Preview with only a key set still makes zero requests and does not read key variables.
  const keyOnlyIO = makeIO();
  const keyOnlyCode = await runAiCli([...demoArgs(input, archive), '--preview', '--all'], { io: keyOnlyIO, env: guardedEnv({ OTHER_KEY: 'sk-not-used' }), transport: fakeTransport });
  assert.equal(keyOnlyCode, 0);
  assert.equal(fakeTransport.calls, 0);

  // Invalid filters are rejected, never widened silently.
  for (const bad of [
    ['--conversation', 'C999'], ['--from', '2026-13-40'], ['--from', '2026-11-05', '--to', '2026-11-01'],
    ['--domain', 'nope'], ['--exclude', 'U99'], ['--exclude', 'U01.9'], ['--conversation', ''],
  ]) {
    const io = makeIO();
    const code = await runAiCli([...demoArgs(input, archive), '--preview', ...bad], { io, env: guardedEnv(), transport: fakeTransport });
    assert.notEqual(code, 0, bad.join(' '));
  }
});

function rootOf(file) {
  return file.slice(0, file.lastIndexOf(file.includes('\\') ? '\\' : '/'));
}

test('case 3: sentinels in excluded content, code, quotes, attachments and metadata never reach preview or request bodies', async () => {
  const sentinels = [
    'SENTINEL-QUOTE', 'SENTINEL-CODE', 'SENTINEL-INLINE', 'SENTINEL-URL', 'SENTINEL-EMAIL', 'SENTINELTOKEN123456',
    'SENTINEL-PATH', 'SENTINEL-ATTACH', 'SENTINEL-ASSISTANT', 'SENTINEL-BRANCH', 'SENTINEL-OTHERCONV', 'SENTINEL-TITLE', 'SENTINEL-MSGID', 'conv-secret-id-123',
  ];
  const selConv = makeConv('conv-secret-id-123', [
    {
      key: 'u1', parent: null, time: Date.parse('2026-11-02T12:30:00Z') / 1000,
      messageId: 'SENTINEL-MSGID',
      text: [
        '请解释 C++ 互斥锁的原理。',
        '> 引用：请验证这个结论 SENTINEL-QUOTE',
        '```cpp',
        '// SENTINEL-CODE 考我',
        '```',
        '代码片段 `SENTINEL-INLINE` 与链接 https://example.com/SENTINEL-URL 以及邮箱 SENTINEL-EMAIL@example.invalid 和令牌 ' + ['sk-', 'SENTINELTOKEN123456'].join('') + ' 以及路径 C:\\Users\\x\\SENTINEL-PATH\\a.txt 和编号 13800138000。',
      ].join('\n'),
      metadata: { attachments: [{ id: 'att-1', name: 'SENTINEL-ATTACH.pdf', mime_type: 'application/pdf' }] },
    },
    { key: 'a1', parent: 'u1', role: 'assistant', time: Date.parse('2026-11-02T12:31:00Z') / 1000, text: '助手回答 SENTINEL-ASSISTANT' },
    { key: 'b1', parent: 'u1', time: Date.parse('2026-11-02T12:32:00Z') / 1000, text: '分支消息 SENTINEL-BRANCH' },
  ], 'a1', { title: 'SENTINEL-TITLE 标题' });
  const otherConv = makeConv('other-conv', [{ key: 'x1', time: Date.parse('2026-11-02T13:00:00Z') / 1000, text: '另一个会话 SENTINEL-OTHERCONV' }], 'x1', { title: '其他' });
  const { input, archive } = buildArchiveFrom([selConv, otherConv]);

  const ctx = loadAiContext({ source: input, archive });
  const sel = selectMessages(ctx, parseFilters({ conversation: 'conv-secret-id-123', from: '2026-11-02', to: '2026-11-02' }));
  assert.equal(sel.counts.selected, 1);
  assert.equal(sel.counts.included, 1);
  const options = {
    url: { root: 'https://gateway.example/v1', endpoint: 'https://gateway.example/v1/chat/completions', host: 'gateway.example', path: '/v1' },
    model: 'demo-model', limitField: 'max_completion_tokens', maxRequests: 4, maxInputBytes: 12000, maxOutputTokens: 2048, maxTotalTokens: 24000,
    pricing: { known: false }, maxCost: null,
  };
  const plan = buildPlan({ context: ctx, selection: sel, options });
  const body = plan.batches.map(b => b.body).join('\n');
  const itemText = plan.batches.flatMap(b => b.items.map(i => i.text)).join('\n');
  for (const s of sentinels) {
    assert.ok(!body.includes(s), `request body leaked ${s}`);
    assert.ok(!itemText.includes(s), `item text leaked ${s}`);
  }
  assert.ok(itemText.includes('请解释 C++ 互斥锁的原理。'));
  assert.ok(itemText.includes('[代码已省略]') || itemText.includes('[链接已隐藏]'));
  assert.ok(itemText.includes('[邮箱已隐藏]') && itemText.includes('[凭据已隐藏]') && itemText.includes('[路径已隐藏]'));
  assert.ok(!/2026-11-02/.test(body), 'absolute date must not be sent');
  const item = plan.batches[0].items[0];
  assert.equal(item.ref, 'U01');
  assert.equal(item.conversation, 'C1');
  assert.equal(item.period, 'D1');

  // Non-interactive preview summary never contains bodies or sentinels.
  const previewIO = makeIO();
  await runAiCli([...demoArgs(input, archive), '--preview', '--conversation', 'conv-secret-id-123', '--from', '2026-11-02', '--to', '2026-11-02', '--base-url', 'https://gateway.example/v1', '--model', 'demo-model'], { io: previewIO, env: guardedEnv(), transport: fakeTransport });
  for (const s of sentinels) assert.ok(!previewIO.out.includes(s), `preview leaked ${s}`);

  // Interactive view only shows redacted outgoing text.
  const viewIO = makeIO(['v U01', 'v B01', 'q']);
  const viewCode = await runAiCli([...demoArgs(input, archive), '--preview', '--conversation', 'conv-secret-id-123', '--from', '2026-11-02', '--to', '2026-11-02', '--base-url', 'https://gateway.example/v1', '--model', 'demo-model'], { io: viewIO, env: guardedEnv(), transport: fakeTransport });
  assert.equal(viewCode, 0);
  for (const s of sentinels) assert.ok(!viewIO.out.includes(s), `interactive preview leaked ${s}`);
  assert.ok(viewIO.out.includes('请解释 C++ 互斥锁的原理。'));
  assert.ok(viewIO.out.includes('[凭据已隐藏]'));
});

test('redaction helpers: URLs, credentials, contacts, IDs, paths and inline code are removed', () => {
  const { text } = redactText('联系 me@example.com 或 13800138000；访问 https://x.example/a?b=1；令牌 ' + ['sk-', 'abcdefghijklmnopqrstuv'].join('') + '；路径 /home/user/secret.txt；编号 550e8400-e29b-41d4-a716-446655440000；代码 `rm -rf /`。');
  assert.ok(!/me@example\.com|13800138000|https?:\/\/|sk-abc|\/home\/user|550e8400|rm -rf/.test(text));
  assert.ok(containsPlaceholder(text));
  assert.equal(meaningfulText('[凭据已隐藏] [代码已省略]'), '');
});
