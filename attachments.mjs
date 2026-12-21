// Attachment store: maps exported attachment IDs / sandbox links to regular .dat files
// inside the export directory, copies them with integrity checks, and never trusts
// exported IDs or names as filesystem paths.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readJsonOptional } from './src/input.mjs';

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const knownText = new Set(['txt', 'md', 'py', 'cpp', 'cc', 'c', 'h', 'hpp', 'js', 'ts', 'java', 'yaml', 'yml', 'json', 'jsonl', 'csv', 'log', 'html', 'css', 'svg', 'xml']);
const IMAGE_TYPES = new Set(['png', 'jpg', 'webp', 'gif']);
// Types that a browser could execute or that can run active content; never auto-linked.
const ACTIVE_TYPES = new Set(['html', 'svg', 'xhtml', 'xml', 'js', 'mjs']);

export const isActiveAttachmentType = type => ACTIVE_TYPES.has(String(type || '').toLowerCase());
export const isImageAttachmentType = type => IMAGE_TYPES.has(String(type || '').toLowerCase());

function detect(data, name) {
  const h = data.subarray(0, Math.min(data.length, 8192));
  const ext = path.extname(name || '').slice(1).toLowerCase();
  if (h.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (h[0] === 255 && h[1] === 216 && h[2] === 255) return 'jpg';
  if (h.toString('ascii', 0, 4) === 'RIFF' && h.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (h.toString('ascii', 0, 4) === '%PDF') return 'pdf';
  if (h.toString('ascii', 0, 3) === 'GIF') return 'gif';
  if (h[0] === 127 && h.toString('ascii', 1, 4) === 'ELF') return 'elf';
  if (h.subarray(0, 8).equals(Buffer.from([208, 207, 17, 224, 161, 177, 26, 225]))) return ext === 'doc' ? 'doc' : 'ole';
  if (h[0] === 80 && h[1] === 75 && h[2] === 3 && h[3] === 4) {
    const ascii = data.toString('latin1');
    if (ascii.includes('word/document.xml')) return 'docx';
    if (ascii.includes('ppt/presentation.xml')) return 'pptx';
    if (ascii.includes('xl/workbook.xml')) return 'xlsx';
    if (ascii.includes('application/epub+zip')) return 'epub';
    return 'zip';
  }
  let text = h.toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (/^(?:<!doctype\s+html|<html\b)/i.test(text)) return 'html';
  if (/^(?:<\?xml[^>]*>\s*)?<svg\b/i.test(text)) return 'svg';
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(data);
    if (!data.includes(0)) return knownText.has(ext) ? ext : 'txt';
  } catch { /* unknown binary keeps dat */ }
  return 'dat';
}

const displayName = name => {
  const base = path.posix.basename(String(name || '').replace(/\\/g, '/'));
  return base.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200) || '未命名附件';
};

