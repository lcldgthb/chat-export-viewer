import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanUserText, classifyUser } from '../src/insights/classify.mjs';
import { computeInsights } from '../src/insights/index.mjs';
import { csvField, renderLabelsCSV } from '../src/insights/renderReport.mjs';
import { makeConv } from './_helpers.mjs';

function labelOf(text, flags = {}) {
  const cleaned = cleanUserText(text, flags);
  return classifyUser({
    conversationId: 'c1', nodeId: 'n1', messageId: 'm1', date: '2026-01-01', localTime: '2026-01-01 00:00',
    page: 'pages/c1.html', anchor: 'm0', rawText: text, analysisText: cleaned.text, cleanReason: cleaned.reason, flags,
  });
}

test('domain rules: Chinese and English examples, single-character "C" is not code', () => {
  const cases = [
    ['C++ 互斥锁为什么有效？请解释原理。', 'code', 'explain'],
    ['这段 C++ 编译报错，请帮我排查原因。', 'code', 'debug'],
    ['请出一道 C++ 练习题考我。', 'code', 'practice'],
    ['数学中的极限为什么能这样求？请解释原理。', 'math', 'explain'],
    ['请出一道数学题考我。', 'math', 'practice'],
    ['Python 装饰器的原理是什么？', 'code', 'explain'],
    ['帮我用 C 语言写一个链表。', 'code', 'make'],
    ['线性代数里的特征值怎么理解？', 'math', 'explain'],
    ['微积分中值定理证明题不会做，帮我制定复习计划。', 'math', 'plan'],
    ['英语四级听力怎么准备？给个学习计划。', 'study', 'plan'],
    ['帮我润色一下这封求职邮件。', 'writing', 'make'],
    ['请比较两种方案的优缺点。', 'unknown', 'explain'],
    ['最近总是失眠，有什么改善睡眠的建议？', 'life', 'plan'],
    ['C 是什么字母？', 'unknown', 'explain'],
    ['Why does a mutex work under the hood? Please explain the principle.', 'code', 'explain'],
    ['Compare REST and GraphQL: what are the pros and cons?', 'code', 'explain'],
    ['Quiz me on C++ templates.', 'code', 'practice'],
    ['How should I plan my study schedule for the final exam?', 'study', 'plan'],
  ];
  for (const [text, domain, purpose] of cases) {
    const l = labelOf(text);
    assert.equal(l.domain, domain, `domain for: ${text} -> ${l.domainRule}`);
    assert.equal(l.purpose, purpose, `purpose for: ${text} -> ${l.purposeRule}`);
  }
  // Equal strength conflict between code and math must fall back to unknown, not pick a favourite.
  const tie = labelOf('C++ 和数学哪个更难？');
  assert.equal(tie.domain, 'unknown');
  assert.match(tie.domainRule, /tie/);
});

test('cleaning removes code fences, quotes, transcripts and long pasted material before rules run', () => {
  const fenced = labelOf('```cpp\n// 请出一道题考我\nint main() { return 0; }\n```\n这段 C++ 编译报错，请帮我排查。');
  assert.equal(fenced.purpose, 'debug');
  assert.notEqual(fenced.purpose, 'practice');

  const onlyCode = labelOf('```\n考我 请验证 反例\n```');
  assert.equal(onlyCode.domain, 'unknown');
  assert.equal(onlyCode.purpose, 'unknown');
  assert.match(onlyCode.domainRule, /quoted_or_code_only/);

  const quoted = labelOf('> 请验证这个结论并找反例。\n> 为什么？');
  assert.equal(quoted.purpose, 'unknown');
  assert.match(quoted.purposeRule, /quoted_or_code_only/);

  const transcript = labelOf('用户：请出一道题考我。\n助手：好的。');
  assert.equal(transcript.purpose, 'unknown');

  const referential = labelOf('继续');
  assert.equal(referential.domain, 'unknown');
  assert.match(referential.purposeRule, /referential/);

  const imageOnly = labelOf('', { hasImage: true, emptyText: true });
  assert.equal(imageOnly.domain, 'unknown');
  assert.match(imageOnly.domainRule, /image_only/);

  const longPaste = '这是一段很长的粘贴材料。'.repeat(90) + '\n请帮我解释为什么这段代码会内存泄漏。';
  const longLabel = labelOf(longPaste);
  assert.equal(longLabel.domain, 'code');
  assert.equal(longLabel.purpose, 'explain');

  const onlyPaste = '无关的粘贴内容，没有任何请求。'.repeat(80);
  const pasteLabel = labelOf(onlyPaste);
  assert.equal(pasteLabel.domain, 'unknown');
  assert.match(pasteLabel.domainRule, /pasted_material/);
});

