// V2 AI analysis orchestration: list / preview / send / resume.
// Only the adapter module performs network I/O; this file never reads API keys during list/preview.

import { AiError } from './errors.mjs';
import { loadAiContext, parseFilters, selectMessages, renderList } from './selection.mjs';
import { buildPlan, estimateTokens, DEFAULT_LIMITS } from './plan.mjs';
import { buildBatchUserContent } from './prompts.mjs';
import { sanitizeForTerminal } from './terminal.mjs';

export function fmtCost(cost) {
  if (!cost) return '费用未知';
  return `${cost.amount.toFixed(6)} ${cost.currency}`;
}

export function buildPreviewModel({ context, selection, options }) {
  const included = selection.includedMessages;
  let plan = null;
  if (included.length) {
    plan = buildPlan({ context, selection, options });
  }
  return { selection, plan, included };
}

export function renderPreviewText({ context, selection, plan, options, showCommandsHint = false }) {
  const c = selection.counts;
  const lines = [];
  lines.push('[预览] 仅在本机处理：未读取 API Key，未发起任何网络请求，未写出含正文的请求文件。');
  lines.push(`选区：总计 ${c.total} 条独立主线用户消息；匹配 ${c.matched} 条；用户排除 ${c.userExcluded} 条；选中 ${c.selected} 条；完全排除 ${c.excluded} 条；纳入发送 ${c.included} 条。`);
  if (selection.userExcluded.length) lines.push(`用户排除编号：${selection.userExcluded.join(', ')}`);
  if (selection.messages.length) {
    lines.push(`选中编号：${selection.messages.map(m => `${m.ref}${m.status === 'excluded' ? '(完全排除)' : ''}`).join(', ')}`);
  }
  const exclReasons = selection.fragmentExcludedCounts || {};
  const reasonKeys = Object.keys(exclReasons);
  if (reasonKeys.length) lines.push(`片段排除计数：${reasonKeys.map(k => `${k}=${exclReasons[k]}`).join('，')}`);
  const messageReasons = {};
  for (const m of selection.excludedMessages) for (const r of m.reasons) messageReasons[r] = (messageReasons[r] || 0) + 1;
  if (Object.keys(messageReasons).length) lines.push(`完全排除原因：${Object.entries(messageReasons).map(([k, v]) => `${k}=${v}`).join('，')}`);
  if (!plan) {
    lines.push('没有可发送的脱敏片段（选区为空或全部被排除）；不会生成任何请求。');
    return lines.join('\n') + '\n';
  }
  lines.push(`目标：${plan.endpoint}${plan.model === '(未指定)' ? '（尚未指定 --base-url / --model，仅预览）' : ''}`);
  lines.push(`模型：${plan.model}；输出上限字段：${plan.limitField}=${plan.maxOutputTokens}；提示词版本：${plan.promptVersion}；时区：${plan.timezone}`);
  lines.push(`批次：${plan.batches.length} 个（${plan.batches.map(b => `${b.batchId}: ${b.refs.length} 条编号, 估算输入 ${b.estInputTokens} tokens, 请求体 ${b.bodyBytes} bytes`).join('；')}）`);
  lines.push(`综合轮：${plan.synthesis.available ? '已预留 1 次请求与相应 tokens' : '不可用（' + (plan.synthesis.reason || '预算不足') + '）'}`);
  lines.push(`预算：请求 ${plan.round1.requests}${plan.synthesis.available ? '+1' : ''}/${plan.maxRequests}；tokens 预留 ${plan.round1.reservedTokens}${plan.synthesis.available ? '+' + plan.synthesisReserve.reservedTokens : ''}/${plan.maxTotalTokens}；每批完整输入上限 ${plan.maxInputBytes} bytes；每次输出上限 ${plan.maxOutputTokens} tokens`);
  lines.push('token 估算方法：无匹配分词器，按 CJK 每字 1 token、其余每 4 字符 1 token，另加每条消息包装 4 token 与 3 token 基础开销；属于估算，实际可能有 ±30% 以上误差，实际发送以请求数、字节数、输出参数和本地累计预算共同约束。');
  if (plan.pricing.known) {
    lines.push(`费用估算上限：${fmtCost(plan.round1.costEstimate)}（批次）+ ${fmtCost(plan.synthesisReserve.costEstimate)}（综合预留）= ${fmtCost({ amount: plan.round1.costEstimate.amount + plan.synthesisReserve.costEstimate.amount, currency: plan.pricing.currency })}；公式 (输入估算×输入单价 + 最大输出×输出单价)/1000000；不是账单上限。`);
  } else {
    lines.push('费用：费用未知（未提供经核实的输入/输出每百万单价与币种；不显示为 0，不承诺账单上限）。');
  }
  if (plan.errors.length) for (const e of plan.errors) lines.push(`无法发送：${e.message}`);
  lines.push(`当次确认短语：${plan.confirmationPhrase}（仅在交互式终端发送时需原样输入；本预览未发送任何内容）`);
  if (showCommandsHint) lines.push('交互命令：v <U01|B01> 查看最终待发内容；x <U01> 排除消息并重算；r 重算；q 结束');
  return lines.join('\n') + '\n';
}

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
  return 0;
}

export async function runPreviewMode({ source, archive, args, options, io }) {
  const filters = parseFilters(args);
  const context = loadAiContext({ source, archive });
  let currentFilters = { ...filters, excludes: [...filters.excludes] };
  for (let turn = 0; turn < 50; turn++) {
    const selection = selectMessages(context, currentFilters);
    const { plan } = buildPreviewModel({ context, selection, options });
    io.write('\n' + renderPreviewText({ context, selection, plan, options, showCommandsHint: io.isTTY }));
    if (!io.isTTY) return 0;
    const line = await io.readLine('\n[预览] 输入命令（v <U01|B01> / x <U01> / r / q，直接回车结束）> ');
    if (line == null || line === '' || line.toLowerCase() === 'q') return 0;
    if (line.startsWith('v ')) {
      io.write(sanitizeForTerminal(renderPreviewView({ selection, plan, target: line.slice(2) })));
      continue;
    }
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
  return 0;
}

export function previewDefaults(options = {}) {
  return {
    maxRequests: DEFAULT_LIMITS.maxRequests,
    maxInputBytes: DEFAULT_LIMITS.maxInputBytes,
    maxOutputTokens: DEFAULT_LIMITS.maxOutputTokens,
    maxTotalTokens: DEFAULT_LIMITS.maxTotalTokens,
    limitField: DEFAULT_LIMITS.limitField,
    ...options,
  };
}

export { estimateTokens, buildBatchUserContent };

// Implemented in phase B/C; kept as explicit stubs so no real request path exists before
// adapter, confirmation, budget and recovery checks are in place.
export async function runSendMode() {
  throw new AiError('发送入口尚未开放：服务适配、确认与预算检查完成后才会启用', 'USAGE');
}
export async function runResumeMode() {
  throw new AiError('恢复入口尚未开放：状态与预算检查完成后才会启用', 'USAGE');
}
