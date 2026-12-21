// Private state directory: atomic writes, single-process lock, conservative budget ledger
// and strict shape/ledger validation for resume. Never stores API keys, auth headers, full
// requests or raw responses; only validated structured results, hashes and per-attempt records.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AiError } from './errors.mjs';

export const STATE_SCHEMA_VERSION = 2;
const BATCH_STATUSES = ['pending', 'in_flight', 'done', 'failed', 'auth_failed', 'needs_reconciliation'];
const SYNTH_STATUSES = ['not_started', 'in_flight', 'done', 'failed', 'auth_failed', 'needs_reconciliation', 'skipped'];
const ATTEMPT_OUTCOMES = ['ok', 'invalid_result', 'rate_limited', 'auth_failed', 'failed', 'needs_reconciliation', 'in_flight', 'interrupted'];
const isInt = (n, min = 0) => Number.isInteger(n) && n >= min;
export const round6 = n => Math.round((Number(n) || 0) * 1e6) / 1e6;

export class StateError extends AiError {
  constructor(message) { super(message, 'VALIDATION'); this.name = 'StateError'; }
}

export function createStateStore(stateDir) {
  let lockHeld = false;
  const stateFile = path.join(stateDir, 'state.json');
  const lockFile = path.join(stateDir, 'lock');
  return {
    stateDir,
    stateFile,
    lockFile,
    exists() { return fs.existsSync(stateFile); },
    acquireLock() {
      fs.mkdirSync(stateDir, { recursive: true });
      try {
        const fd = fs.openSync(lockFile, 'wx');
        fs.writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
        fs.closeSync(fd);
        lockHeld = true;
      } catch (e) {
        if (e.code === 'EEXIST') throw new StateError('状态目录正在被另一个发送进程使用（已存在 lock 文件），不会并发发送');
        throw e;
      }
    },
    releaseLock() {
      // Only removes a lock created by this store instance; never deletes another process's lock.
      if (!lockHeld) return;
      try { fs.unlinkSync(lockFile); } catch { /* ignore */ }
      lockHeld = false;
    },
    load() {
      let text;
      try { text = fs.readFileSync(stateFile, 'utf8'); } catch { throw new StateError('无法读取状态文件'); }
      let state;
      try { state = JSON.parse(text); } catch { throw new StateError('状态文件不是有效 JSON，可能已被篡改'); }
      validateStateShape(state);
      return state;
    },
    save(state) {
      fs.mkdirSync(stateDir, { recursive: true });
      state.updatedAt = new Date().toISOString();
      const tmp = path.join(stateDir, `state.json.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
      fs.renameSync(tmp, stateFile);
    },
  };
}

function validateSlot(slot, statuses, label) {
  if (!slot || typeof slot !== 'object' || Array.isArray(slot)) throw new StateError(`状态文件${label}无效`);
  if (!statuses.includes(slot.status)) throw new StateError(`状态文件${label}状态值无效`);
  if (!isInt(slot.attempts) || !isInt(slot.retryUsed) || !isInt(slot.reservedTokens) || !(slot.actualTokens === null || isInt(slot.actualTokens))) {
    throw new StateError(`状态文件${label}计数无效`);
  }
  if (!Array.isArray(slot.attemptsLog) || slot.attemptsLog.length !== slot.attempts) {
    throw new StateError(`状态文件${label}逐次尝试记录与尝试次数不一致`);
  }
  let reservedSum = 0, actualSum = 0, rateLimited = 0;
  slot.attemptsLog.forEach((rec, i) => {
    if (!rec || typeof rec !== 'object' || rec.attempt !== i + 1) throw new StateError(`状态文件${label}尝试记录序号无效`);
    if (!isInt(rec.reservedTokens, 1) || !(rec.actualTokens === null || isInt(rec.actualTokens)) || typeof rec.costEstimate !== 'number' || !Number.isFinite(rec.costEstimate) || rec.costEstimate < 0) {
      throw new StateError(`状态文件${label}尝试记录额度无效`);
    }
    if (!ATTEMPT_OUTCOMES.includes(rec.outcome)) throw new StateError(`状态文件${label}尝试结果无效`);
    reservedSum += rec.reservedTokens;
    actualSum += rec.actualTokens ?? 0;
    if (rec.outcome === 'rate_limited') rateLimited++;
  });
  if (reservedSum !== slot.reservedTokens) throw new StateError(`状态文件${label}预留 token 与逐次记录不一致`);
  if (actualSum !== (slot.actualTokens ?? 0)) throw new StateError(`状态文件${label}实际 token 与逐次记录不一致`);
  if (rateLimited !== slot.retryUsed) throw new StateError(`状态文件${label}重试计数与逐次记录不一致`);
  const last = slot.attemptsLog[slot.attemptsLog.length - 1];
  if (slot.status === 'pending') {
    if (!(slot.attempts === 0 || (last && last.outcome === 'rate_limited'))) throw new StateError(`状态文件${label}待发送状态与尝试记录矛盾`);
  } else if (slot.status === 'not_started' || slot.status === 'skipped') {
    if (slot.attempts !== 0) throw new StateError(`状态文件${label}未开始状态与尝试记录矛盾`);
  } else if (slot.status === 'in_flight') {
    if (!last || last.outcome !== 'in_flight') throw new StateError(`状态文件${label}进行中状态与尝试记录矛盾`);
  } else if (slot.status === 'done') {
    if (!last || last.outcome !== 'ok' || !slot.result) throw new StateError(`状态文件${label}完成状态与结果/尝试记录矛盾`);
  } else if (slot.status === 'failed') {
    if (!last || !['invalid_result', 'failed', 'rate_limited'].includes(last.outcome)) throw new StateError(`状态文件${label}失败状态与尝试记录矛盾`);
  } else if (slot.status === 'auth_failed') {
    if (!last || last.outcome !== 'auth_failed') throw new StateError(`状态文件${label}鉴权失败状态与尝试记录矛盾`);
  } else if (slot.status === 'needs_reconciliation') {
    if (!last || !['needs_reconciliation', 'interrupted'].includes(last.outcome)) throw new StateError(`状态文件${label}待核对状态与尝试记录矛盾`);
  }
  if (slot.status !== 'done' && slot.result != null) throw new StateError(`状态文件${label}包含不应存在的已核验结果`);
}

function validateStateShape(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new StateError('状态文件结构无效');
  if (state.schemaVersion !== STATE_SCHEMA_VERSION) throw new StateError('状态文件版本不兼容或不受支持，请用新的输出目录重新发送');
  for (const key of ['sourceDir', 'archiveDir', 'outputDir', 'stateDir', 'timezone', 'sourceFingerprint', 'archiveFingerprint', 'status', 'planHash']) {
    if (typeof state[key] !== 'string' || !state[key]) throw new StateError('状态文件缺少必要字段');
  }
  if (!['running', 'incomplete', 'completed', 'partial', 'failed'].includes(state.status)) throw new StateError('状态文件状态值无效');
  if (typeof state.published !== 'boolean' || typeof state.simulated !== 'boolean') throw new StateError('状态文件标志位无效');
  const o = state.options;
  if (!o || typeof o !== 'object' || !o.url || typeof o.url.root !== 'string' || typeof o.url.endpoint !== 'string'
    || typeof o.model !== 'string' || typeof o.limitField !== 'string' || !o.filters || typeof o.filters !== 'object') {
    throw new StateError('状态文件选项无效');
  }
  for (const key of ['maxRequests', 'maxInputBytes', 'maxOutputTokens', 'maxTotalTokens', 'timeoutMs']) {
    if (!isInt(o[key], 1)) throw new StateError('状态文件限额字段无效');
  }
  const p = state.plan;
  if (!p || typeof p !== 'object' || !Array.isArray(p.batches) || typeof p.planHash !== 'string' || !/^[0-9a-f]{64}$/.test(p.planHash)) {
    throw new StateError('状态文件计划无效');
  }
  const ids = new Set();
  for (const b of p.batches) {
    if (!b || typeof b !== 'object' || typeof b.batchId !== 'string' || ids.has(b.batchId)) throw new StateError('状态文件批次无效');
    if (!Array.isArray(b.refs) || !b.refs.every(r => typeof r === 'string')) throw new StateError('状态文件批次编号无效');
    if (typeof b.bodySha256 !== 'string' || !/^[0-9a-f]{64}$/.test(b.bodySha256)) throw new StateError('状态文件批次哈希无效');
    if (!isInt(b.bodyBytes, 1) || !isInt(b.estInputTokens, 1) || !isInt(b.reservedTokens, 1)) throw new StateError('状态文件批次额度无效');
    ids.add(b.batchId);
  }
  const bs = state.batches;
  if (!bs || typeof bs !== 'object' || Array.isArray(bs)) throw new StateError('状态文件批次状态无效');
  for (const id of ids) validateSlot(bs[id], BATCH_STATUSES, '批次');
  for (const id of Object.keys(bs)) if (!ids.has(id)) throw new StateError('状态文件包含计划外的批次');
  validateSlot(state.synthesis, SYNTH_STATUSES, '综合轮');

  const l = state.ledger;
  if (!l || typeof l !== 'object' || !isInt(l.requestsUsed) || !isInt(l.tokensActual) || !isInt(l.tokensOutstanding) || typeof l.costReserved !== 'number' || !Number.isFinite(l.costReserved) || l.costReserved < 0) {
    throw new StateError('状态文件账本无效');
  }
  const allRecords = [...Object.values(bs).flatMap(s => s.attemptsLog), ...state.synthesis.attemptsLog];
  let requests = 0, actual = 0, outstanding = 0, cost = 0;
  for (const rec of allRecords) {
    requests += 1;
    actual += rec.actualTokens ?? 0;
    if (rec.actualTokens === null && rec.outcome !== 'auth_failed') outstanding += rec.reservedTokens;
    cost += rec.costEstimate;
  }
  if (l.requestsUsed !== requests) throw new StateError('状态文件账本请求数与逐次尝试记录不一致');
  if (l.tokensActual !== actual) throw new StateError('状态文件账本已用 token 与逐次尝试记录不一致');
  if (l.tokensOutstanding !== outstanding) throw new StateError('状态文件账本预扣 token 与逐次尝试记录不一致');
  if (Math.abs(l.costReserved - round6(cost)) > 1e-9) throw new StateError('状态文件账本估算金额与逐次尝试记录不一致');
}

export function usedTokens(ledger) { return ledger.tokensActual + ledger.tokensOutstanding; }

export function canReserve(plan, ledger, reservedTokens, estimatedCost) {
  if (ledger.requestsUsed + 1 > plan.maxRequests) return { ok: false, reason: 'max_requests' };
  if (usedTokens(ledger) + reservedTokens > plan.maxTotalTokens) return { ok: false, reason: 'max_total_tokens' };
  if (plan.maxCost != null && plan.pricing.known && estimatedCost != null && ledger.costReserved + estimatedCost > plan.maxCost + 1e-9) return { ok: false, reason: 'max_cost' };
  return { ok: true, reason: null };
}

export function reserve(ledger, reservedTokens, estimatedCost = 0) {
  ledger.requestsUsed += 1;
  ledger.tokensOutstanding += reservedTokens;
  ledger.costReserved = round6(ledger.costReserved + (estimatedCost || 0));
}

/** Trusted usage reconciles the pre-reservation; without usage the reservation stays held. */
export function settle(ledger, reservedTokens, actualTokens) {
  if (actualTokens == null) return;
  ledger.tokensOutstanding = Math.max(0, ledger.tokensOutstanding - reservedTokens);
  ledger.tokensActual += actualTokens;
}

/** Auth failure is not billed; release the pre-reservation (request count stays consumed). */
export function releaseReservation(ledger, reservedTokens) {
  ledger.tokensOutstanding = Math.max(0, ledger.tokensOutstanding - reservedTokens);
}
