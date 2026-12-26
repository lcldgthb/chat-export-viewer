import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tempRoot, runOk, runFail, makeConv, writeExport } from './_helpers.mjs';

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
/** Minimal deterministic 2x2 RGB PNG with no metadata chunks. */
function tinyPng() {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.from([0, 15, 118, 110, 255, 255, 255, 0, 255, 255, 255, 15, 118, 110]);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))]);
}

test('image-only search, shared image metadata, duplicate and missing references reconcile', () => {
  const root = tempRoot(), input = join(root, 'source'), out = join(root, 'archive');
  const id = 'file-demo';
  const conv = makeConv('mixed', [
    {key:'u',time:1767225600,contentType:'multimodal_text',
      parts:[{content_type:'image_asset_pointer',asset_pointer:'sediment://'+id}],
      metadata:{attachments:[{id},{id},{name:'unknown'}]}},
    {key:'u2',parent:'u',time:1767225601,contentType:'multimodal_text',
      parts:[{content_type:'image_asset_pointer',asset_pointer:'sediment://'+id}]},
    {key:'a',role:'assistant',parent:'u2',time:1767225602,
      text:'[文件](sandbox:/lost.txt) [再次查看](sandbox:/lost.txt)'},
  ],'a');
  writeExport(input, {'conversations.json':[conv],'file-demo.dat':tinyPng(),
    'conversation_asset_file_names.json':{'file-demo.dat':'sample.png'}});
  runOk('build-archive.mjs',['--source',input,'--output',out,'--annual']);
  const {stats,missingSandboxLinks}=JSON.parse(readFileSync(join(out,'validation.json'),'utf8'));
  assert.equal(stats.attachments.duplicates,1);
  assert.equal(stats.attachments.rendered,1);
  assert.equal(stats.attachments.missing,1);
  assert.equal(missingSandboxLinks.length,2);
  assert.match(readFileSync(join(out,'search-text.js'),'utf8'),/用户上传的图片：sample\.png/);
});

function richFixture() {
  const conv = makeConv('../evil', [
    {
      key: 'u1', parent: null, time: 1767225600,
      text: '<img src=x onerror=alert(1)> 请看 `C++` 模板 <script>alert(2)</script>\n\n```cpp\nint main() { int a[2] = {1, 2}; return 0; }\n```\n\n公式 \\(\\frac{1}{2}\\) 和 \\[x^2\\]\n\n| 列 | 值 |\n|---|---|\n| 甲 | 1 |\n\n![架构图](sandbox:/mnt/data/demo.png)\n![缺图](sandbox:/mnt/data/nope.png)\n![远程](https://example.com/x.png)\n![穿越](sandbox:/../../etc/passwd)\n[笔记](sandbox:/mnt/data/notes.txt)\n[同名](sandbox:/mnt/data/same.txt)\n[主动](sandbox:/mnt/data/page.html)',
      metadata: { attachments: [
        { id: 'file-notes', name: '笔记.txt', mime_type: 'text/plain', size: 18 },
        { id: 'file-missing', name: '缺失.pdf', mime_type: 'application/pdf' },
        { id: 'file-active', name: 'page.html', mime_type: 'text/html' },
      ] },
    },
    {
      key: 'a1', parent: 'u1', role: 'assistant', time: 1767225700,
      text: '## 标题\n\n回答包含 \\(a^2+b^2=c^2\\)\n\n<card><text>图示</text><svg viewBox="0 0 120 40"><rect x="0" y="0" width="120" height="40" fill="none" stroke="black"/><text x="10" y="25">示意</text></svg><AsyncImage query="在线配图" aspectRatio="4:3"/></card>\n\n<LearningQuiz title="小测" questions={[{"question":"1+1?","options":[{"value":"A","label":"2"}]}]} />',
    },
    {
      key: 'u2', parent: 'a1', time: 1767225800, contentType: 'multimodal_text',
      parts: ['看这张图', { content_type: 'image_asset_pointer', asset_pointer: 'file-img', width: 2, height: 2 }],
    },
    {
      key: 'a2', parent: 'u2', role: 'assistant', time: 1767225900,
      text: '{@body const [n,setN]=DIL.useState(1)}<card><text>步骤 {n}</text><button onClick={()=>setN(n+1)}>下一步</button></card>',
    },
  ], 'a2', { title: '<script>alert("title")</script> 恶意标题' });
  const png = tinyPng();
  const files = {
    'conversations.json': [conv],
    'conversation_asset_file_names.json': {
      'file-img.dat': 'demo.png', 'file-notes.dat': '笔记.txt', 'file-dup1.dat': 'same.txt', 'file-dup2.dat': 'same.txt', 'file-active.dat': 'page.html',
    },
    'library_files.json': [],
    'file-img.dat': png,
    'file-notes.dat': '虚构笔记内容',
    'file-dup1.dat': '同名内容一',
    'file-dup2.dat': '同名内容二',
    'file-active.dat': '<!doctype html><html><body><script>alert(1)</script></body></html>',
  };
  return { files, png };
}

