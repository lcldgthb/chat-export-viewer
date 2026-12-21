import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

function fixture() {
  const rows = {
    u1: [null, '01T15:58', 'C++ 互斥锁为什么有效？请解释原理。'],
    a1: ['u1', '01T15:59', '请找反例，帮我复习。', 'assistant'],
    u2: ['a1', '01T16:02', '这段 C++ 编译报错，请帮我排查原因。'],
    u3: ['u2', '01T16:05', '继续'],
    u4: ['u3', '01T16:08', '请出一道 C++ 练习题考我。'],
    bx: ['a1', '01T16:09', '请找反例，帮我复习。'],
    v1: ['a1', '03T16:00', '数学中的极限为什么能这样求？请解释原理。'],
    v2: ['v1', '03T16:05', '请出一道数学题考我。'],
    v3: ['v2', null, '继续']
  };
  function conversation(id, keys, current) {
    const mapping = {};
    for (const key of keys) {
      const [parent, time, text, role = 'user'] = rows[key];
      const ts = time ? Date.parse('2026-01-' + time + ':00Z') / 1000 : null;
      const message = {id: 'msg-' + key, author: {role}, create_time: ts,
        content: {content_type: 'text', parts: [text]}, metadata: {}};
      mapping[key] = {id: key, parent, children: [], message};
      if (parent) mapping[parent].children.push(key);
    }
    const times = Object.values(mapping).map(n => n.message.create_time).filter(Number.isFinite);
    return {id, conversation_id: id, title: '合成样例 ' + id, mapping, current_node: current,
      create_time: Math.min(...times), update_time: Math.max(...times)};
  }
  return [conversation('c-b', ['u1','a1','v1','v2','v3'], 'v3'),
          conversation('c-a', ['u1','a1','u2','u3','u4','bx'], 'u4')];
}

test('V1 默认只还原、可选免 Key 分析、证据与只读输入', () => {
  const cwd = fileURLToPath(new URL('../', import.meta.url));
  const root = mkdtempSync(join(tmpdir(), 'archive-test-'));
  const input = join(root, '样例 输入');
  const out = join(root, 'full');
  const plain = join(root, 'plain');
  mkdirSync(input);
  const chats = fixture();
  const raw = JSON.stringify(chats);
  const source = join(input, 'conversations.json');
  writeFileSync(source, raw, {flag: 'wx'});
  // 子进程只接收启动必需的非凭据变量。不要把开发者环境中的真实密钥带入测试。
  const allowed = /^(path|pathext|systemroot|windir|comspec|temp|tmp|tmpdir|lang|tz)$/i;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.test(key)));
  function run(script, output, extra = [], shouldPass = true) {
    const r = spawnSync(process.execPath, [script, '--source', input, '--output', output, ...extra],
      {cwd, env, encoding: 'utf8', timeout: 60000});
    assert.ifError(r.error);
    assert.equal(r.signal, null);
    if (shouldPass) assert.equal(r.status, 0, r.stderr + r.stdout);
    else assert.ok(Number.isInteger(r.status) && r.status > 0, '应拒绝本次请求');
  }
  run('build-archive.mjs', plain);
  run('verify-archive.mjs', plain);
  assert.ok(existsSync(join(plain, 'index.html')));
  assert.ok(!existsSync(join(plain, 'insights')));
  assert.ok(!readFileSync(join(plain,'index.html'),'utf8').includes('insights/index.html'));
  run('verify-archive.mjs', plain, ['--require-analysis'], false);
  run('build-archive.mjs', join(root, 'not-supported'), ['--ai'], false);
  run('build-archive.mjs', out, ['--analysis', '--timezone', 'Asia/Shanghai']);
  run('verify-archive.mjs', out, ['--require-analysis']);
  assert.equal(readFileSync(source, 'utf8'), raw);
  const read = name => readFileSync(join(out, 'insights', name), 'utf8');
  const s = JSON.parse(read('summary.json'));
  assert.equal(s.schemaVersion, 1);
  assert.equal(s.timezone, 'Asia/Shanghai');
  function fields(actual, expected) {
    for (const [key, value] of Object.entries(expected)) assert.equal(actual[key], value, key);
  }
  fields(s.quality, {grossUsers:8, duplicateUsers:1, uniqueUsers:7, unknownTime:1, branchUsers:1});
  fields(s.range, {days:4, activeDays:3, longestStreak:2, meanAll:1.5, meanActive:2});
  assert.deepEqual(s.daily.map(d => [d.date, d.count]), [
    ['2026-01-01',1], ['2026-01-02',3], ['2026-01-03',0], ['2026-01-04',2]
  ]);
  fields(s.domains, {code:3, math:2, unknown:2});
  fields(s.purposes, {explain:2, debug:1, practice:2, unknown:2});
  for (const axis of [s.domains, s.purposes]) {
    assert.equal(Object.values(axis).reduce((a,b) => a+b, 0), 7);
  }
  const html = read('index.html'), md = read('report.md');
  for (const name of ['daily.csv','labels.csv']) assert.ok(read(name).trim().length > 0);
  assert.ok(readFileSync(join(out,'index.html'),'utf8').includes('insights/index.html'));
  // 添加分析后，对话页面的内容、原始节点和定位锚点必须保留。
  for (const chat of chats) {
    for (const dir of [plain, out]) {
      const page = readFileSync(join(dir, 'pages', chat.id + '.html'), 'utf8');
      for (const node of Object.values(chat.mapping)) {
        assert.ok(page.includes('data-node-id="' + node.id + '"'), node.id);
        assert.ok(page.includes(node.message.content.parts[0]), node.id);
      }
    }
  }
  const wanted = {
    ask_principle: [['c-a','u1','m0'], ['c-b','v1','m2']],
    ask_practice: [['c-a','u4','m4'], ['c-b','v2','m3']]
  };
  for (const [id, expected] of Object.entries(wanted)) {
    const item = s.observations.find(o => o.id === id);
    assert.equal(item?.count, 2, id);
    for (const [cid, node, anchor] of expected) {
      const e = item.evidence.find(x => x.conversationId === cid && x.nodeId === node);
      assert.equal(e?.anchor, anchor);
      assert.equal(e.page, 'pages/' + cid + '.html');
      const text = chats.find(c => c.id === cid).mapping[node].message.content.parts[0];
      assert.ok(e.quote?.trim() && text.includes(e.quote));
      const link = '../' + e.page + '#' + anchor;
      assert.ok(html.includes(link) && md.includes(link), link);
      const page = readFileSync(join(out, e.page), 'utf8');
      const tag = page.match(/<section\b[^>]*>/g)?.find(t => t.includes('id="' + anchor + '"'));
      assert.ok(tag?.includes('data-node-id="' + node + '"'), link);
    }
  }
  for (const id of ['ask_check','request_review']) {
    assert.equal(s.observations.find(o => o.id === id)?.count ?? 0, 0, id);
  }
});
