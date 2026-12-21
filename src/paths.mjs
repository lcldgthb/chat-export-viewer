// Path safety, exclusive staging directories and atomic publish for archive output.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class PathError extends Error {}

const isWindows = process.platform === 'win32';
const norm = p => (isWindows ? p.toLowerCase() : p);
const isInside = (child, parent) => {
  const c = norm(child), p = norm(parent);
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
};

function lstatOrNull(p) {
  try { return fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

function realpathOrNull(p) {
  try { return fs.realpathSync.native(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

/** Verify that every existing path component below `root` is a real directory (no symlink/junction). */
function assertNoLinks(p) {
  const resolved = path.resolve(p);
  const { root } = path.parse(resolved);
  const parts = resolved.slice(root.length).split(path.sep).filter(Boolean);
  let cur = root;
  for (const part of parts) {
    cur = path.join(cur, part);
    const st = lstatOrNull(cur);
    if (!st) break;
    if (st.isSymbolicLink()) throw new PathError(`路径包含符号链接或目录联接，已拒绝：${cur}`);
  }
}

/**
 * Validate --source / --output before touching anything.
 * The output directory itself must not exist; input and output must not contain each other.
 */
export function resolveBuildPaths(sourceArg, outputArg) {
  if (!sourceArg) throw new PathError('缺少 --source <导出目录>');
  if (!outputArg) throw new PathError('缺少 --output <输出目录>');
  const source = path.resolve(sourceArg);
  const output = path.resolve(outputArg);
  const srcStat = lstatOrNull(source);
  if (!srcStat) throw new PathError(`输入目录不存在：${source}`);
  if (srcStat.isSymbolicLink()) throw new PathError(`输入目录不能是符号链接：${source}`);
  if (!srcStat.isDirectory()) throw new PathError(`输入路径不是目录：${source}`);
  const realSource = fs.realpathSync.native(source);
  if (isInside(output, realSource) || isInside(realSource, output)) {
    throw new PathError('输出目录不能与输入目录相同、位于输入目录内或包含输入目录');
  }
  const parsedOut = path.parse(output);
  if (output === parsedOut.root) throw new PathError('输出目录不能是磁盘根目录');
  if (isInside(realSource, output)) throw new PathError('输出目录不能包含输入目录');
  const outStat = lstatOrNull(output);
  if (outStat) throw new PathError(`输出目录已存在，已拒绝覆盖：${output}（请换一个尚不存在的新目录）`);
  // Check existing ancestors for symlinks/junctions and resolve real parent path.
  assertNoLinks(path.dirname(output));
  const existingParent = findExistingParent(output);
  if (!existingParent) throw new PathError(`输出目录的上级路径不是目录：${path.dirname(output)}`);
  const realParent = fs.realpathSync.native(existingParent);
  const relFromExisting = path.relative(existingParent, output);
  const effectiveOutput = path.resolve(realParent, relFromExisting);
  if (isInside(effectiveOutput, realSource) || isInside(realSource, effectiveOutput)) {
    throw new PathError('输出目录（解析链接后）与输入目录重叠，已拒绝');
  }
  return { source, realSource, output: effectiveOutput };
}

function findExistingParent(p) {
  let cur = path.resolve(p);
  while (true) {
    const st = lstatOrNull(cur);
    if (st) {
      if (st.isSymbolicLink() || !st.isDirectory()) return null;
      return cur;
    }
    const parent = path.dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}

/** Create an exclusive sibling staging directory; nothing is written into the final output path yet. */
export function createStaging(output) {
  const parent = path.dirname(output);
  fs.mkdirSync(parent, { recursive: true });
  const base = path.basename(output).replace(/[^\w.-]+/g, '_').slice(0, 40) || 'archive';
  for (let attempt = 0; attempt < 20; attempt++) {
    const staging = path.join(parent, `.${base}.staging-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
    try {
      fs.mkdirSync(staging);
      return staging;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  throw new PathError('无法创建临时生成目录');
}

export function cleanupStaging(staging) {
  if (!staging) return;
  try {
    const st = lstatOrNull(staging);
    if (st && st.isDirectory() && !st.isSymbolicLink()) fs.rmSync(staging, { recursive: true, force: true });
  } catch { /* best-effort cleanup of our own staging dir only */ }
}

/** Publish staging → output only if output is still absent. Never deletes or overwrites existing data. */
export function publishStaging(staging, output) {
  if (lstatOrNull(output)) throw new PathError(`输出目录在生成期间已被创建，已取消发布：${output}（临时结果已清理）`);
  try {
    fs.renameSync(staging, output);
  } catch (e) {
    throw new PathError(`无法发布输出目录：${e.code || e.message}`);
  }
}

export function resolveExistingOutput(outputArg) {
  if (!outputArg) throw new PathError('缺少 --output <档案目录>');
  const output = path.resolve(outputArg);
  const st = lstatOrNull(output);
  if (!st) throw new PathError(`档案目录不存在：${output}`);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new PathError(`档案路径不是普通目录：${output}`);
  return output;
}
