// V2 AI analysis orchestration: list / preview / send / resume.
// Only the adapter module performs network I/O; list/preview never read API keys.

import { ANNUAL_VERSION, publishAnnual, sanitizeAnnual, validateAnnual } from './annual.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AiError, EXIT } from './errors.mjs';
import { loadAiContext, parseFilters, selectMessages, renderList } from './selection.mjs';
import { buildPlan, estimateTokens, buildSynthesisRequest, DEFAULT_LIMITS } from './plan.mjs';
import { buildBatchUserContent, PROMPT_VERSION } from './prompts.mjs';
import { sanitizeForTerminal } from './terminal.mjs';
import { normalizeBaseUrl, readKeyBinding, keyErrorText } from './url.mjs';
import { createChatAdapter } from './adapter.mjs';
import { validateBatchResult, validateSynthesisResult } from './validate.mjs';
import { sanitizeModelText } from './redact.mjs';
import { resolveAiOutput, resolveStateDir, stateDirForOutput } from './paths.mjs';
import { createStateStore, StateError, canReserve, reserve, settle, releaseReservation, round6, STATE_SCHEMA_VERSION } from './state.mjs';
import { buildReportModel, writeReportAtomic, computeSelectionMetrics, buildSynthesisMetrics, periodMapOf } from './report.mjs';
import { verifyObservations } from './evidence.mjs';

const POLICY_LINE = '数据政策与留存政策：政策未核实（本工具不代为核实服务商的数据留存、训练或隐私政策，请自行查阅服务商政策链接）';

function renderScopeLines(selection) {
  const map = new Map();
  for (const m of selection.messages) {
    const u = m.user;
    if (!map.has(u.conversationId)) map.set(u.conversationId, { code: u.convCode || '?', id: u.conversationId, dates: [], count: 0, refs: [] });
    const e = map.get(u.conversationId);
    e.count++; e.refs.push(m.ref);
    if (u.date) e.dates.push(u.date);
  }
  const lines = [];
  for (const e of map.values()) {
    const ds = e.dates.slice().sort();
    const range = ds.length ? ds[0] + '..' + ds[ds.length - 1] : '无有效日期';
    lines.push('已选会话：code:' + e.code + ' 日期范围 ' + range + '，选中 ' + e.count + ' 条（' + e.refs.join(', ') + '）');
  }
  return lines;
}

function synthesisMetricsLine(selection, context) {
  const sm = buildSynthesisMetrics(context, selection);
  const nz = o => Object.entries(o).filter(([, v]) => v).map(([k, v]) => k + '=' + v).join('、') || '无';
  return '综合轮将附带的最少选区统计：纳入 ' + sm.includedMessages + ' 条，涉及 ' + sm.selectedConversations + ' 段会话、' + sm.knownPeriods + ' 个相对时期' + (sm.hasUnknownPeriod ? '（含无有效时间）' : '') + '；规则领域 ' + nz(sm.ruleDomains) + '；规则目的 ' + nz(sm.rulePurposes) + '；不含绝对日期或真实标识。';
}

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}

export function fmtCost(cost) {
  if (!cost) return '费用未知';
  return `${cost.amount.toFixed(6)} ${cost.currency}`;
}

export function buildPreviewModel({ context, selection, options }) {
  const included = selection.includedMessages;
  let plan = null;
  if (included.length) plan = buildPlan({ context, selection, options });
  return { selection, plan, included };
}

