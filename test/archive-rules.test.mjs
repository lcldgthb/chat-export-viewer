import test from 'node:test';
import assert from 'node:assert/strict';
import * as marked from 'marked';
import { compileDIL } from '../dil-compile.mjs';
import { createDILRenderer } from '../dil-render.mjs';
import { createEvaluator } from '../dil-evaluator.mjs';
import { createMarkdown } from '../markdown-adapter.mjs';
import { createReferenceHandler, chartTableHTML } from '../citation.mjs';

const highlight = text => text;
const plainMarkdown = () => createMarkdown(marked, { highlight }).render;

test('CRLF fences and indented DIL text keep code blocks literal and prose inline', () => {
  const source = '```cpp\r\nint a[2] = {1, 2};\r\n```\r\n\r\n<box>\r\n      **说明**\r\n      <svg viewBox="0 0 10 10"><rect width="2" height="2"/></svg>\r\n</box>';
  const compiled = compileDIL(source);
  assert.equal(compiled.codeBlocks, 1);
  const { html } = createDILRenderer(compiled, { markdown: plainMarkdown() }).render();
  assert.match(html, /int a\[2\] = \{1, 2\};/);
  assert.match(html, /<strong>说明<\/strong>/);
  assert.match(html, /class="original-diagram"/);
});

test('LaTeX braces, inline code, and raw HTML are not parsed as DIL components', () => {
  const source = '公式 \\(\\frac{1}{2}\\) 与 `vector<int>`，以及 <font color="red">标签</font>。\n\n<box><text>结果为 \\(x^2\\)</text></box>';
  const compiled = compileDIL(source);
  const { html } = createDILRenderer(compiled, { markdown: plainMarkdown() }).render();
  assert.match(html, /\\\(\\frac\{1\}\{2\}\\\)/);
  assert.match(html, /<code>vector&lt;int&gt;<\/code>/);
  assert.match(html, /&lt;font color=&quot;red&quot;&gt;标签&lt;\/font&gt;/);
  assert.ok(!html.includes('{@') && !html.includes('{#each'));
});

test('WritingBlock directives, truncated WritingBlocks, and CodeBlock conversion render readably', () => {
  const source = ':::writing{variant="document" id="1"}\n# 标题\n\n正文\n:::\n\n<CodeBlock language="cpp">int x = 1;</CodeBlock>\n\n<WritingBlock id="2" variant="document">截断内容';
  const compiled = compileDIL(source);
  assert.ok(compiled.truncatedBlocks >= 1);
  const { html } = createDILRenderer(compiled, { markdown: plainMarkdown() }).render();
  assert.match(html, /<div class="ui-writing-block[^"]*"[^>]*>[\s\S]*<h1[^>]*>标题<\/h1>/);
  assert.match(html, /language-cpp">int x = 1;/);
  assert.match(html, /截断内容/);
});

test('private-use citation wrappers become local HTML and leave no marker characters', () => {
  const collector = { counts: {}, warnings: [] };
  const handler = createReferenceHandler(collector);
  const source = '前文 \uE200url\uE202示例\uE202https://example.com/\uE201 \uE200entity\uE202["topic","三体","科幻"]\uE201 \uE200cite\uE202turn0search0\uE201 后文';
  const compiled = compileDIL(source, { onReference: handler.html });
  const { html } = createDILRenderer(compiled, { markdown: plainMarkdown() }).render();
  assert.match(html, /href="https:\/\/example\.com\/"/);
  assert.match(html, /class="ui-entity" title="科幻">三体<\/span>/);
  assert.match(html, /class="cite-chip"/);
  assert.ok(!/[\uE200-\uE202]/.test(html));
  const chart = chartTableHTML({ xKey: 'x', series: [{ dataKey: 'y', label: '值' }], data: [{ x: 'A', y: 1 }] });
  assert.match(chart, /<table class="ui-table">/);
});

test('new DIL widgets render static and interactive markup without throwing', () => {
  const source = '{@body const [n,setN]=DIL.useState(1)}<card gap={2}><title size="lg">组件</title><divider color="subtle"/><list marker="number"><list-item>第一项</list-item></list><radio-group value={n} onChange={setN} direction="col"><radio value={1}>一</radio><radio value={2}>二</radio></radio-group><checkbox checked={false}>勾选</checkbox><input value="abc" placeholder="输入"/><slider min={0} max={10} value={n} onChange={setN}/><segmented-control options={[{"label":"A","value":1},{"label":"B","value":2}]} value={n} onChange={setN}/><table><table-row><table-cell>格</table-cell></table-row></table><math block value="a^2+b^2=c^2"/><Link url="https://example.com/" title="链接"/><AsyncImage query="示意图" aspectRatio="4:3"/><LearningQuiz title="测验" questions={[{"question":"1+1?","options":[{"value":"A","label":"2"}]}]}/></card>';
  const compiled = compileDIL(source);
  const renderer = createDILRenderer(compiled, { markdown: plainMarkdown() });
  const { html } = renderer.render();
  for (const cls of ['ui-card', 'ui-divider', 'ui-list', 'ui-radio-group', 'ui-checkbox', 'ui-input', 'ui-slider', 'ui-segmented', 'ui-table', 'ui-math-block', 'ui-link', 'ui-async-image', 'ui-learning-card']) assert.ok(html.includes(cls), 'missing class ' + cls);
  renderer.dispatch(1);
  assert.match(renderer.render().html, /value="2"[^>]*checked/);
});

test('evaluator supports safe array/object/math/string helpers used by exported widgets', () => {
  const ev = createEvaluator();
  const scope = Object.create(ev.builtins);
  const compileExpr = async code => {
    const { expression } = await import('../dil-compile.mjs');
    return ev.evaluate(expression(code), scope);
  };
  return (async () => {
    assert.deepEqual(await compileExpr('[[1,2],[3,4]]'), [[1, 2], [3, 4]]);
    assert.deepEqual(await compileExpr('Array.from({length:3},(_,i)=>i*2)'), [0, 2, 4]);
    assert.equal(await compileExpr('Math.round(2.6)+Number("1")'), 4);
    assert.equal(await compileExpr('Object.keys({a:1,b:2}).length'), 2);
    assert.equal(await compileExpr('"a b".replace(/\\s/g,"")'), 'ab');
    assert.deepEqual(await compileExpr('[...new Set([1,1,2])]'), [1, 2]);
    assert.equal(await compileExpr('(1+2)'), 3);
    assert.equal(await compileExpr('String.fromCharCode(65)'), 'A');
    assert.throws(() => ev.evaluate(({ type: 'Identifier', name: 'process' }), scope), /未支持的变量/);
  })();
});

test('markdown adapter resolves local images/links and keeps heading prefixes', () => {
  const md = createMarkdown(marked, {
    headingPrefix: 'm3-',
    highlight,
    resolveImage: (href, alt) => href.startsWith('sandbox:') ? `<img class="chat-image" src="../assets/${href.split('/').pop()}" alt="${alt}">` : null,
    resolveLink: href => href.startsWith('sandbox:') ? `<a class="ui-link" href="../assets/x">受控链接</a>` : null,
  });
  const html = md.render('## 标题\n\n![图](sandbox:/mnt/data/a.png)\n\n[下载](sandbox:/mnt/data/a.txt)');
  assert.match(html, /<h2 id="m3-section-标题">标题<\/h2>/);
  assert.match(html, /<img class="chat-image" src="\.\.\/assets\/a\.png" alt="图">/);
  assert.match(html, /<a class="ui-link" href="\.\.\/assets\/x">受控链接<\/a>/);
});
