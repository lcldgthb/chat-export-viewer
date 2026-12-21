#!/usr/bin/env node
// Generates the fictional demo export under examples/demo-export/.
// Every conversation, attachment and number here is invented for demonstration only.
// Usage: node scripts/generate-demo-export.mjs

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(repoRoot, 'examples', 'demo-export');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
/** Deterministic 96x64 RGB gradient PNG without any metadata chunks. */
function makeDemoPng() {
  const w = 96, h = 64;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = Math.round(15 + (x / (w - 1)) * 40);
      raw[o + 1] = Math.round(118 + (y / (h - 1)) * 80);
      raw[o + 2] = Math.round(110 + ((x + y) / (w + h - 2)) * 90);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const T = s => Math.floor(Date.parse(s) / 1000);
let msgSeq = 0;

function conversation(id, title, nodes, current) {
  const mapping = {};
  for (const n of nodes) {
    const role = n.role || 'user';
    const contentType = n.contentType || 'text';
    const parts = n.parts || [n.text];
    const message = {
      id: `demo-msg-${String(++msgSeq).padStart(3, '0')}`,
      author: { role },
      create_time: T(n.time),
      content: { content_type: contentType, parts },
      metadata: n.metadata || {},
    };
    mapping[n.key] = { id: n.key, parent: n.parent ?? null, children: [], message };
    if (n.parent) mapping[n.parent].children.push(n.key);
  }
  const times = Object.values(mapping).map(x => x.message.create_time);
  return {
    id, conversation_id: id, title, mapping, current_node: current,
    create_time: Math.min(...times), update_time: Math.max(...times),
  };
}

const algo = conversation('demo-algo', 'C++ 互斥锁与线程同步（虚构示例）', [
  { key: 'u1', time: '2026-11-02T12:30:00Z', text: 'C++ 中的互斥锁为什么能保证临界区安全？请解释底层原理。' },
  { key: 'a1', parent: 'u1', role: 'assistant', time: '2026-11-02T12:31:00Z', text: [
    '## 互斥锁保护的三个要点', '',
    '互斥锁通过“同一时刻只有一个线程持有锁”来保护临界区。下面是一个简化示例：', '',
    '```cpp', '#include <mutex>', 'std::mutex mtx;', 'int counter = 0;', 'void add() {', '    std::lock_guard<std::mutex> lock(mtx); // 离开作用域自动解锁', '    ++counter;', '}', '```', '',
    '| 机制 | 作用 |', '|---|---|', '| 原子交换 | 尝试把锁状态从 0 改为 1 |', '| 阻塞等待 | 竞争失败时让出 CPU，避免忙等 |', '| 内存屏障 | 保证临界区内的读写不被重排到锁外 |', '',
    '在单核场景下，可用 \\(\\text{持有锁的线程数} \\le 1\\) 表示安全性。更完整的等待队列模型见下图（虚构示意图）。', '',
    '![线程协作示意图（虚构）](sandbox:/mnt/data/demo-diagram.png)',
  ].join('\n') },
  { key: 'u2', parent: 'a1', time: '2026-11-02T12:40:00Z', text: '这段 C++ 代码编译报错：undefined reference to `pthread_create`，请帮我排查原因。' },
  { key: 'a2', parent: 'u2', role: 'assistant', time: '2026-11-02T12:41:00Z', text: [
    '<card><title size="md">线程协作示意</title><svg viewBox="0 0 360 120"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="#475569"/></marker></defs><rect x="8" y="8" width="344" height="104" rx="10" fill="#f6f8f7" stroke="#cbd5e1"/><rect x="24" y="42" width="84" height="36" rx="8" fill="#e6f2f0" stroke="#0f766e"/><text x="66" y="64" font-size="12" text-anchor="middle" fill="#0f5f59">生产者线程</text><rect x="138" y="42" width="84" height="36" rx="8" fill="#fef3c7" stroke="#92400e"/><text x="180" y="64" font-size="12" text-anchor="middle" fill="#92400e">有界队列</text><rect x="252" y="42" width="84" height="36" rx="8" fill="#e6f2f0" stroke="#0f766e"/><text x="294" y="64" font-size="12" text-anchor="middle" fill="#0f5f59">消费者线程</text><line x1="108" y1="60" x2="136" y2="60" stroke="#475569" stroke-width="2" marker-end="url(#arrow)"/><line x1="222" y1="60" x2="250" y2="60" stroke="#475569" stroke-width="2" marker-end="url(#arrow)"/></svg><caption>虚构示意图：生产者与消费者通过互斥锁和条件变量协作。</caption><AsyncImage query="线程状态转换图（在线生成，未随导出保存）" aspectRatio="4:3"/></card>', '',
    '链接错误通常是因为只包含了头文件，却没有链接线程库（例如在 Linux 上需要加 `-pthread`）。', '',
    '![缺失的示意图](sandbox:/mnt/data/missing.png)', '',
    '![远程示意图](https://example.com/remote-diagram.png)',
  ].join('\n') },
  { key: 'u3', parent: 'a2', time: '2026-11-05T15:10:00Z', text: '请出一道 C++ 线程同步的练习题考我。' },
  { key: 'a3', parent: 'u3', role: 'assistant', time: '2026-11-05T15:11:00Z', text: '<LearningQuiz title="线程同步小测（离线仅展示题目，不评分）" questions={[{"question":"条件变量为什么通常要和互斥锁一起使用？","options":[{"value":"A","label":"为了原子地检查条件并避免虚假唤醒"},{"value":"B","label":"为了提高 CPU 主频"}]},{"question":"std::lock_guard 在什么时候自动解锁？","options":[{"value":"A","label":"离开作用域时"},{"value":"B","label":"程序退出时"}]}]} />' },
  { key: 'u4', parent: 'a3', time: '2026-11-06T01:20:00Z', text: '我试过用 C++ 的 condition_variable 改写，请检查我的推导是否正确。' },
  { key: 'a4', parent: 'u4', role: 'assistant', time: '2026-11-06T01:21:00Z', text: '{@body const [step,setStep]=DIL.useState(0)}<card><title size="sm">等待流程演示（本地交互）</title><text>当前步骤：{step+1} / 3：检查条件 → 等待唤醒 → 再次检查条件</text><button onClick={()=>setStep(step < 2 ? step + 1 : 0)}>下一步</button></card>' },
  { key: 'u5', parent: 'a4', time: '2026-11-08T12:05:00Z', text: '这段 C++ 代码怎么改？这次只给结论，不要解释原理。' },
  { key: 'a5', parent: 'u5', role: 'assistant', time: '2026-11-08T12:06:00Z', text: '在编译命令末尾加上 `-pthread`，并把 `std::condition_variable::wait` 放进 `while` 循环里检查条件。' },
  { key: 'bx', parent: 'u3', time: '2026-11-05T15:20:00Z', text: '请找反例，帮我复习条件变量。' },
], 'a5');

const math = conversation('demo-math', '极限、导数与概率（虚构示例）', [
  { key: 'm1', time: '2026-11-03T13:00:00Z', text: '数学中的极限为什么能这样求？请解释原理。例如 \\(\\lim_{x \\to 0}\\frac{\\sin x}{x}=1\\)。' },
  { key: 'm2', parent: 'm1', role: 'assistant', time: '2026-11-03T13:01:00Z', text: [
    '## 极限的直观解释', '',
    '当 \\(x\\) 趋近于 0 时，\\(\\sin x\\) 与 \\(x\\) 的比值趋近于 1。可以用几何夹逼或泰勒展开来理解：', '',
    '\\[', '\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1', '\\]', '',
    '| 方法 | 关键思路 |', '|---|---|', '| 几何夹逼 | 比较三角形、扇形与三角形的面积 |', '| 泰勒展开 | \\(\\sin x = x - \\frac{x^3}{6} + o(x^3)\\) |', '',
    '![手绘风格示意图（虚构）](sandbox:/mnt/data/demo-diagram.png)',
  ].join('\n') },
  { key: 'm3', parent: 'm2', time: '2026-11-03T13:15:00Z', text: '请验证这个不等式的边界条件，并帮我找反例。' },
  { key: 'm4', parent: 'm3', role: 'assistant', time: '2026-11-03T13:16:00Z', text: [
    '先检查等号成立的条件，再分别代入边界值 \\(x=0\\) 与 \\(x=1\\)。', '',
    '| 边界 | 代入结果 | 是否成立 |', '|---|---|---|', '| \\(x=0\\) | 两边相等 | 成立 |', '| \\(x=1\\) | 左边小于右边 | 成立 |', '',
    '一个常见的反例来自忽略定义域：当分母为 0 时原式没有意义，因此结论必须附带定义域限制。',
  ].join('\n') },
  { key: 'm5', parent: 'm4', time: '2026-11-05T02:10:00Z', text: '请出一道数学题考我。' },
  { key: 'm6', parent: 'm5', role: 'assistant', time: '2026-11-05T02:11:00Z', text: '<LearningQuiz title="极限小测（离线仅展示题目，不评分）" questions={[{"question":"当 x 趋近于 0 时，tan x / x 的极限是多少？","options":[{"value":"A","label":"1"},{"value":"B","label":"0"}]}]} />' },
  { key: 'm7', parent: 'm6', time: '2026-11-09T14:20:00Z', text: '数学中数学中比较洛必达法则和泰勒展开的优缺点。' },
  { key: 'm8', parent: 'm7', role: 'assistant', time: '2026-11-09T14:21:00Z', text: [
    '| 方法 | 优点 | 缺点 |', '|---|---|---|', '| 洛必达法则 | 步骤固定，适合 \\(0/0\\) 或 \\(\\infty/\\infty\\) 型 | 需要验证适用条件，求导可能变复杂 |', '| 泰勒展开 | 能看出阶数和余项，适合估算 | 需要记住展开式，阶数选择依赖经验 |', '',
    '实际做题时可以先判断未定式类型，再选择更省步骤的方法。',
  ].join('\n') },
  { key: 'm9', parent: 'm8', time: '2026-11-12T15:30:00Z', text: '帮我复习上次学过的数学导数内容。' },
  { key: 'm10', parent: 'm9', role: 'assistant', time: '2026-11-12T15:31:00Z', text: '上次的重点是：导数定义、常见求导公式，以及用导数判断单调性。可以先从一道单调性判断题开始回忆。' },
], 'm10');

const life = conversation('demo-life', '英语学习、写作与生活安排（虚构示例）', [
  { key: 'l1', time: '2026-11-04T01:30:00Z', text: '英语六级听力怎么准备？给个学习计划。' },
  { key: 'l2', parent: 'l1', role: 'assistant', time: '2026-11-04T01:31:00Z', text: '可以把四周拆成三个阶段：前两周精听真题并整理生词，第三周做分题型训练，第四周按考试时间整套模考并复盘错题。每天 30–40 分钟即可，重点是持续。' },
  { key: 'l3', parent: 'l2', time: '2026-11-06T13:40:00Z', text: '帮我润色一下这封求职邮件。[下载草稿](sandbox:/mnt/data/draft.md)', metadata: { attachments: [
    { id: 'file-demo-draft', name: 'draft.md', mime_type: 'text/markdown', size: 118 },
    { id: 'file-demo-missing', name: '面试准备清单.pdf', mime_type: 'application/pdf' },
  ] } },
  { key: 'l4', parent: 'l3', role: 'assistant', time: '2026-11-06T13:41:00Z', text: '邮件整体结构清晰。建议把开头来意压缩成一句，把实习经历放到第二段并用具体结果说明，结尾给出可联系的时间。' },
  { key: 'l5', parent: 'l4', time: '2026-11-08T03:00:00Z', text: '最近总是失眠，有什么改善睡眠的建议？' },
  { key: 'l6', parent: 'l5', role: 'assistant', time: '2026-11-08T03:01:00Z', text: '可以先固定起床时间、睡前一小时减少屏幕使用，并记录一周的入睡时间。如果持续影响白天状态，建议咨询医生。' },
  { key: 'l7', parent: 'l6', time: '2026-11-11T12:10:00Z', text: '请对比两种背单词方法的优缺点。' },
  { key: 'l8', parent: 'l7', role: 'assistant', time: '2026-11-11T12:11:00Z', text: ['| 方法 | 优点 | 缺点 |', '|---|---|---|', '| 词根词缀 | 能串联同族词 | 对不规则词帮助有限 |', '| 间隔重复 | 记得牢，适合长期 | 需要坚持并按计划复习 |'].join('\n') },
  { key: 'l9', parent: 'l8', time: '2026-11-14T14:00:00Z', text: '继续' },
  { key: 'l10', parent: 'l9', role: 'assistant', time: '2026-11-14T14:01:00Z', text: '接下来可以挑 20 个高频词，先做一轮间隔重复，三天后再回顾。' },
], 'l10');

const png = makeDemoPng();
const files = {
  'export_manifest.json': {
    export_date: '2026-11-15T00:00:00Z',
    logical_files: { 'conversations.json': { files: ['conversations-000.json', 'conversations-001.json'] } },
  },
  'conversations-000.json': [math],
  'conversations-001.json': [algo, life],
  'conversation_asset_file_names.json': {
    'file-demo-diagram.dat': 'demo-diagram.png',
    'file-demo-notes.dat': 'thread-notes.md',
    'file-demo-draft.dat': 'draft.md',
  },
  'library_files.json': [
    { file_id: 'file-demo-diagram', file_name: 'demo-diagram.png', origination_thread_id: 'demo-math', origination_message_id: 'm2' },
    { file_id: 'file-demo-notes', file_name: 'thread-notes.md', origination_thread_id: 'demo-algo', origination_message_id: 'a1' },
    { file_id: 'file-demo-draft', file_name: 'draft.md', origination_thread_id: 'demo-life', origination_message_id: 'l3' },
  ],
  'file-demo-diagram.dat': png,
  'file-demo-notes.dat': '# 线程同步笔记（虚构示例）\n\n- 互斥锁保护临界区\n- 条件变量用于等待条件成立\n- 离开作用域时 lock_guard 自动解锁\n',
  'file-demo-draft.dat': '尊敬的招聘负责人：\n\n您好！我是一名计算机专业本科生，希望申请贵团队的暑期实习岗位。\n\n此致\n敬礼\n\n（本邮件为虚构演示内容）\n',
};
// Note: the notes file is referenced through a sandbox link in demo-algo a1.
algo.mapping.a1.message.content.parts = [algo.mapping.a1.message.content.parts[0] + '\n\n[下载线程笔记](sandbox:/mnt/data/thread-notes.md)'];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
for (const [name, content] of Object.entries(files)) {
  if (typeof content === 'string' || Buffer.isBuffer(content)) fs.writeFileSync(path.join(outDir, name), content);
  else fs.writeFileSync(path.join(outDir, name), JSON.stringify(content, null, 2) + '\n');
}
console.log(`Generated fictional demo export at ${outDir}`);