export function renderPreviewText({ context, selection, plan, options, showCommandsHint = false }) {
  const c = selection.counts;
  const lines = [];
  lines.push('[预览] 仅在本机处理：未读取 API Key，未发起任何网络请求，未写出含正文的请求文件。');
  lines.push(`选区：总计 ${c.total} 条独立主线用户消息；匹配 ${c.matched} 条；用户排除 ${c.userExcluded} 条；选中 ${c.selected} 条；完全排除 ${c.excluded} 条；纳入发送 ${c.included} 条。`);
  if (selection.userExcluded.length) lines.push(`用户排除编号：${selection.userExcluded.join(', ')}`);
  if (selection.messages.length) lines.push(`选中编号：${selection.messages.map(m => `${m.ref}${m.status === 'excluded' ? '(完全排除)' : ''}`).join(', ')}`);
  if (selection.messages.length) lines.push(...renderScopeLines(selection));
  const exclReasons = selection.fragmentExcludedCounts || {};
  const reasonKeys = Object.keys(exclReasons);
  if (reasonKeys.length) lines.push(`片段排除计数：${reasonKeys.map(k => `${k}=${exclReasons[k]}`).join('，')}`);
  const messageReasons = {};
  for (const m of selection.excludedMessages) for (const r of m.reasons) messageReasons[r] = (messageReasons[r] || 0) + 1;
  if (Object.keys(messageReasons).length) lines.push(`完全排除原因：${Object.entries(messageReasons).map(([k, v]) => `${k}=${v}`).join('，')}`);
  lines.push(POLICY_LINE);
  if (!plan) {
    lines.push('没有可发送的脱敏片段（选区为空或全部被排除）；不会生成任何请求。');
    return lines.join('\n') + '\n';
  }
  if (selection.annual) {
    lines.push('年度 AI ' + selection.annual.year + ' · 仅一轮。排除只改变选摘，统计仍覆盖全年主线用户发言。');
    lines.push('将发送的全年汇总：'+JSON.stringify(selection.annual.metrics));
    lines.push('实际选摘 '+selection.messages.length+' 条，脱敏可能遗漏隐私。发送前请逐条核对，v B01 查看完整请求。');
    if(showCommandsHint)lines.push('输入 x U01 可排除选摘并重新预览，实际编号以列表为准。');
    if (showCommandsHint) for(const m of selection.messages) lines.push(m.ref+' '+JSON.stringify(m.fragments[0].text));
  } else if (includedCount(selection) > 0) lines.push(synthesisMetricsLine(selection, context));
  lines.push(`目标：${plan.endpoint}${plan.model === '(未指定)' ? '（尚未指定 --base-url / --model，仅预览）' : ''}`);
  lines.push(`模型：${plan.model}；输出上限字段：${plan.limitField}=${plan.maxOutputTokens}；提示词版本：${plan.promptVersion}；时区：${plan.timezone}`);
  lines.push(`批次：${plan.batches.length} 个（${plan.batches.map(b => `${b.batchId}: ${b.refs.length} 条编号, 估算输入 ${b.estInputTokens} tokens, 请求体 ${b.bodyBytes} bytes`).join('；')}）`);
  if (!selection.annual) lines.push(`综合轮：${plan.synthesis.available ? '已预留 1 次请求与相应 tokens' : '不可用（' + (plan.synthesis.reason || '预算不足') + '）'}`);
  lines.push(`预算：请求 ${plan.round1.requests}${plan.synthesis.available ? '+1' : ''}/${plan.maxRequests}；tokens 预留 ${plan.round1.reservedTokens}${plan.synthesis.available ? '+' + plan.synthesisReserve.reservedTokens : ''}/${plan.maxTotalTokens}；每批完整输入上限 ${plan.maxInputBytes} bytes；每次输出上限 ${plan.maxOutputTokens} tokens`);
  lines.push('token 估算方法：无匹配分词器，按 CJK 每字 1 token、其余每 4 字符 1 token，另加每条消息包装 4 token 与 3 token 基础开销；属于估算，实际可能有 ±30% 以上误差，实际发送以请求数、字节数、输出参数和本地累计预算共同约束。');
  if (selection.annual && plan.pricing.known) {
    lines.push('年度请求估算：'+fmtCost(plan.round1.costEstimate)+'（一次请求，重试另计，不代表账单上限）');
  } else if (plan.pricing.known) {
    lines.push(`费用估算上限：${fmtCost(plan.round1.costEstimate)}（批次）+ ${fmtCost(plan.synthesisReserve.costEstimate)}（综合预留）= ${fmtCost({ amount: plan.round1.costEstimate.amount + plan.synthesisReserve.costEstimate.amount, currency: plan.pricing.currency })}；公式 (输入估算×输入单价 + 最大输出×输出单价)/1000000；不是账单上限。`);
  } else {
    lines.push('费用：费用未知（未提供经核实的输入/输出每百万单价与币种；不显示为 0，不承诺账单上限）。');
  }
  if (plan.errors.length) for (const e of plan.errors) lines.push(`无法发送：${e.message}`);
  lines.push(`当次确认短语：${plan.confirmationPhrase}（仅在交互式终端发送时需原样输入；本预览未发送任何内容）`);
  if (showCommandsHint) lines.push('交互命令：v <U01|B01> 查看最终待发内容；x <U01> 排除消息并重算；r 重算；q 结束');
  return lines.join('\n') + '\n';
}

function includedCount(selection) { return selection.includedMessages ? selection.includedMessages.length : 0; }

export function renderPreviewView({ selection, plan, target }) {
  const t = String(target || '').trim().toUpperCase();
  if (/^B\d+$/.test(t)) {
    const batch = plan?.batches.find(b => b.batchId.toUpperCase() === t);
    if (!batch) return `未找到批次 ${t}`;
    return `批次 ${batch.batchId} 的完整待发请求体（已脱敏；不含密钥与认证头）：\n${batch.body}\n`;
  }
  if (/^U\d+(?:\.\d+)?$/.test(t)) {
    const ref = t.split('.')[0];
    const msg = selection.messages.find(m => m.ref === ref);
    if (!msg) return `未找到编号 ${ref}`;
    if (msg.status === 'excluded') return `${ref} 已完全排除（原因：${msg.reasons.join(', ')}）；不会发送任何文本。\n`;
    if (t.includes('.')) {
      const idx = Number(t.split('.')[1]);
      const frag = msg.fragments.find(f => f.index === idx);
      if (!frag) return `未找到片段 ${t}`;
      return `${t} 的最终待发文本（已脱敏）：\n${frag.text}\n`;
    }
    const parts = msg.fragments.map(f => `${ref}.${f.index}: ${f.text}`).join('\n');
    return `${ref} 的最终待发文本（已脱敏，共 ${msg.fragments.length} 个片段）：\n${parts}\n`;
  }
  return '未知查看目标；请使用 v U01 或 v B01。';
}

export async function runListMode({ source, archive, args, io }) {
  const filters = parseFilters(args);
  const context = loadAiContext({ source, archive });
  const selection = selectMessages(context, filters);
  io.write(renderList(context, selection));
  return EXIT.OK;
}

