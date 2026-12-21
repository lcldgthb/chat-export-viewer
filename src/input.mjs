// Shared, read-only input loader for ChatGPT-style conversation exports.
// Supports: export_manifest.json → logical_files["conversations.json"].files,
// manifest export_files[].path, unmanifested conversations-*.json shards, or a single conversations.json.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class InputError extends Error {}

const stripBOM = text => (text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text);

export function readJsonFile(file, label) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch (e) { throw new InputError(`无法读取 ${label}：${e.code || e.message}`); }
  try { return JSON.parse(stripBOM(text)); }
  catch { throw new InputError(`无法解析 ${label}：不是有效的 JSON`); }
}

export function readJsonOptional(file) {
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink()) return undefined;
  } catch (e) { if (e.code === 'ENOENT') return undefined; throw e; }
  return readJsonFile(file, path.basename(file));
}

function isPlainFileName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 200 && name === path.basename(name) && !name.includes('/') && !name.includes('\\') && name !== '.' && name !== '..';
}

/** Only accept regular files whose real path stays inside the source directory. */
function assertRegularInside(sourceReal, file, label) {
  let st;
  try { st = fs.lstatSync(file); }
  catch { throw new InputError(`${label} 不存在：${path.basename(file)}`); }
  if (st.isSymbolicLink()) throw new InputError(`${label} 不能是符号链接：${path.basename(file)}`);
  if (!st.isFile()) throw new InputError(`${label} 不是普通文件：${path.basename(file)}`);
  const real = fs.realpathSync.native(file);
  const rel = path.relative(sourceReal, real);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new InputError(`${label} 超出导出目录：${path.basename(file)}`);
}

function shardNumber(name) {
  const m = /^conversations-(\d+)\.json$/i.exec(name);
  return m ? Number(m[1]) : 0;
}

function resolveShardNames(sourceDir, sourceReal) {
  const manifestFile = path.join(sourceDir, 'export_manifest.json');
  let manifestStat = null;
  try { manifestStat = fs.lstatSync(manifestFile); } catch { /* no manifest */ }
  const warnings = [];
  if (manifestStat) {
    if (manifestStat.isSymbolicLink() || !manifestStat.isFile()) throw new InputError('export_manifest.json 不是普通文件');
    const manifest = readJsonFile(manifestFile, 'export_manifest.json');
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new InputError('export_manifest.json 格式无效');
    const logical = manifest.logical_files?.['conversations.json']?.files;
    if (Array.isArray(logical) && logical.length) {
      const names = logical.map(name => {
        if (!isPlainFileName(name)) throw new InputError(`清单中的分片名不合法：${String(name).slice(0, 80)}`);
        assertRegularInside(sourceReal, path.join(sourceDir, name), '清单指定的分片');
        return name;
      });
      return { names, mode: 'manifest-logical', warnings };
    }
    if (Array.isArray(manifest.export_files) && manifest.export_files.length) {
      const names = [];
      for (const entry of manifest.export_files) {
        const p = typeof entry === 'string' ? entry : entry?.path;
        if (typeof p !== 'string') continue;
        const base = p.replace(/\\/g, '/').split('/').pop();
        if (!/^conversations(?:-\d+)?\.json$/i.test(base)) continue;
        if (!isPlainFileName(base)) throw new InputError('清单 export_files 中的分片名不合法');
        if (!names.includes(base)) names.push(base);
      }
      if (names.length) {
        names.sort((a, b) => shardNumber(a) - shardNumber(b) || a.localeCompare(b));
        for (const name of names) assertRegularInside(sourceReal, path.join(sourceDir, name), '清单 export_files 指定的分片');
        warnings.push('清单缺少 logical_files["conversations.json"]，已改用 export_files[].path');
        return { names, mode: 'manifest-export-files', warnings };
      }
    }
    warnings.push('export_manifest.json 中没有可用的 conversations 分片条目，已回退到目录扫描');
  }
  // No manifest (or manifest without conversation entries): scan top-level regular files.
  const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
  const regular = entries.filter(e => e.isFile() && !e.name.startsWith('.')).map(e => e.name);
  const single = regular.includes('conversations.json') ? ['conversations.json'] : [];
  const shards = regular.filter(n => /^conversations-\d+\.json$/.test(n)).sort((a, b) => shardNumber(a) - shardNumber(b) || a.localeCompare(b));
  if (single.length && shards.length) {
    throw new InputError('导出目录同时存在 conversations.json 和 conversations-*.json 分片，来源不明确，已拒绝自动选择');
  }
  if (shards.length) return { names: shards, mode: 'directory-shards', warnings };
  if (single.length) return { names: single, mode: 'single-file', warnings };
  throw new InputError('未找到 conversations.json 或 conversations-*.json（也不存在可用的 export_manifest.json 条目）');
}

/** Canonical JSON with sorted object keys, used only for equality checks. */
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}

/**
 * Load conversations from an extracted export directory.
 * Never writes to the source directory. No file contents are echoed in errors.
 */
export function loadExport(sourceArg) {
  if (!sourceArg) throw new InputError('缺少 --source <导出目录>');
  const sourceDir = path.resolve(sourceArg);
  let st;
  try { st = fs.statSync(sourceDir); } catch { throw new InputError(`导出目录不存在：${sourceDir}`); }
  if (!st.isDirectory()) throw new InputError(`导出路径不是目录：${sourceDir}`);
  const sourceReal = fs.realpathSync.native(sourceDir);
  const { names, mode, warnings } = resolveShardNames(sourceDir, sourceReal);
  const conversations = [];
  const seen = new Map();
  let duplicateConversations = 0;
  let syntheticIds = 0;
  names.forEach((name, fileIndex) => {
    const data = readJsonFile(path.join(sourceDir, name), name);
    if (!Array.isArray(data)) throw new InputError(`分片 ${name} 的内容不是会话数组`);
    data.forEach((conv, index) => {
      if (!conv || typeof conv !== 'object' || Array.isArray(conv)) throw new InputError(`分片 ${name} 第 ${index + 1} 项不是会话对象`);
      let id = conv.id ?? conv.conversation_id;
      if (typeof id !== 'string' || !id.trim()) {
        id = `conv-${crypto.createHash('sha256').update(`${name}#${index}`).digest('hex').slice(0, 12)}`;
        syntheticIds++;
        conv = { ...conv, id, __syntheticConversationId: true };
      }
      const fingerprint = canonical(conv);
      if (seen.has(id)) {
        if (seen.get(id).fingerprint === fingerprint) { duplicateConversations++; return; }
        throw new InputError(`会话 ID 冲突：${id} 在导出中出现了内容不同的重复记录`);
      }
      seen.set(id, { fingerprint, file: name });
      conversations.push(conv);
    });
  });
  if (!conversations.length) warnings.push('导出中没有会话（空集合）');
  return {
    conversations,
    info: {
      mode,
      files: names.slice(),
      duplicateConversations,
      syntheticIds,
      warnings,
    },
  };
}
