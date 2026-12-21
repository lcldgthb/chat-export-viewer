// Shared helpers for integration tests. Uses only fictional data and isolated temp directories.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export const repoRoot = fileURLToPath(new URL('../', import.meta.url));

export function tempRoot(prefix = 'lca-test-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function cleanEnv(extra = {}) {
  const allowed = /^(path|pathext|systemroot|windir|comspec|temp|tmp|tmpdir|lang|tz)$/i;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.test(key)));
  return { ...env, ...extra };
}

export function runCli(script, args, options = {}) {
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: options.cwd || repoRoot,
    env: cleanEnv(options.env),
    encoding: 'utf8',
    timeout: options.timeout || 120000,
  });
  return r;
}

export function runOk(script, args, options) {
  const r = runCli(script, args, options);
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${script} 失败 (${r.status})：\n${r.stderr}\n${r.stdout}`);
  return r;
}

export function runFail(script, args, options) {
  const r = runCli(script, args, options);
  if (r.error) throw r.error;
  if (!(Number.isInteger(r.status) && r.status > 0)) throw new Error(`${script} 本应失败但退出码为 ${r.status}：\n${r.stdout}`);
  return r;
}

/** Build a conversation mapping from a compact spec list. */
export function makeConv(id, specs, current, extra = {}) {
  const mapping = {};
  for (const spec of specs) {
    const role = spec.role || 'user';
    const contentType = spec.contentType || 'text';
    const parts = spec.parts || (spec.text != null ? [spec.text] : []);
    const message = {
      id: spec.messageId || `msg-${id}-${spec.key}`,
      author: { role },
      create_time: spec.time === undefined ? null : spec.time,
      content: { content_type: contentType, parts },
      metadata: spec.metadata || {},
    };
    mapping[spec.key] = { id: spec.key, parent: spec.parent ?? null, children: [], message };
    if (spec.parent && mapping[spec.parent]) mapping[spec.parent].children.push(spec.key);
  }
  const times = Object.values(mapping).map(n => n.message.create_time).filter(n => typeof n === 'number' && Number.isFinite(n) && n > 0);
  const createTime = extra.create_time !== undefined ? extra.create_time : (times.length ? Math.min(...times) : null);
  const updateTime = extra.update_time !== undefined ? extra.update_time : (times.length ? Math.max(...times) : null);
  return { id, conversation_id: id, title: extra.title || '虚构测试对话 ' + id, mapping, current_node: current, create_time: createTime, update_time: updateTime, ...extra.extraFields };
}

/** Same fixture as the handoff acceptance test (two conversations, second listed first). */
export function handoffFixture() {
  const rows = {
    u1: [null, '01T15:58', 'C++ 互斥锁为什么有效？请解释原理。'],
    a1: ['u1', '01T15:59', '请找反例，帮我复习。', 'assistant'],
    u2: ['a1', '01T16:02', '这段 C++ 编译报错，请帮我排查原因。'],
    u3: ['u2', '01T16:05', '继续'],
    u4: ['u3', '01T16:08', '请出一道 C++ 练习题考我。'],
    bx: ['a1', '01T16:09', '请找反例，帮我复习。'],
    v1: ['a1', '03T16:00', '数学中的极限为什么能这样求？请解释原理。'],
    v2: ['v1', '03T16:05', '请出一道数学题考我。'],
    v3: ['v2', null, '继续'],
  };
  function conversation(id, keys, current) {
    const mapping = {};
    for (const key of keys) {
      const [parent, time, text, role = 'user'] = rows[key];
      const ts = time ? Date.parse('2026-01-' + time + ':00Z') / 1000 : null;
      const message = { id: 'msg-' + key, author: { role }, create_time: ts, content: { content_type: 'text', parts: [text] }, metadata: {} };
      mapping[key] = { id: key, parent, children: [], message };
      if (parent) mapping[parent].children.push(key);
    }
    const times = Object.values(mapping).map(n => n.message.create_time).filter(Number.isFinite);
    return { id, conversation_id: id, title: '合成样例 ' + id, mapping, current_node: current, create_time: Math.min(...times), update_time: Math.max(...times) };
  }
  return [conversation('c-b', ['u1', 'a1', 'v1', 'v2', 'v3'], 'v3'), conversation('c-a', ['u1', 'a1', 'u2', 'u3', 'u4', 'bx'], 'u4')];
}

export function writeExport(dir, files) {
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    if (typeof content === 'string' || Buffer.isBuffer(content)) writeFileSync(join(dir, name), content);
    else writeFileSync(join(dir, name), JSON.stringify(content));
  }
}

export function buildFull(source, output, extraArgs = []) {
  runOk('build-archive.mjs', ['--source', source, '--output', output, '--analysis', '--timezone', 'Asia/Shanghai', ...extraArgs]);
  return JSON.parse(readFileSync(join(output, 'insights', 'summary.json'), 'utf8'));
}

export function buildPlain(source, output, extraArgs = []) {
  runOk('build-archive.mjs', ['--source', source, '--output', output, ...extraArgs]);
  return existsSync(join(output, 'validation.json')) ? JSON.parse(readFileSync(join(output, 'validation.json'), 'utf8')) : null;
}

export function stripGenerated(summary) {
  const copy = JSON.parse(JSON.stringify(summary));
  delete copy.generatedAt;
  return copy;
}

/** Manual recursive copy (fs.cpSync can abort on Windows with non-ASCII source paths). */
export function copyDir(src, dest) {
  mkdirSync(dest, { recursive: true });
  for (const e of readdirSync(src, { withFileTypes: true })) {
    const from = join(src, e.name), to = join(dest, e.name);
    if (e.isDirectory()) copyDir(from, to);
    else if (e.isFile()) copyFileSync(from, to);
  }
}