export async function runPreviewMode({ source, archive, args, options, io }) {
  const filters = parseFilters(args);
  const context = loadAiContext({ source, archive });
  let currentFilters = { ...filters, excludes: [...filters.excludes] };
  for (let turn = 0; turn < 50; turn++) {
    const selection = selectMessages(context, currentFilters);
    const { plan } = buildPreviewModel({ context, selection, options });
    io.write('\n' + renderPreviewText({ context, selection, plan, options, showCommandsHint: io.isTTY }));
    if (!io.isTTY) return EXIT.OK;
    const line = await io.readLine('\n[预览] 输入命令（v <U01|B01> / x <U01> / r / q，直接回车结束）> ');
    if (line == null || line === '' || line.toLowerCase() === 'q') return EXIT.OK;
    if (line.startsWith('v ')) { io.write(sanitizeForTerminal(renderPreviewView({ selection, plan, target: line.slice(2) }))); continue; }
    if (line.startsWith('x ')) {
      const token = line.slice(2).trim();
      const nextFilters = { ...currentFilters, excludes: [...currentFilters.excludes, token] };
      try { selectMessages(context, nextFilters); currentFilters = nextFilters; }
      catch (e) { io.write(`无法排除：${e.message}\n`); }
      continue;
    }
    if (line === 'r') continue;
    io.write('未知命令。可用：v <U01|B01>、x <U01>、r、q。\n');
  }
  return EXIT.OK;
}

export function previewDefaults(options = {}) {
  return {
    maxRequests: DEFAULT_LIMITS.maxRequests, maxInputBytes: DEFAULT_LIMITS.maxInputBytes,
    maxOutputTokens: DEFAULT_LIMITS.maxOutputTokens, maxTotalTokens: DEFAULT_LIMITS.maxTotalTokens,
    limitField: DEFAULT_LIMITS.limitField, ...options,
  };
}

// ---------------- send / resume ----------------

function sanitizeObservation(o, secrets) {
  return {
    kind: o.kind, support: [...o.support], counter: [...(o.counter || [])],
    claim: sanitizeModelText(o.claim, secrets),
    limits: sanitizeModelText(o.limits || '', secrets),
    suggestion: sanitizeModelText(o.suggestion || '', secrets),
  };
}
function sanitizeResult(result, secrets, kind) {
  if (kind==='annual') return sanitizeAnnual(result,secrets);
  if (kind === 'synthesis') return { observations: result.observations.map(o => sanitizeObservation(o, secrets)) };
  return {
    batchId: result.batchId,
    labels: result.labels.map(l => ({ ref: l.ref, domain: l.domain, purpose: l.purpose, reason: sanitizeModelText(l.reason, secrets) })),
    uncertain: [...result.uncertain],
    observations: result.observations.map(o => sanitizeObservation(o, secrets)),
  };
}

function stateOptions(plan, options, filters) {
  return {
    url: { root: plan.root, host: plan.host, path: plan.path, endpoint: plan.endpoint },
    model: plan.model, limitField: plan.limitField, maxRequests: plan.maxRequests, maxInputBytes: plan.maxInputBytes,
    maxOutputTokens: plan.maxOutputTokens, maxTotalTokens: plan.maxTotalTokens, timeoutMs: plan.timeoutMs,
    pricing: plan.pricing, maxCost: plan.maxCost, filters,
  };
}

function initialState({ context, plan, options, filters, paths, simulated, nowIso }) {
  return {
    schemaVersion: STATE_SCHEMA_VERSION, createdAt: nowIso, updatedAt: nowIso, status: 'running', simulated: !!simulated,
    sourceDir: paths.sourceDir, archiveDir: paths.archiveDir, outputDir: paths.output, stateDir: paths.stateDir,
    timezone: context.timezone, sourceFingerprint: context.sourceFingerprint, archiveFingerprint: context.archiveFingerprint,
    planHash: plan.planHash, promptVersion: plan.promptVersion,
    options: stateOptions(plan, options, filters),
    plan: {
      planHash: plan.planHash,
      batches: plan.batches.map(b => ({ batchId: b.batchId, refs: [...b.refs], bodySha256: b.bodySha256, bodyBytes: b.bodyBytes, estInputTokens: b.estInputTokens, reservedTokens: b.reservedTokens })),
      synthesisReserve: { reservedTokens: plan.synthesisReserve.reservedTokens, estInputTokens: plan.synthesisReserve.estInputTokens, maxOutputTokens: plan.synthesisReserve.maxOutputTokens },
    },
    batches: Object.fromEntries(plan.batches.map(b => [b.batchId, { status: 'pending', attempts: 0, retryUsed: 0, reservedTokens: 0, actualTokens: null, result: null, failureReason: null, attemptsLog: [] }])),
    synthesis: { status: 'not_started', attempts: 0, retryUsed: 0, reservedTokens: 0, actualTokens: null, result: null, failureReason: null, attemptsLog: [] },
    ledger: { requestsUsed: 0, tokensActual: 0, tokensOutstanding: 0, costReserved: 0 },
    published: false,
  };
}

function validateStoredState(state, plan) {
  const allowedAll = [...new Set(plan.batches.filter(b => state.batches[b.batchId]?.status === 'done').flatMap(b => b.refs))];
  for (const b of plan.batches) {
    const slot = state.batches[b.batchId];
    if (slot.status === 'done') {
      if (!slot.result) throw new StateError('状态文件中已完成的批次缺少结果');
      const v = plan.promptVersion===ANNUAL_VERSION ? validateAnnual(JSON.stringify(slot.result),b) : validateBatchResult(JSON.stringify(slot.result), { batchId: b.batchId, refs: b.refs });
      if (!v.ok) throw new StateError('状态文件中的批次结果未通过复核，可能已被篡改');
    }
  }
  if (state.synthesis.status === 'done') {
    if (!state.synthesis.result) throw new StateError('状态文件中综合轮缺少结果');
    const v = validateSynthesisResult(JSON.stringify(state.synthesis.result), { allowedRefs: allowedAll });
    if (!v.ok) throw new StateError('状态文件中的综合轮结果未通过复核，可能已被篡改');
  }
  const attempts = plan.batches.reduce((n, b) => n + state.batches[b.batchId].attempts, 0) + state.synthesis.attempts;
  if (state.ledger.requestsUsed < attempts) throw new StateError('状态文件账本与尝试次数不一致');
}

