// Private state directory: atomic writes, single-process lock, conservative budget ledger
// and strict shape validation for resume. Never stores API keys, auth headers, full requests
// or raw responses; only validated structured results and hashes.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AiError } from './errors.mjs';

const BATCH_STATUSES = ['pending', 'in_flight', 'done', 'failed', 'auth_failed', 'needs_reconciliation'];
const SYNTH_STATUSES = ['not_started', 'in_flight', 'done', 'failed', 'auth_failed', 'needs_reconciliation', 'skipped'];
const isInt = (n, min = 0) => Number.isInteger(n) && n >= min;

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

function validateStateShape(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new StateError('状态文件结构无效');
  if (state.schemaVersion !== 1) throw new StateError('状态文件版本不受支持');
  for (const key of ['sourceDir', 'archiveDir', 'outputDir', 'timezone', 'sourceFingerprint', 'archiveFingerprint', 'status', 'planHash']) {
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
  for (const id of ids) {
    const b = bs[id];
    if (!b || typeof b !== 'object' || !BATCH_STATUSES.includes(b.status)) throw new StateError('状态文件批次状态值无效');
    if (!isInt(b.attempts) || !isInt(b.retryUsed) || !isInt(b.reservedTokens) || !(b.actualTokens === null || isInt(b.actualTokens))) {
      throw new StateError('状态文件批次计数无效');
    }
  }
  for (const id of Object.keys(bs)) if (!ids.has(id)) throw new StateError('状态文件包含计划外的批次');
  const s = state.synthesis;
  if (!s || typeof s !== 'object' || !SYNTH_STATUSES.includes(s.status) || !isInt(s.attempts) || !isInt(s.reservedTokens) || !(s.actualTokens === null || isInt(s.actualTokens))) {
    throw new StateError('状态文件综合轮状态无效');
  }
  const l = state.ledger;
  if (!l || typeof l !== 'object' || !isInt(l.requestsUsed) || !isInt(l.tokensActual) || !isInt(l.tokensOutstanding) || typeof l.costReserved !== 'number' || l.costReserved < 0) {
    throw new StateError('状态文件账本无效');
  }
  if (l.requestsUsed < 0 || l.tokensOutstanding < 0) throw new StateError('状态文件账本为负');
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
  ledger.costReserved = Math.round((ledger.costReserved + (estimatedCost || 0)) * 1e6) / 1e6;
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
