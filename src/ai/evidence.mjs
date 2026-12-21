// Local evidence verification: short verbatim quotes from approved redacted text,
// relative backlinks computed from the final output directory, and archive target checks.

import fs from 'node:fs';
import path from 'node:path';
import { containsPlaceholder, containsSensitiveSpan } from './redact.mjs';

const PH_SPLIT = /\[(?:图片已省略|代码已省略|[^\]]*已隐藏)\]/g;
const MULTI_DAY_RE = /(多日|多个日期|跨日|每天|每日|长期坚持|连续多天|不同日期|multi-?day|across (?:multiple )?days|every day|daily habit)/i;

function escapeRegExp(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function escapeAttr(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

export function relativeLink(outputDir, archiveDir, page, anchor) {
  const targetAbs = path.join(archiveDir, ...String(page).split('/'));
  const rel = path.relative(outputDir, targetAbs).split(path.sep).join('/');
  const encoded = rel.split('/').map(seg => (seg === '..' || seg === '.' ? seg : encodeURIComponent(seg))).join('/');
  return `${encoded}#${encodeURIComponent(anchor)}`;
}

export function validateArchiveTarget(archiveDir, page, anchor, nodeId) {
  let archiveReal;
  try { archiveReal = fs.realpathSync.native(archiveDir); } catch { return false; }
  const target = path.resolve(archiveDir, ...String(page).split('/'));
  const rel = path.relative(archiveReal, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return false;
  const html = fs.readFileSync(target, 'utf8');
  const tags = html.match(/<(?:section|div)\b[^>]*>/g) || [];
  const tag = tags.find(t => new RegExp(`\\sid="${escapeRegExp(anchor)}"(?=[\\s>])`).test(t));
  return !!tag && tag.includes(`data-node-id="${escapeAttr(nodeId)}"`);
}

/**
 * Pick a short contiguous quote (<= 80 code points) from approved redacted text, verbatim in raw.
 * When visibleText is given (per-batch evidence), only that batch's visible text may be quoted.
 */
export function pickQuote(message, visibleText) {
  if (!message || message.status !== 'included') return null;
  const raw = String(message.user.rawText || '');
  const sources = typeof visibleText === 'string' ? [visibleText] : message.fragments.map(f => f.text);
  for (const sourceText of sources) {
    const pieces = String(sourceText).split(PH_SPLIT).map(p => p.trim()).filter(Boolean);
    for (const piece of pieces) {
      if (containsPlaceholder(piece) || containsSensitiveSpan(piece)) continue;
      const clean = piece.replace(/^[>#*\-+\s]+/, '').trim();
      if (!clean) continue;
      const cp = Array.from(clean);
      const cands = [];
      if (cp.length <= 80) cands.push(clean);
      else {
        const sentence = clean.split(/(?<=[。！？!?；;])/)[0].trim();
        if (sentence) cands.push(sentence);
        cands.push(cp.slice(0, 80).join('').trim());
        for (const n of [60, 40, 20]) cands.push(cp.slice(0, n).join('').trim());
      }
      for (const c of cands) {
        if (!c || Array.from(c).length < 2 || Array.from(c).length > 80) continue;
        if (!raw.includes(c)) continue;
        if (typeof visibleText === 'string' && !visibleText.includes(c)) continue;
        if (containsPlaceholder(c) || containsSensitiveSpan(c)) continue;
        return c;
      }
    }
  }
  return null;
}

export function buildEvidence(ref, ctx, visibleText) {
  const msg = ctx.messageByRef.get(ref);
  if (!msg || msg.status !== 'included') return null;
  const quote = pickQuote(msg, visibleText);
  if (!quote) return null;
  const { page, anchor, nodeId, conversationId, date } = msg.user;
  if (!validateArchiveTarget(ctx.archiveDir, page, anchor, nodeId)) return null;
  const link = relativeLink(ctx.outputDir, ctx.archiveDir, page, anchor);
  const period = date ? (ctx.periodMap.get(date) || 'unknown') : 'unknown';
  return { ref, quote, conversationId, nodeId, page, anchor, date: date || null, period, link, role: 'user' };
}

/**
 * Attach locally verified evidence to model observations. Any observation whose support
 * evidence cannot be verified is dropped; unsupported multi-day claims are rejected.
 */
export function verifyObservations({ observations, source, allowedRefs, ctx, visibleByRef }) {
  const out = [];
  const rejected = [];
  const visibleFor = r => {
    if (!visibleByRef) return undefined;
    const text = visibleByRef.get(r);
    return typeof text === 'string' ? text : null;
  };
  for (const obs of observations || []) {
    if (!Array.isArray(obs.support) || !obs.support.length || obs.support.some(r => !allowedRefs.includes(r))) {
      rejected.push({ source, reason: 'invalid_ref' });
      continue;
    }
    const support = obs.support.map(r => {
      const visible = visibleFor(r);
      if (visible === null) return null;
      return buildEvidence(r, ctx, visible);
    });
    if (support.some(e => !e)) { rejected.push({ source, reason: 'evidence_missing' }); continue; }
    const counter = [];
    for (const r of obs.counter || []) {
      const visible = visibleFor(r);
      if (visible === null) continue;
      const e = buildEvidence(r, ctx, visible);
      if (e) counter.push(e);
    }
    if (MULTI_DAY_RE.test(obs.claim) || MULTI_DAY_RE.test(obs.suggestion || '')) {
      const convs = new Set(support.map(e => e.conversationId));
      const dates = new Set(support.map(e => e.date).filter(Boolean));
      if (convs.size < 2 || dates.size < 2) { rejected.push({ source, reason: 'multi_day_unsupported' }); continue; }
    }
    out.push({ ...obs, source, supportEvidence: support, counterEvidence: counter });
  }
  return { observations: out, rejected };
}