function sumKnownActual(slot) { return slot.attemptsLog.reduce((n, r) => n + (r.actualTokens ?? 0), 0); }

async function sendWithRetry({ kind, id, body, reservedTokens, costEstimate, validate, state, store, plan, adapter, endpoint, apiKey, secrets, sleep, io, shouldStop }) {
  const slotOf = () => (kind === 'batch' ? state.batches[id] : state.synthesis);
  for (let guard = 0; guard < 5; guard++) {
    if (typeof shouldStop === 'function' && shouldStop()) {
      const s0 = slotOf();
      if (s0.status === 'pending') { s0.failureReason = 'interrupted'; store.save(state); }
      return { status: 'stopped', failureReason: 'interrupted', stop: true };
    }
    const slot = slotOf();
    const budget = canReserve(plan, state.ledger, reservedTokens, costEstimate || 0);
    if (!budget.ok) {
      slot.status = 'failed'; slot.failureReason = 'budget_' + budget.reason; store.save(state);
      return { status: 'failed', failureReason: slot.failureReason, stop: true };
    }
    const cost = round6(costEstimate || 0);
    reserve(state.ledger, reservedTokens, cost);
    slot.status = 'in_flight'; slot.attempts += 1; slot.reservedTokens += reservedTokens;
    const rec = { attempt: slot.attempts, reservedTokens, actualTokens: null, costEstimate: cost, outcome: 'in_flight' };
    slot.attemptsLog.push(rec);
    store.save(state);
    const res = await adapter.complete({ endpoint, apiKey, body, batchId: kind === 'batch' ? id : 'SYN' });
    if (res.ok) {
      const v = validate(res.content);
      settle(state.ledger, reservedTokens, res.actualTokens);
      rec.actualTokens = res.actualTokens == null ? null : res.actualTokens;
      slot.actualTokens = sumKnownActual(slot);
      if (v.ok) {
        rec.outcome = 'ok';
        slot.status = 'done'; slot.result = sanitizeResult(v.result, secrets, plan.promptVersion===ANNUAL_VERSION?'annual':kind); slot.failureReason = null;
        store.save(state);
        return { status: 'done', stop: false };
      }
      rec.outcome = 'invalid_result';
      slot.status = 'failed'; slot.failureReason = 'invalid_result_' + v.reason;
      store.save(state);
      return { status: 'failed', failureReason: slot.failureReason, stop: true };
    }
    if (res.code === 'rate_limited') {
      rec.outcome = 'rate_limited';
      slot.retryUsed = (slot.retryUsed || 0) + 1;
      if (slot.retryUsed > 1) {
        slot.status = 'failed'; slot.failureReason = 'rate_limited'; store.save(state);
        return { status: 'failed', failureReason: 'rate_limited', stop: true };
      }
      slot.status = 'pending'; slot.failureReason = 'rate_limited_retrying'; store.save(state);
      io.write(`[重试] ${kind === 'batch' ? '批次 ' + id : '综合轮'} 收到 429，按有限退避重试一次（需重新检查额度）。\n`);
      await sleep(250);
      continue;
    }
    if (res.code === 'auth_failed') {
      releaseReservation(state.ledger, reservedTokens);
      rec.outcome = 'auth_failed'; rec.actualTokens = 0;
      slot.actualTokens = sumKnownActual(slot);
      slot.status = 'auth_failed'; slot.failureReason = 'auth_failed'; store.save(state);
      return { status: 'auth_failed', failureReason: 'auth_failed', stop: true };
    }
    if (res.billingUnknown) {
      rec.outcome = 'needs_reconciliation';
      slot.actualTokens = sumKnownActual(slot);
      slot.status = 'needs_reconciliation'; slot.failureReason = res.code; store.save(state);
      return { status: 'needs_reconciliation', failureReason: res.code, stop: true };
    }
    rec.outcome = 'failed';
    slot.actualTokens = sumKnownActual(slot);
    slot.status = 'failed'; slot.failureReason = res.code; store.save(state);
    return { status: 'failed', failureReason: res.code, stop: true };
  }
  return { status: 'failed', failureReason: 'retry_limit', stop: true };
}

async function dispatchPendingBatches(rt) {
  const { plan, state, store, adapter, endpoint, apiKey, secrets, sleep, io, shouldStop } = rt;
  for (const b of plan.batches) {
    const slot = state.batches[b.batchId];
    if (slot.status !== 'pending') continue;
    io.write(`[发送] 批次 ${b.batchId}（${b.refs.length} 条编号，预留 ${b.reservedTokens} tokens）...\n`);
    const r = await sendWithRetry({
      kind: 'batch', id: b.batchId, body: b.body, reservedTokens: b.reservedTokens, costEstimate: b.costEstimate ? b.costEstimate.amount : 0,
      validate: content => rt.selection.annual ? validateAnnual(content,b) : validateBatchResult(content, { batchId: b.batchId, refs: b.refs }),
      state, store, plan, adapter, endpoint, apiKey, secrets, sleep, io, shouldStop,
    });
    if (r.status === 'done') { io.write(`[完成] 批次 ${b.batchId} 已通过结构与证据前置校验。\n`); continue; }
    if (r.status === 'stopped') { io.write('[停止] 收到中断信号，停止派发后续批次。\n'); return true; }
    io.write(`[停止] 批次 ${b.batchId} 未完成：${r.failureReason}。\n`);
    return true;
  }
  return false;
}