test('rich content renders safely: code, math, tables, SVG, interactive widget, images and attachments', () => {
  const root = tempRoot();
  const input = join(root, '虚构 导出 输入');
  const { files, png } = richFixture();
  writeExport(input, files);
  const out = join(root, '输出 目录 一');
  runOk('build-archive.mjs', ['--source', input, '--output', out]);
  const v = runOk('verify-archive.mjs', ['--source', input, '--output', out]);
  const result = JSON.parse(v.stdout);
  assert.equal(result.passed, true, JSON.stringify(result.errors));

  const validation = JSON.parse(readFileSync(join(out, 'validation.json'), 'utf8'));
  assert.equal(validation.renderErrors.length, 0, JSON.stringify(validation.renderErrors));
  assert.ok(validation.stats.codeBlocks >= 1);
  assert.ok(validation.stats.svgDiagrams >= 1);
  assert.equal(validation.stats.userImages.parts, 1);
  assert.equal(validation.stats.userImages.rendered, 1);
  assert.ok(validation.stats.activeBlocked >= 2);
  assert.ok(validation.unrecoveredComponents.some(x => x.key === 'async-image'));
  assert.ok(validation.unrecoveredComponents.some(x => x.key === 'learning-quiz'));

  const catalogText = readFileSync(join(out, 'catalog.js'), 'utf8');
  const catalog = JSON.parse(catalogText.slice(catalogText.indexOf('=') + 1).trim().replace(/;$/, ''));
  const cat = catalog.conversations[0];
  assert.equal(cat.id, '../evil');
  assert.match(cat.page, /^pages\/conv-[0-9a-f]{16}\.html$/, 'unsafe conversation id gets a safe alias page name');
  assert.ok(existsSync(join(out, cat.page)));
  assert.ok(!existsSync(join(root, 'evil.html')));
  assert.ok(cat.headings.some(h => h.id === 'm1-section-标题' && h.title === '标题'));

  const page = readFileSync(join(out, cat.page), 'utf8');
  // Message anchors and node ids preserved.
  for (const [anchor, node] of [['m0', 'u1'], ['m1', 'a1'], ['m2', 'u2'], ['m3', 'a2']]) {
    assert.ok(page.includes(`id="${anchor}" data-node-id="${node}"`), `${anchor}:${node}`);
  }
  // Raw HTML from chat is escaped, never executed.
  assert.ok(!page.includes('<img src=x onerror=alert(1)>'));
  assert.ok(page.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!page.includes('<script>alert("title")</script>'));
  assert.ok(!page.includes('<script>alert(2)</script>'));
  assert.ok(page.includes('&lt;script&gt;alert(2)&lt;/script&gt;'));
  assert.ok(page.includes('http-equiv="Content-Security-Policy"'));
  assert.ok(page.includes("connect-src 'none'"));
  // C++ braces inside fences stay code, LaTeX survives, table rendered.
  assert.ok(page.includes('class="code-block"'));
  assert.ok(page.includes('int main() { int a[2] = {1, 2}; return 0; }'));
  assert.ok(page.includes('\\frac{1}{2}'));
  assert.ok(page.includes('\\[x^2\\]'));
  assert.ok(/<table>[\s\S]*甲[\s\S]*<\/table>/.test(page));
  // Local image copied byte-for-byte; placeholders for missing / remote / traversal / ambiguous.
  assert.ok(page.includes('src="../assets/media/file-img.png"'));
  assert.deepEqual(readFileSync(join(out, 'assets', 'media', 'file-img.png')), png);
  assert.ok(page.includes('图片未随导出保存'));
  assert.ok(page.includes('远程图片未随导出保存'));
  assert.ok(page.includes('same.txt') && page.includes('未随导出保存'));
  assert.ok(!page.includes('href="../assets/media/same.txt"'));
  assert.ok(!page.includes('/etc/passwd"'), 'traversal reference must not become a link');
  // Passive attachment linked, active content neither linked nor copied.
  assert.ok(page.includes('href="../assets/media/file-notes.txt"'));
  assert.ok(page.includes('不会自动打开'));
  assert.ok(!page.includes('href="../assets/media/file-active.html"'));
  assert.ok(!existsSync(join(out, 'assets', 'media', 'file-active.html')));
  assert.ok(page.includes('附件未随导出保存：缺失.pdf'));
  assert.deepEqual(readdirSync(join(out, 'assets', 'media')).sort(), ['file-img.png', 'file-notes.txt']);
  // DIL components, SVG diagram, interactive widget payload.
  assert.ok(page.includes('class="original-diagram"'));
  assert.ok(page.includes('ui-async-image') || page.includes('ui-unsupported'));
  assert.ok(page.includes('ui-learning-card'));
  assert.ok(page.includes('"compiled"') && page.includes('answer-m3') && page.includes('下一步'));
  // index.html has no insights link in reader-only mode.
  assert.ok(!readFileSync(join(out, 'index.html'), 'utf8').includes('insights/index.html'));
});

test('attachment store never follows symlinks or path-like ids out of the export directory', () => {
  const root = tempRoot();
  const input = join(root, 'in');
  const conv = makeConv('c1', [{
    key: 'u1', time: 1767225600, text: '请看看附件',
    metadata: { attachments: [{ id: '../secret', name: 'secret.txt', mime_type: 'text/plain' }, { id: 'file-ok', name: 'ok.txt', mime_type: 'text/plain' }] },
  }], 'u1');
  writeExport(input, {
    'conversations.json': [conv],
    'conversation_asset_file_names.json': { '../secret.dat': 'secret.txt', 'file-ok.dat': 'ok.txt' },
    'file-ok.dat': '安全的虚构附件',
  });
  writeFileSync(join(root, 'secret.dat'), 'OUTSIDE-SECRET');
  const out = join(root, 'out');
  runOk('build-archive.mjs', ['--source', input, '--output', out]);
  const page = readFileSync(join(out, 'pages', 'c1.html'), 'utf8');
  assert.ok(page.includes('href="../assets/media/file-ok.txt"'));
  assert.ok(!page.includes('OUTSIDE-SECRET'));
  assert.ok(page.includes('附件未随导出保存'));
  runOk('verify-archive.mjs', ['--source', input, '--output', out]);
  assert.deepEqual(readdirSync(join(out, 'assets', 'media')), ['file-ok.txt']);
});
