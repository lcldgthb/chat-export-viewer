// AI output/state path safety: new output directory must not exist and must not overlap
// the source export, the verified archive or its private state directory.

import fs from 'node:fs';
import path from 'node:path';
import { AiError } from './errors.mjs';

const isWindows = process.platform === 'win32';
const norm = p => (isWindows ? p.toLowerCase() : p);
const isInside = (child, parent) => {
  const c = norm(child), p = norm(parent);
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
};
function lstatOrNull(p) { try { return fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } }
function assertNoLinks(p) {
  const resolved = path.resolve(p);
  const { root } = path.parse(resolved);
  let cur = root;
  for (const part of resolved.slice(root.length).split(path.sep).filter(Boolean)) {
    cur = path.join(cur, part);
    const st = lstatOrNull(cur);
    if (!st) break;
    if (st.isSymbolicLink()) throw new AiError('路径包含符号链接或目录联接，已拒绝', 'USAGE');
  }
}
function findExistingParent(p) {
  let cur = path.resolve(p);
  for (;;) {
    const st = lstatOrNull(cur);
    if (st) return st.isDirectory() && !st.isSymbolicLink() ? cur : null;
    const parent = path.dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}

export function stateDirForOutput(output) {
  return path.join(path.dirname(output), '.' + path.basename(output) + '.ai-state');
}

export function resolveAiOutput({ source, archive, output }) {
  if (!output) throw new AiError('缺少 --output <全新结果目录>', 'USAGE');
  const sourceDir = path.resolve(source);
  const archiveDir = path.resolve(archive);
  const out = path.resolve(output);
  const realSource = fs.realpathSync.native(sourceDir);
  const realArchive = fs.realpathSync.native(archiveDir);
  if (out === path.parse(out).root) throw new AiError('输出目录不能是磁盘根目录', 'USAGE');
  if (lstatOrNull(out)) throw new AiError('输出目录已存在，已拒绝覆盖；请换一个尚不存在的新目录', 'USAGE');
  assertNoLinks(path.dirname(out));
  const existingParent = findExistingParent(path.dirname(out));
  if (!existingParent) throw new AiError('输出目录的上级路径不是普通目录', 'USAGE');
  const realParent = fs.realpathSync.native(existingParent);
  const effectiveOut = path.resolve(realParent, path.relative(existingParent, out));
  for (const protectedDir of [realSource, realArchive]) {
    if (isInside(effectiveOut, protectedDir) || isInside(protectedDir, effectiveOut)) {
      throw new AiError('输出目录不能与导出源或档案目录相同、互相包含', 'USAGE');
    }
  }
  const stateDir = stateDirForOutput(effectiveOut);
  if (lstatOrNull(stateDir)) throw new AiError('该输出目录对应的私有状态目录已存在；请换一个新的输出目录', 'USAGE');
  return { sourceDir, archiveDir, output: effectiveOut, stateDir };
}

export function resolveStateDir(stateArg) {
  if (!stateArg) throw new AiError('缺少 --resume <状态目录>', 'USAGE');
  const stateDir = path.resolve(stateArg);
  const st = lstatOrNull(stateDir);
  if (!st) throw new AiError('状态目录不存在', 'USAGE');
  if (st.isSymbolicLink() || !st.isDirectory()) throw new AiError('状态路径不是普通目录', 'USAGE');
  return stateDir;
}