test('observation signals: positives, negations, error-context exclusion and counter-requests', () => {
  const convs = [
    makeConv('c1', [
      { key: 'n1', time: Date.parse('2026-03-01T02:00:00Z') / 1000, text: '为什么这段代码会内存泄漏？请帮我排查报错。' },
      { key: 'n2', parent: 'n1', time: Date.parse('2026-03-02T02:00:00Z') / 1000, text: '这次只给结论，不要解释原理。' },
      { key: 'n3', parent: 'n2', time: Date.parse('2026-03-03T02:00:00Z') / 1000, text: '无需验证，直接给答案。' },
      { key: 'n4', parent: 'n3', time: Date.parse('2026-03-04T02:00:00Z') / 1000, text: '我试过这个方法，请检查我的推导。' },
      { key: 'n5', parent: 'n4', time: Date.parse('2026-03-05T02:00:00Z') / 1000, text: '帮我复习上次学的内容。' },
      { key: 'n6', parent: 'n5', time: Date.parse('2026-03-06T02:00:00Z') / 1000, text: '比较两种方案各自的优缺点。' },
    ], 'n6'),
    makeConv('c2', [
      { key: 'm1', time: Date.parse('2026-03-08T02:00:00Z') / 1000, text: '这个函数的底层实现机制是什么？为什么有效？' },
      { key: 'm2', parent: 'm1', time: Date.parse('2026-03-09T02:00:00Z') / 1000, text: '请找反例并检查边界条件。' },
    ], 'm2'),
  ];
  const { summary } = computeInsights(convs, { timezone: 'Asia/Shanghai' });
  const get = id => summary.observations.find(o => o.id === id);

  // "为什么...报错" alone is debugging, not asking for the underlying principle.
  assert.equal(get('ask_principle').count, 1, 'only c2/m1 asks for principle; c1/n1 is error-context why');
  assert.equal(get('ask_principle').multiDay, false, 'single date cannot be multi-day');
  assert.equal(get('ask_principle').counterCount, 2, 'counter requests are recorded separately');
  assert.equal(get('ask_principle').counterEvidence.length, 2);
  assert.ok(get('ask_principle').counterEvidence.some(e => e.quote.includes('不要解释')));

  assert.equal(get('ask_check').count, 1, 'negated 无需验证 is not positive');
  assert.equal(get('compare_options').count, 1);
  assert.equal(get('attempt_feedback').count, 1);
  assert.equal(get('request_review').count, 1);
  assert.equal(get('ask_practice').count, 0);

  for (const id of ['ask_principle', 'ask_check', 'compare_options', 'attempt_feedback', 'request_review']) {
    const o = get(id);
    assert.ok(o.count > 0);
    assert.ok(o.statement.length > 0);
    assert.ok(o.limits.length > 0);
    for (const e of o.evidence) {
      assert.ok(e.quote.trim().length > 0 && e.quote.length <= 80);
      assert.equal(e.page, `pages/${e.conversationId}.html`);
    }
  }
});