function finalizeIncomplete(rt) {
  const { state, store, io } = rt;
  state.status = 'incomplete';
  store.save(state);
  io.writeErr(`发送未全部完成，状态已保存；已成功批次不会重发，待核对批次不会静默重发。\n恢复命令：node analyze-ai.mjs --resume ${state.stateDir} --send\n`);
}

async function finishAndPublish(rt) {
  const { plan, state, store, selection, context, outputDir, archiveDir, io, clock, simulated, secrets, adapter, endpoint, apiKey, sleep, shouldStop } = rt;
  if (typeof shouldStop === 'function' && shouldStop()) { finalizeIncomplete(rt); return EXIT.PARTIAL; }
  if (selection.annual) {
    if (state.batches.B01.status!=='done') {
      io.writeErr('年度请求未成功，未重发或生成增强版。请核对服务商记录后再决定是否新建任务。\n');
      return EXIT.PARTIAL;
    }
    publishAnnual(rt);
    state.published=true; state.status='completed'; store.save(state);
    io.write('年度 AI 增强版已保存：'+path.join(outputDir,'index.html')+'，另有 annual-ai.json 可在本地年报中载入。\n');
    return EXIT.OK;
  }
  if (state.synthesis.status === 'not_started') {
    const doneBatches = plan.batches.filter(b => state.batches[b.batchId].status === 'done');
    if (!doneBatches.length) {
      state.status = 'failed'; store.save(state);
      io.writeErr('错误：没有任何已核验的批次结果，无法生成报告。\n');
      return EXIT.PARTIAL;
    }
    const synthMetrics = buildSynthesisMetrics(context, selection);
    const messageByRef = new Map(selection.messages.map(m => [m.ref, m]));
    const evidenceCtx = { outputDir, archiveDir, messageByRef, periodMap: periodMapOf(selection) };
    const batchVisible = new Map(plan.batches.map(b => [b.batchId, new Map(b.items.map(it => [it.ref, it.text]))]));
    const candidates = doneBatches.map(b => {
      const res = state.batches[b.batchId].result;
      const verified = verifyObservations({ observations: res.observations, source: 'batch', allowedRefs: b.refs, ctx: evidenceCtx, visibleByRef: batchVisible.get(b.batchId) });
      return {
        batchId: b.batchId,
        labels: res.labels,
        uncertain: res.uncertain,
        observations: verified.observations.map(o => ({ kind: o.kind, claim: o.claim, support: o.support, counter: o.counter, limits: o.limits, suggestion: o.suggestion })),
      };
    });
    const allowedRefs = [...new Set(doneBatches.flatMap(b => b.refs))];
    const reserveCost = plan.synthesisReserve.costEstimate ? plan.synthesisReserve.costEstimate.amount : 0;
    const budget = canReserve(plan, state.ledger, plan.synthesisReserve.reservedTokens, reserveCost);
    const synthReq = budget.ok ? buildSynthesisRequest({ plan, metrics: synthMetrics, candidates, allowedRefs }) : null;
    if (!budget.ok) {
      state.synthesis.status = 'skipped'; state.synthesis.failureReason = 'budget_' + budget.reason; store.save(state);
      io.write(`[综合轮] 预算不足（${budget.reason}），跳过综合请求，将生成局部报告。\n`);
    } else if (!synthReq.ok) {
      io.write(`[综合轮] 无法生成综合请求（${synthReq.reason}），将生成局部报告。\n`);
      state.synthesis.status = 'skipped'; state.synthesis.failureReason = synthReq.reason; store.save(state);
    } else {
      {
        io.write(`\n[综合轮预览] 已核验批次 ${doneBatches.length} 个，允许编号 ${allowedRefs.length} 个；估算输入 ${synthReq.estInputTokens} tokens，最大输出 ${synthReq.maxOutputTokens}，请求体 ${synthReq.bodyBytes} bytes；费用估算 ${fmtCost(synthReq.costEstimate)}。\n`);
        io.write(`综合轮本地指标：纳入 ${synthMetrics.includedMessages} 条 / ${synthMetrics.selectedConversations} 段会话 / ${synthMetrics.knownPeriods} 个相对时期（不含绝对日期与真实标识）。\n`);
        io.write(POLICY_LINE + '\n');
        let confirmed = false;
        if (io.isTTY) {
          for (let t = 0; t < 10; t++) {
            if (typeof shouldStop === 'function' && shouldStop()) break;
            const line = await io.readLine(`综合轮需单独确认：输入 v 查看综合请求体；输入确认短语 "${synthReq.confirmationPhrase}" 发送；直接回车或其他内容取消（将生成局部报告）> `);
            if (line == null || line === '') break;
            if (line === 'v') { io.write('综合轮完整待发请求体（已脱敏）：\n' + synthReq.body + '\n'); continue; }
            if (line === synthReq.confirmationPhrase) { confirmed = true; break; }
            break;
          }
        }
        if (!confirmed) {
          if (typeof shouldStop === 'function' && shouldStop()) { finalizeIncomplete(rt); return EXIT.PARTIAL; }
          state.synthesis.status = 'skipped'; state.synthesis.failureReason = 'cancelled'; store.save(state);
          io.write('已取消综合轮：不发送综合请求，将生成标明范围的局部报告。\n');
        } else {
          const r = await sendWithRetry({
            kind: 'synthesis', id: 'SYN', body: synthReq.body, reservedTokens: synthReq.reservedTokens, costEstimate: synthReq.costEstimate ? synthReq.costEstimate.amount : 0,
            validate: content => validateSynthesisResult(content, { allowedRefs }),
            state, store, plan, adapter, endpoint, apiKey, secrets, sleep, io, shouldStop,
          });
          if (r.status === 'stopped') { finalizeIncomplete(rt); return EXIT.PARTIAL; }
          io.write(r.status === 'done' ? '[完成] 综合轮已通过校验。\n' : `[停止] 综合轮未完成：${r.failureReason}，将生成局部报告。\n`);
        }
      }
    }
  }
  if (typeof shouldStop === 'function' && shouldStop()) { finalizeIncomplete(rt); return EXIT.PARTIAL; }
  const generatedAt = new Date((clock && typeof clock.now === 'function' ? clock.now() : Date.now())).toISOString();
  const model = buildReportModel({ context, selection, plan, state, simulated, generatedAt, outputDir, archiveDir, promptVersion: plan.promptVersion });
  try {
    writeReportAtomic({ outputDir, model, selection, context, archiveDir, secrets });
  } catch (e) {
    state.status = 'failed'; store.save(state);
    throw e;
  }
  state.published = true;
  state.status = model.partial ? 'partial' : 'completed';
  store.save(state);
  io.write(`\n报告已发布：${outputDir}\n  index.html / report.md / summary.json / coverage.json\n`);
  io.write(`状态：${model.partial ? '局部报告（存在未处理、失败或未完成综合轮）' : '完整报告'}；请求 ${state.ledger.requestsUsed}/${plan.maxRequests}，tokens 已用/预扣 ${state.ledger.tokensActual}+${state.ledger.tokensOutstanding}。\n`);
  return model.partial ? EXIT.PARTIAL : EXIT.OK;
}

function defaultSleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function runtimeFor({ plan, state, store, selection, context, outputDir, archiveDir, io, deps, collectedSecrets, apiKey }) {
  return {
    plan, state, store, selection, context, outputDir, archiveDir, io,
    simulated: !!(deps && deps.simulated),
    adapter: createChatAdapter({ transport: deps.transport, fetchImpl: deps.fetchImpl, timeoutMs: plan.timeoutMs }),
    endpoint: plan.endpoint, apiKey, secrets: [apiKey],
    sleep: (deps.clock && deps.clock.sleep) || defaultSleep,
    clock: deps.clock || { now: () => Date.now() },
    shouldStop: deps.shouldStop,
    collectedSecrets,
  };
}

export async function runSendMode({ source, archive, args, options, output, io, env, deps, collectedSecrets }) {
  const filters = parseFilters(args);
  const paths = resolveAiOutput({ source, archive, output });
  if (filters.annualYear && path.isAbsolute(path.relative(paths.output,paths.archiveDir))) throw new AiError('年报输出和档案需在同一磁盘以支持原文回链','USAGE');
  const context = loadAiContext({ source: paths.sourceDir, archive: paths.archiveDir });
  const selection = selectMessages(context, filters);
  if (!selection.counts.included) {
    io.writeErr('错误：选区为空或脱敏后没有可发送内容，未发送任何请求。\n');
    return EXIT.CANCELLED;
  }
  const plan = buildPlan({ context, selection, options });
  io.write(renderPreviewText({ context, selection, plan, options, showCommandsHint: io.isTTY }));
  if (plan.errors.length) {
    io.writeErr('错误：' + plan.errors.map(e => e.message).join('；') + '\n');
    return EXIT.USAGE;
  }
  if (!io.isTTY) {
    io.writeErr('错误：发送需要在交互式终端输入当次确认短语；当前为非交互输入，未读取 Key，未发送任何请求。\n');
    return EXIT.CANCELLED;
  }
  let confirmed = false;
  for (let t = 0; t < 20; t++) {
    const line = await io.readLine(`发送前核对：输入 v <U01|B01> 查看最终待发内容；输入确认短语 "${plan.confirmationPhrase}" 发送；直接回车或输入其他内容取消 > `);
    if (line == null || line === '') break;
    if (line.startsWith('v ')) { io.write(renderPreviewView({ selection, plan, target: line.slice(2) })); continue; }
    if (selection.annual && line.startsWith('x ')) {
      const exclude=[...filters.excludes,line.slice(2).trim()].join(',');
      return runSendMode({source,archive,args:{...args,exclude},options,output,io,env,deps,collectedSecrets});
    }
    if (line === plan.confirmationPhrase) { confirmed = true; break; }
    break;
  }
  if (!confirmed) {
    io.write('已取消发送：未读取 API Key，未发送任何请求。\n');
    return EXIT.CANCELLED;
  }
  const binding = readKeyBinding(env, plan.root);
  if (!binding.ok) { io.writeErr('错误：' + keyErrorText(binding.reason) + '\n'); return EXIT.CANCELLED; }
  collectedSecrets.push(binding.key);
  const store = createStateStore(paths.stateDir);
  store.acquireLock();
  try {
    const nowIso = new Date((deps.clock && deps.clock.now ? deps.clock.now() : Date.now())).toISOString();
    const state = initialState({ context, plan, options, filters, paths, simulated: deps.simulated, nowIso });
    store.save(state);
    const rt = runtimeFor({ plan, state, store, selection, context, outputDir: paths.output, archiveDir: paths.archiveDir, io, deps, collectedSecrets, apiKey: binding.key });
    const stopped = await dispatchPendingBatches(rt);
    if (stopped) { finalizeIncomplete(rt); return EXIT.PARTIAL; }
    return await finishAndPublish(rt);
  } finally {
    store.releaseLock();
  }
}

