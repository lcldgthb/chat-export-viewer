// Strict validation of model JSON results. Only predefined reason codes are returned;
// raw model text is never included in errors.

import { DOMAINS, PURPOSES } from '../insights/classify.mjs';

export const OBSERVATION_KINDS = ['frequency', 'topics', 'thinking', 'learning'];
export const MAX_BATCH_OBSERVATIONS = 5;
export const MAX_SYNTHESIS_OBSERVATIONS = 6;
const FORBIDDEN_CLAIM = /(人格障碍|抑郁症|焦虑症|双相情感障碍|精神分裂|心理诊断|诊断为|智商|智力评分|\bIQ\b|personality disorder|depress|anxiety disorder|diagnos)/i;

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const onlyKeys = (obj, allowed) => Object.keys(obj).every(k => allowed.includes(k));
const isStr = (v, max, { allowEmpty = false } = {}) => typeof v === 'string' && v.length <= max && (allowEmpty || v.trim().length > 0);
const isRefList = (v, refs, { nonEmpty }) => Array.isArray(v) && (!nonEmpty || v.length > 0) && v.length <= refs.length
  && v.every(x => typeof x === 'string' && refs.includes(x)) && new Set(v).size === v.length;

function parseObject(contentString) {
  if (typeof contentString !== 'string' || contentString.length > 200000) return null;
  let parsed;
  try { parsed = JSON.parse(contentString); } catch { return null; }
  return isObj(parsed) ? parsed : null;
}

function validateObservations(list, refs, maxCount) {
  if (!Array.isArray(list) || list.length > maxCount) return 'too_many_observations';
  const out = [];
  for (const o of list) {
    if (!isObj(o)) return 'schema';
    if (!onlyKeys(o, ['kind', 'claim', 'support', 'counter', 'limits', 'suggestion'])) return 'schema';
    if (!OBSERVATION_KINDS.includes(o.kind)) return 'enum';
    if (!isStr(o.claim, 300)) return 'length';
    if (o.limits !== undefined && !isStr(o.limits, 300, { allowEmpty: true })) return 'length';
    if (o.suggestion !== undefined && !isStr(o.suggestion, 300, { allowEmpty: true })) return 'length';
    if (!isRefList(o.support, refs, { nonEmpty: true })) return 'invalid_ref';
    const counter = o.counter === undefined ? [] : o.counter;
    if (!isRefList(counter, refs, { nonEmpty: false })) return 'invalid_ref';
    if (counter.some(r => o.support.includes(r))) return 'support_counter_overlap';
    if (FORBIDDEN_CLAIM.test(o.claim)) return 'forbidden_claim';
    out.push({
      kind: o.kind, claim: o.claim.trim(), support: [...o.support], counter: [...counter],
      limits: typeof o.limits === 'string' ? o.limits.trim() : '',
      suggestion: typeof o.suggestion === 'string' ? o.suggestion.trim() : '',
    });
  }
  return { observations: out };
}

export function validateBatchResult(contentString, { batchId, refs }) {
  const obj = parseObject(contentString);
  if (!obj) return { ok: false, reason: 'invalid_json' };
  if (!onlyKeys(obj, ['batchId', 'labels', 'uncertain', 'observations'])) return { ok: false, reason: 'schema' };
  if (obj.batchId !== batchId) return { ok: false, reason: 'batch_mismatch' };
  if (!Array.isArray(obj.labels) || !Array.isArray(obj.uncertain) || !Array.isArray(obj.observations)) return { ok: false, reason: 'schema' };
  if (obj.labels.length > refs.length) return { ok: false, reason: 'too_many_labels' };
  const labels = [];
  const seen = new Set();
  for (const l of obj.labels) {
    if (!isObj(l) || !onlyKeys(l, ['ref', 'domain', 'purpose', 'reason'])) return { ok: false, reason: 'schema' };
    if (typeof l.ref !== 'string' || !refs.includes(l.ref)) return { ok: false, reason: 'invalid_ref' };
    if (seen.has(l.ref)) return { ok: false, reason: 'duplicate_ref' };
    if (!DOMAINS.includes(l.domain) || !PURPOSES.includes(l.purpose)) return { ok: false, reason: 'enum' };
    if (!isStr(l.reason, 120)) return { ok: false, reason: 'length' };
    seen.add(l.ref);
    labels.push({ ref: l.ref, domain: l.domain, purpose: l.purpose, reason: l.reason.trim() });
  }
  const uncertain = [];
  const uncertainSeen = new Set();
  for (const u of obj.uncertain) {
    if (typeof u !== 'string' || !refs.includes(u)) return { ok: false, reason: 'invalid_ref' };
    if (uncertainSeen.has(u)) return { ok: false, reason: 'duplicate_ref' };
    if (seen.has(u)) return { ok: false, reason: 'label_uncertain_overlap' };
    uncertainSeen.add(u);
    uncertain.push(u);
  }
  if (seen.size + uncertainSeen.size !== refs.length || refs.some(r => !seen.has(r) && !uncertainSeen.has(r))) {
    return { ok: false, reason: 'coverage_mismatch' };
  }
  const obs = validateObservations(obj.observations, refs, MAX_BATCH_OBSERVATIONS);
  if (typeof obs === 'string') return { ok: false, reason: obs };
  return { ok: true, result: { batchId, labels, uncertain, observations: obs.observations } };
}

export function validateSynthesisResult(contentString, { allowedRefs }) {
  const obj = parseObject(contentString);
  if (!obj) return { ok: false, reason: 'invalid_json' };
  if (!onlyKeys(obj, ['observations']) || !Array.isArray(obj.observations)) return { ok: false, reason: 'schema' };
  const obs = validateObservations(obj.observations, allowedRefs, MAX_SYNTHESIS_OBSERVATIONS);
  if (typeof obs === 'string') return { ok: false, reason: obs };
  return { ok: true, result: { observations: obs.observations } };
}