test('multi-day claim requires both two independent conversations and two known dates', () => {
  const day = d => Date.parse(`2026-04-0${d}T02:00:00Z`) / 1000;
  // Two conversations, same date → not multi-day.
  const sameDay = computeInsights([
    makeConv('a', [{ key: 'n1', time: day(1), text: '请出一道题考我。' }], 'n1'),
    makeConv('b', [{ key: 'm1', time: day(1), text: '请出一道数学题考我。' }], 'm1'),
  ], { timezone: 'Asia/Shanghai' }).summary;
  const p1 = sameDay.observations.find(o => o.id === 'ask_practice');
  assert.equal(p1.count, 2);
  assert.equal(p1.conversationCount, 2);
  assert.equal(p1.dateCount, 1);
  assert.equal(p1.multiDay, false);
  assert.ok(!p1.statement.includes('多个日期'));

  // One conversation, two dates → not multi-day.
  const oneConv = computeInsights([
    makeConv('a', [{ key: 'n1', time: day(1), text: '请出一道题考我。' }, { key: 'n2', parent: 'n1', time: day(2), text: '再来一道题考我。' }], 'n2'),
  ], { timezone: 'Asia/Shanghai' }).summary;
  const p2 = oneConv.observations.find(o => o.id === 'ask_practice');
  assert.equal(p2.count, 2);
  assert.equal(p2.dateCount, 2);
  assert.equal(p2.conversationCount, 1);
  assert.equal(p2.multiDay, false);

  // Two conversations and two dates → multi-day.
  const both = computeInsights([
    makeConv('a', [{ key: 'n1', time: day(1), text: '请出一道题考我。' }], 'n1'),
    makeConv('b', [{ key: 'm1', time: day(3), text: '请出一道数学题考我。' }], 'm1'),
  ], { timezone: 'Asia/Shanghai' }).summary;
  const p3 = both.observations.find(o => o.id === 'ask_practice');
  assert.equal(p3.multiDay, true);
  assert.ok(p3.statement.includes('2 段对话') && p3.statement.includes('2 个日期'));
  assert.ok(p3.suggestion && p3.suggestion.length > 5);
});

test('evidence quotes never expose secret-like strings and stay verbatim', () => {
  const text = '请验证这个密钥 ' + ['sk-', 'abcdefghijklmnopqrstuv'].join('') + ' 是否正确，另外检查我的推导。';
  const { summary } = computeInsights([
    makeConv('c', [{ key: 'n1', time: Date.parse('2026-05-01T02:00:00Z') / 1000, text }], 'n1'),
  ], { timezone: 'Asia/Shanghai' });
  const o = summary.observations.find(x => x.id === 'ask_check');
  assert.equal(o.count, 1);
  for (const e of o.evidence) assert.ok(!e.quote.includes('sk-' + 'abc'), 'secret-like quote must be skipped');
  assert.equal(o.evidence.length, 0, 'no safe quote available for this single sentence');
});

test('CSV escaping protects against formula injection and handles quotes/newlines', () => {
  assert.equal(csvField('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvField('+1'), "'+1");
  assert.equal(csvField('-1'), "'-1");
  assert.equal(csvField('@cmd'), "'@cmd");
  assert.equal(csvField('a,b'), '"a,b"');
  assert.equal(csvField('a"b'), '"a""b"');
  assert.equal(csvField('line1\nline2'), '"line1\nline2"');
  const csv = renderLabelsCSV([{
    sourceKey: '=evil#n1', conversationId: '=evil', nodeId: 'n,1', messageId: 'm"1', time: '2026-01-01 00:00',
    date: '2026-01-01', domain: 'code', domainRule: 'code.cpp', purpose: 'explain', purposeRule: 'purpose.explain', uncertain: [],
  }]);
  const row = csv.split('\n')[1];
  assert.ok(row.startsWith("'=evil#n1"));
  assert.ok(row.includes('"n,1"'));
  assert.ok(row.includes('"m""1"'));
});
