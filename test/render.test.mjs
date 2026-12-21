import test from 'node:test';
import assert from 'node:assert/strict';
import * as marked from 'marked';
import { compileDIL, expression } from '../dil-compile.mjs';
import { createDILRenderer } from '../dil-render.mjs';
import { createEvaluator } from '../dil-evaluator.mjs';
import { createMarkdown } from '../markdown-adapter.mjs';

const markdown = createMarkdown(marked).render;
test('C++ fences remain code, including braces, includes, and Chinese comments', () => {
  const source = '说明\n\n```cpp\n#include <atomic>\nstruct X { int n{1}; }; // 注释\n```\n\n<card><text>图示在代码后</text></card>';
  const compiled = compileDIL(source);
  const { html } = createDILRenderer(compiled, { markdown }).render();
  assert.equal(compiled.codeBlocks, 1);
  assert.match(html, /#include &lt;atomic&gt;/);
  assert.match(html, /struct X \{ int n\{1\}; \}; \/\/ 注释/);
  assert.ok(html.indexOf('code-block') < html.indexOf('图示在代码后'));
});
test('restore exported state, then interpret a local event without executing source JS', () => {
  const compiled = compileDIL('{@body const [s,setS]=DIL.useState(0)}<card><text>步骤 {s+1}</text><button onClick={()=>setS(s+1)}>下一步</button></card>');
  const renderer = createDILRenderer(compiled, { snapshot: { s: 2 }, markdown });
  assert.match(renderer.render().html, /步骤 3/);
  renderer.dispatch(0);
  assert.match(renderer.render().html, /步骤 4/);
  renderer.restore();
  assert.match(renderer.render().html, /步骤 3/);
});
test('template loops preserve indices and SVG attributes become standard SVG', () => {
  const compiled = compileDIL('<card><svg viewBox="0 0 30 30">{#each [10,20] as y,i}<text y={y} fontSize="12" fillOpacity=".2">{i+1}</text>{/each}</svg></card>');
  const { html } = createDILRenderer(compiled, { markdown }).render();
  assert.match(html, /y="10" font-size="12" fill-opacity=".2">1<\/text>/);
  assert.match(html, /y="20" font-size="12" fill-opacity=".2">2<\/text>/);
  assert.ok(!html.includes('fontSize'));
});
test('array updater callbacks and offline answer action retain typed answers', () => {
  const source = '{@body const [answers,setAnswers]=DIL.useState(Array(2).fill(""))}<card>{#each answers as a,i}<textarea value={a} onChange={v=>setAnswers(old=>old.map((x,j)=>i===j?v:x))}/>{/each}<button onClick={()=>GenUI.issueNewTurn(answers.join("|"))}>提交评分</button></card>';
  let prompt = '';
  const renderer = createDILRenderer(compileDIL(source), { markdown, onPrompt: s => { prompt = s; } });
  assert.match(renderer.render().html, /整理答案（本地）/);
  renderer.dispatch(1, '测试答案'); renderer.render(); renderer.dispatch(2);
  assert.equal(prompt, '|测试答案');
});
test('unknown globals, prototype access and native execution are rejected', () => {
  const ev = createEvaluator(), scope = Object.create(ev.builtins);
  for (const code of ['globalThis', 'fetch("https://example.com")', '({}).constructor', '[].__proto__', 'Array(1000000)']) {
    assert.throws(() => ev.evaluate(expression(code), scope));
  }
});
test('unsupported markup fails explicitly instead of silently dropping content', () => {
  const renderer = createDILRenderer(compileDIL('<unsupported>原文</unsupported>'), { markdown });
  assert.throws(() => renderer.render(), /未支持的组件/);
});
test('Markdown renders tables while raw HTML and unsafe URLs remain inactive', () => {
  const rendered = markdown('| 列 | 值 |\n|---|---|\n| 中文 | 1 |\n\n<script>bad()</script>\n\n[测试](javascript:bad())');
  assert.match(rendered, /<table>/);
  assert.match(rendered, /&lt;script&gt;/);
  assert.ok(!rendered.includes('href="javascript:'));
});