export function createAttachmentStore(sourceDir, { copyAssets = true } = {}) {
  const sourceReal = fs.realpathSync.native(sourceDir);
  let names = readJsonOptional(path.join(sourceDir, 'conversation_asset_file_names.json'));
  if (names == null) names = {};
  if (typeof names !== 'object' || Array.isArray(names)) throw new Error('conversation_asset_file_names.json 格式无效');
  let library = readJsonOptional(path.join(sourceDir, 'library_files.json'));
  if (library == null) library = [];
  if (!Array.isArray(library)) library = [];

  // Only top-level regular files (lstat semantics: symlinks are not files).
  const datFiles = new Map();
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    if (!entry.isFile() || entry.isSymbolicLink()) continue;
    if (entry.name.endsWith('.dat') && entry.name.length > 4) datFiles.set(entry.name.slice(0, -4), entry.name);
  }

  const nameOrig = new Map();
  for (const [k, v] of Object.entries(names)) {
    if (typeof v !== 'string' || !v) continue;
    const id = String(k).replace(/\.dat$/, '');
    if (datFiles.has(id)) nameOrig.set(id, displayName(v));
  }
  const byName = new Map();
  const addByName = (name, item) => {
    if (!byName.has(name)) byName.set(name, []);
    if (!byName.get(name).some(x => x.id === item.id)) byName.get(name).push(item);
  };
  for (const entry of library) {
    if (!entry || typeof entry !== 'object') continue;
    const id = String(entry.file_id || '').replace(/\.dat$/, '');
    if (!id || !datFiles.has(id)) continue;
    if (typeof entry.file_name === 'string' && entry.file_name && !nameOrig.has(id)) nameOrig.set(id, displayName(entry.file_name));
    if (typeof entry.file_name === 'string' && entry.file_name) addByName(entry.file_name, { id, thread: entry.origination_thread_id || null, msg: entry.origination_message_id || null });
  }
  for (const [id, name] of nameOrig) addByName(name, { id, thread: null, msg: null });

  const info = new Map();
  const usedAlias = new Map();
  const aliasFor = id => {
    if (/^[A-Za-z0-9_-]{1,64}$/.test(id)) return id;
    return 'asset-' + crypto.createHash('sha256').update(id).digest('hex').slice(0, 16);
  };

  const getInfo = id => {
    if (typeof id !== 'string' || !id) return null;
    if (info.has(id)) return info.get(id);
    const file = datFiles.get(id);
    if (!file) { info.set(id, null); return null; }
    const full = path.join(sourceDir, file);
    const st = fs.lstatSync(full);
    if (!st.isFile() || st.isSymbolicLink()) { info.set(id, null); return null; }
    const real = fs.realpathSync.native(full);
    const rel = path.relative(sourceReal, real);
    if (rel.startsWith('..') || path.isAbsolute(rel)) { info.set(id, null); return null; }
    const data = fs.readFileSync(full);
    const originalName = nameOrig.get(id) || file;
    const type = detect(data, originalName);
    let safeId = aliasFor(id);
    if (usedAlias.has(safeId) && usedAlias.get(safeId) !== id) safeId = 'asset-' + sha256(id).slice(0, 20);
    usedAlias.set(safeId, id);
    const record = { id, sourceFile: file, originalName, type, bytes: data.length, sha256: sha256(data), safeId };
    info.set(id, record);
    return record;
  };

  const assets = new Map(); // id -> entry or null
  const ensureAsset = (id, outputDir) => {
    if (typeof id !== 'string') return null;
    if (assets.has(id)) return assets.get(id);
    const record = getInfo(id);
    if (!record) { assets.set(id, null); return null; }
    const rel = `assets/media/${record.safeId}.${record.type}`;
    // Verification needs the same URLs and fingerprints but must never write to the archive.
    if (copyAssets) {
      const targetDir = path.join(outputDir, 'assets', 'media');
      fs.mkdirSync(targetDir, { recursive: true });
      const target = path.join(outputDir, rel);
      if (!fs.existsSync(target)) {
        // Independent copy (never a hard link): editing the archive cannot change the original export.
        fs.copyFileSync(path.join(sourceDir, record.sourceFile), target, fs.constants.COPYFILE_EXCL);
        const copied = sha256(fs.readFileSync(target));
        if (copied !== record.sha256) {
          try { fs.rmSync(target, { force: true }); } catch { /* ignore */ }
          throw new Error(`附件副本完整性校验失败：${record.safeId}`);
        }
      }
    }
    const entry = { ...record, publicPath: rel, urlPath: '../' + rel.split('/').map(encodeURIComponent).join('/') };
    assets.set(id, entry);
    return entry;
  };

  const resolveSandbox = (conversationId, nodeId, messageId, href) => {
    if (typeof href !== 'string') return null;
    let decoded = href;
    try { decoded = decodeURIComponent(href); } catch { /* keep raw */ }
    const base = path.posix.basename(decoded.replace(/^sandbox:/, '').replace(/\\/g, '/'));
    const candidates = (byName.get(base) || []).filter(x => datFiles.has(x.id));
    if (!candidates.length) return null;
    if (candidates.length === 1) return candidates[0].id;
    const byThread = candidates.filter(x => x.thread === conversationId);
    if (byThread.length === 1) return byThread[0].id;
    const byMsg = candidates.filter(x => x.msg === nodeId || x.msg === messageId);
    if (byMsg.length === 1) return byMsg[0].id;
    return null;
  };

  return { getInfo, ensureAsset, resolveSandbox, assets, byName, datFiles };
}