export async function runResumeMode({ stateDir: stateArg, args, io, env, deps, collectedSecrets }) {
  const blocked = ['annual-year','output', 'list', 'preview', 'conversation', 'from', 'to', 'domain', 'purpose', 'exclude', 'all', 'limit-field',
    'max-requests', 'max-input-bytes', 'max-output-tokens', 'max-total-tokens', 'price-input', 'price-output', 'currency', 'max-cost', 'timeout-ms']
    .filter(k => args[k] !== undefined);
  if (blocked.length) {
    throw new AiError('恢复模式不接受更改范围、排除、预算、费用、模型或超时的参数：' + blocked.map(k => '--' + k).join('、') + '；如需变更请用新的输出目录重新发送', 'USAGE');
  }
  const stateDir = resolveStateDir(stateArg);
  const store = createStateStore(stateDir);
  if (!store.exists()) throw new StateError('状态目录缺少 state.json');
  store.acquireLock();
  try {
    const state = store.load();
    if (state.published || state.status === 'completed' || state.status === 'partial') throw new StateError('该状态已完成并发布，不会重复发送');
    if (fs.existsSync(state.outputDir)) throw new StateError('输出目录已存在，拒绝覆盖或重复发布');
    if (path.resolve(state.stateDir) !== stateDir || path.resolve(stateDirForOutput(state.outputDir)) !== stateDir) {
      throw new StateError('状态目录与记录的输出目录不对应，拒绝恢复');
    }
    const isInsideDir = (a, b) => { const rel = path.relative(b, a); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
    const realSource = fs.realpathSync.native(state.sourceDir);
    const realArchive = fs.realpathSync.native(state.archiveDir);
    const outAbs = path.resolve(state.outputDir);
    for (const protectedDir of [realSource, realArchive, stateDir]) {
      if (isInsideDir(outAbs, protectedDir) || isInsideDir(protectedDir, outAbs)) throw new StateError('输出目录与源、档案或状态目录重叠，拒绝恢复');
    }
    if (args.source !== undefined && path.resolve(args.source) !== state.sourceDir) throw new StateError('--source 与状态记录不一致');
    if (args.archive !== undefined && path.resolve(args.archive) !== state.archiveDir) throw new StateError('--archive 与状态记录不一致');
    const opt = state.options;
    const url = normalizeBaseUrl(opt.url.root);
    if (url.endpoint !== opt.url.endpoint) throw new StateError('状态中的服务地址不一致');
    if (args['base-url'] !== undefined && normalizeBaseUrl(args['base-url']).root !== url.root) throw new StateError('--base-url 与状态记录不一致');
    if (args.model !== undefined && args.model !== opt.model) throw new StateError('--model 与状态记录不一致');
    if (args['limit-field'] !== undefined && args['limit-field'] !== opt.limitField) throw new StateError('--limit-field 与状态记录不一致');
    for (const [flag, key] of [['max-requests', 'maxRequests'], ['max-input-bytes', 'maxInputBytes'], ['max-output-tokens', 'maxOutputTokens'], ['max-total-tokens', 'maxTotalTokens']]) {
      if (args[flag] !== undefined && Number(args[flag]) !== opt[key]) throw new StateError(`--${flag} 与状态记录不一致`);
    }
    const context = loadAiContext({ source: state.sourceDir, archive: state.archiveDir });
    if (context.sourceFingerprint !== state.sourceFingerprint || context.archiveFingerprint !== state.archiveFingerprint) {
      throw new StateError('源导出或档案已变化，拒绝恢复');
    }
    const stored = opt.filters || {};
    const filters = parseFilters({
      all: stored.all ? true : undefined,
      conversation: Array.isArray(stored.conversations) && stored.conversations.length ? stored.conversations.join(',') : undefined,
      'annual-year': stored.annualYear,
      from: stored.annualYear ? undefined : stored.from || undefined,
      to: stored.annualYear ? undefined : stored.to || undefined,
      domain: Array.isArray(stored.domains) && stored.domains.length ? stored.domains.join(',') : undefined,
      purpose: Array.isArray(stored.purposes) && stored.purposes.length ? stored.purposes.join(',') : undefined,
      exclude: Array.isArray(stored.excludes) && stored.excludes.length ? stored.excludes.join(',') : undefined,
    });
    const selection = selectMessages(context, filters);
    const planOptions = {
      url, model: opt.model, limitField: opt.limitField, maxRequests: opt.maxRequests, maxInputBytes: opt.maxInputBytes,
      maxOutputTokens: opt.maxOutputTokens, maxTotalTokens: opt.maxTotalTokens, timeoutMs: opt.timeoutMs,
      pricing: opt.pricing, maxCost: opt.maxCost,
    };
    const plan = buildPlan({ context, selection, options: planOptions });
    if (selection.annual && plan.errors.length) throw new StateError('年度计划超出限额');
    if (plan.planHash !== state.planHash || plan.planHash !== state.plan.planHash) throw new StateError('计划哈希与状态不一致，状态可能被篡改或配置已变化');
    if (plan.batches.length !== state.plan.batches.length) throw new StateError('批次数量与状态不一致');
    for (const b of plan.batches) {
      const pb = state.plan.batches.find(x => x.batchId === b.batchId);
      if (!pb || pb.bodySha256 !== b.bodySha256 || pb.bodyBytes !== b.bodyBytes || !state.batches[b.batchId]) throw new StateError('批次内容哈希与状态不一致');
    }
    validateStoredState(state, plan);
    let dirty = false;
    for (const b of plan.batches) {
      const slot = state.batches[b.batchId];
      if (slot.status === 'in_flight') {
        const last = slot.attemptsLog[slot.attemptsLog.length - 1];
        if (last && last.outcome === 'in_flight') last.outcome = 'interrupted';
        slot.status = 'needs_reconciliation'; slot.failureReason = 'interrupted'; dirty = true;
      }
    }
    if (state.synthesis.status === 'in_flight') {
      const last = state.synthesis.attemptsLog[state.synthesis.attemptsLog.length - 1];
      if (last && last.outcome === 'in_flight') last.outcome = 'interrupted';
      state.synthesis.status = 'needs_reconciliation'; state.synthesis.failureReason = 'interrupted'; dirty = true;
    }
    if (dirty) store.save(state);

    const done = plan.batches.filter(b => state.batches[b.batchId].status === 'done').map(b => b.batchId);
    const pending = plan.batches.filter(b => state.batches[b.batchId].status === 'pending').map(b => b.batchId);
    const held = plan.batches.filter(b => ['needs_reconciliation', 'failed', 'auth_failed'].includes(state.batches[b.batchId].status)).map(b => `${b.batchId}:${state.batches[b.batchId].status}`);
    const phrase = '确认-' + sha256(canonical({
      planHash: state.planHash, ledger: state.ledger,
      batches: Object.fromEntries(plan.batches.map(b => [b.batchId, { status: state.batches[b.batchId].status, attempts: state.batches[b.batchId].attempts }])),
      synthesis: state.synthesis.status,
    })).slice(0, 8).toUpperCase();
    io.write(`[恢复] 状态目录：${stateDir}\n目标：${plan.endpoint}；模型：${plan.model}；输出上限字段：${plan.limitField}=${plan.maxOutputTokens}；超时：${plan.timeoutMs} ms\n`);
    io.write('选区：' + selection.messages.map(m => m.ref).join(', ') + '\n');
    io.write(renderScopeLines(selection).join('\n') + '\n');
    io.write(`已成功批次：${done.join(', ') || '无'}；待发送批次：${pending.join(', ') || '无'}；不重发/待核对：${held.join(', ') || '无'}\n`);
    if(selection.annual && io.isTTY) io.write('年度请求与选摘：'+plan.batches[0].body+'\n');
    io.write('待发内容查看方式：确认前输入 v B01 或 v U01 可查看最终待发请求体/脱敏文本。\n');
    const remainingReq = Math.max(0, plan.maxRequests - state.ledger.requestsUsed);
    const remainingTok = Math.max(0, plan.maxTotalTokens - (state.ledger.tokensActual + state.ledger.tokensOutstanding));
    io.write(`已用请求 ${state.ledger.requestsUsed}/${plan.maxRequests}（剩余 ${remainingReq}）；tokens 实际 ${state.ledger.tokensActual} + 预扣未对账 ${state.ledger.tokensOutstanding} = ${state.ledger.tokensActual + state.ledger.tokensOutstanding}/${plan.maxTotalTokens}（剩余 ${remainingTok}）；待核对与预扣额度不会重置。\n`);
    if (plan.pricing.known) io.write(`费用估算：已预留上限 ${state.ledger.costReserved} ${plan.pricing.currency}（不是账单上限）。\n`);
    else io.write('费用：费用未知（未提供经核实的单价与币种，不当作 0，不承诺账单上限）。\n');
    io.write(POLICY_LINE + '\n');
    io.write(`恢复前需重新确认。确认短语：${phrase}\n`);
    if (!io.isTTY) { io.writeErr('错误：恢复需要交互式终端重新确认；未读取 Key，未发送任何请求。\n'); return EXIT.CANCELLED; }
    let confirmedResume = false;
    for (let t = 0; t < 10; t++) {
      const line = await io.readLine(`输入 v <B01|U01> 查看待发内容；输入确认短语 "${phrase}" 继续；直接回车或输入其他内容取消 > `);
      if (line == null || line === '') break;
      if (line.startsWith('v ')) { io.write(sanitizeForTerminal(renderPreviewView({ selection, plan, target: line.slice(2) }))); continue; }
      if (line === phrase) { confirmedResume = true; break; }
      break;
    }
    if (!confirmedResume) { io.write('已取消恢复：未读取 Key，未发送任何请求。\n'); return EXIT.CANCELLED; }
    const binding = readKeyBinding(env, url.root);
    if (!binding.ok) { io.writeErr('错误：' + keyErrorText(binding.reason) + '\n'); return EXIT.CANCELLED; }
    collectedSecrets.push(binding.key);
    const rt = runtimeFor({ plan, state, store, selection, context, outputDir: state.outputDir, archiveDir: state.archiveDir, io, deps, collectedSecrets, apiKey: binding.key });
    const stopped = await dispatchPendingBatches(rt);
    if (stopped) { finalizeIncomplete(rt); return EXIT.PARTIAL; }
    return await finishAndPublish(rt);
  } finally {
    store.releaseLock();
  }
}

export { estimateTokens, buildBatchUserContent, PROMPT_VERSION };
