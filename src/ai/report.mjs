// Offline AI report: local metrics, coverage, rule-vs-model comparison, verified observations,
// deterministic HTML/Markdown/JSON outputs, self-check and atomic publish.

import fs from 'node:fs';
import { guide, guideCss } from '../guide.mjs';
import path from 'node:path';
import { aggregate } from '../insights/aggregate.mjs';
import { DOMAINS, PURPOSES, DOMAIN_LABELS, PURPOSE_LABELS } from '../insights/classify.mjs';
import { escapeHTML } from '../../dil-render.mjs';
import { verifyObservations, relativeLink, validateArchiveTarget } from './evidence.mjs';
import { containsPlaceholder, containsSensitiveSpan } from './redact.mjs';
import { createStaging, cleanupStaging, publishStaging } from '../paths.mjs';
import { AiError } from './errors.mjs';

const KIND_LABELS = { frequency: '频率解读', topics: '主题分类', thinking: '思维方式', learning: '学习习惯' };
const STATUS_LABELS = { excluded: '完全排除', classified: '有效分类', pending: '待定', failed: '失败', unprocessed: '未处理' };
const EXIT_REASONS = {
  image_only: '仅图片或空消息', empty: '空消息', referential: '只有“继续”等指代', quoted_or_code_only: '仅引用、代码或转录',
  pasted_material: '长篇粘贴材料', sensitive_only: '脱敏后无有效文本', excluded_by_user_fragment: '用户排除了全部片段', no_valid_text: '无有效文本',
};
const PERIOD_LABEL = d => d || '无有效日期';

export function periodMapOf(selection) {
  const dates = [...new Set(selection.includedMessages.map(m => m.user.date).filter(Boolean))].sort();
  return new Map(dates.map((d, i) => [d, 'D' + (i + 1)]));
}

/**
 * Minimal, previewable selection metrics for the synthesis round.
 * Dates are replaced by relative periods (D1, D2, ...); no absolute dates, real IDs or titles.
 * Only periods that actually contain selected messages are listed (no zero-filled calendar).
 */
export function buildSynthesisMetrics(context, selection) {
  const included = selection.includedMessages;
  const pm = periodMapOf(selection);
  const periodOrder = [];
  const periodCounts = new Map();
  const periodConvs = new Map();
  const ruleDomainAll = Object.fromEntries(DOMAINS.map(d => [d, 0]));
  const rulePurposeAll = Object.fromEntries(PURPOSES.map(p => [p, 0]));
  for (const m of included) {
    const period = m.user.date ? (pm.get(m.user.date) || 'unknown') : 'unknown';
    if (!periodCounts.has(period)) {
      periodCounts.set(period, 0);
      periodConvs.set(period, new Set());
      periodOrder.push(period);
    }
    periodCounts.set(period, periodCounts.get(period) + 1);
    periodConvs.get(period).add(m.user.conversationId);
    const label = context.ruleLabelOf(m.user);
    ruleDomainAll[label.domain]++;
    rulePurposeAll[label.purpose]++;
  }
  periodOrder.sort((a, b) => (a === 'unknown' ? 1 : b === 'unknown' ? -1 : Number(a.slice(1)) - Number(b.slice(1))));
  const periods = periodOrder.map(period => ({ period, messages: periodCounts.get(period), conversations: periodConvs.get(period).size }));
  const nonzero = obj => Object.fromEntries(Object.entries(obj).filter(([, v]) => v > 0));
  return {
    includedMessages: included.length,
    selectedConversations: new Set(included.map(m => m.user.conversationId)).size,
    knownPeriods: pm.size,
    hasUnknownPeriod: periodOrder.includes('unknown'),
    periods,
    ruleDomains: nonzero(ruleDomainAll),
    rulePurposes: nonzero(rulePurposeAll),
  };
}

export function computeSelectionMetrics(context, selection) {
  const included = selection.includedMessages;
  const users = included.map(m => ({ ...m.user }));
  const convIds = new Set(included.map(m => m.user.conversationId));
  const convSummaries = context.normalized.conversations.filter(c => convIds.has(c.id));
  const agg = aggregate({ users, conversations: convSummaries });
  const ruleDomains = Object.fromEntries(DOMAINS.map(d => [d, 0]));
  const rulePurposes = Object.fromEntries(PURPOSES.map(p => [p, 0]));
  for (const m of included) {
    const label = context.ruleLabelOf(m.user);
    ruleDomains[label.domain]++;
    rulePurposes[label.purpose]++;
  }
  return {
    metrics: {
      range: agg.range, daily: agg.daily, weekly: agg.weekly, monthly: agg.monthly,
      hours: agg.hours, weekdays: agg.weekdays, participation: agg.participation,
      conversationCreation: agg.conversationCreation, totals: agg.totals,
    },
    ruleDomains, rulePurposes,
  };
}

export function computeCoverage({ context, selection, plan, state, outputDir, archiveDir }) {
  const periodMap = periodMapOf(selection);
  const entries = [];
  for (const msg of selection.messages) {
    const u = msg.user;
    const rule = context.ruleLabelOf(u);
    const period = u.date ? (periodMap.get(u.date) || 'unknown') : 'unknown';
    const base = {
      ref: msg.ref, conversationId: u.conversationId, nodeId: u.nodeId, page: u.page, anchor: u.anchor,
      date: u.date || null, period, rule: { domain: rule.domain, purpose: rule.purpose, domainRule: rule.domainRule, purposeRule: rule.purposeRule },
      link: null, model: null, batches: [], fragments: { included: msg.fragments ? msg.fragments.length : 0, excluded: msg.excludedFragments ? msg.excludedFragments.length : 0 },
    };
    if (msg.status === 'excluded') {
      entries.push({ ...base, status: 'excluded', reasons: msg.reasons.slice() });
      continue;
    }
    base.link = relativeLink(outputDir, archiveDir, u.page, u.anchor);
    const batches = plan ? plan.batches.filter(b => b.refs.includes(msg.ref)) : [];
    const batchIds = batches.map(b => b.batchId);
    const statuses = batchIds.map(id => state?.batches?.[id]?.status || 'pending');
    let status = 'unprocessed';
    let reasons = [];
    if (statuses.some(s => ['failed', 'auth_failed', 'needs_reconciliation'].includes(s))) {
      status = 'failed';
      reasons = statuses.filter(s => ['failed', 'auth_failed', 'needs_reconciliation'].includes(s)).map(s => 'batch_' + s);
    } else if (batchIds.length && statuses.every(s => s === 'done')) {
      const labels = [];
      let uncertain = false;
      for (const id of batchIds) {
        const res = state.batches[id].result;
        if (!res) continue;
        if (res.uncertain.includes(msg.ref)) uncertain = true;
        const l = res.labels.find(x => x.ref === msg.ref);
        if (l) labels.push(l);
      }
      if (uncertain) { status = 'pending'; reasons = ['model_uncertain']; }
      else if (!labels.length) { status = 'failed'; reasons = ['missing_label']; }
      else if (labels.length > 1 && labels.some(l => l.domain !== labels[0].domain || l.purpose !== labels[0].purpose)) {
        status = 'pending'; reasons = ['split_conflict'];
      } else {
        status = 'classified';
        base.model = { domain: labels[0].domain, purpose: labels[0].purpose, reason: labels[0].reason };
      }
    } else {
      status = 'unprocessed';
      reasons = batchIds.length ? ['batch_not_finished'] : ['not_planned'];
    }
    entries.push({ ...base, status, reasons, batches: batchIds });
  }
  const count = s => entries.filter(e => e.status === s).length;
  const totals = {
    total: context.users.length,
    selected: entries.length,
    excluded: count('excluded'),
    classified: count('classified'),
    pending: count('pending'),
    failed: count('failed'),
    unprocessed: count('unprocessed'),
  };
  totals.equationHolds = totals.selected === totals.excluded + totals.classified + totals.pending + totals.failed + totals.unprocessed;
  const exclusionReasons = {};
  for (const e of entries) if (e.status === 'excluded') for (const r of e.reasons) exclusionReasons[r] = (exclusionReasons[r] || 0) + 1;
  return {
    schemaVersion: 1,
    totals,
    exclusionReasons,
    fragmentExclusionReasons: selection.fragmentExcludedCounts || {},
    userExcluded: selection.userExcluded || [],
    messages: entries,
  };
}

export function buildReportModel({ context, selection, plan, state, simulated, generatedAt, outputDir, archiveDir, promptVersion }) {
  const periodMap = periodMapOf(selection);
  const messageByRef = new Map(selection.messages.map(m => [m.ref, m]));
  const evidenceCtx = { outputDir, archiveDir, messageByRef, periodMap };
  const { metrics, ruleDomains, rulePurposes } = computeSelectionMetrics(context, selection);
  const coverage = computeCoverage({ context, selection, plan, state, outputDir, archiveDir });

  const observations = [];
  const rejected = [];
  const batchVisible = new Map((plan ? plan.batches : []).map(b => [b.batchId, new Map(b.items.map(it => [it.ref, it.text]))]));
  const doneBatches = plan ? plan.batches.filter(b => state.batches[b.batchId]?.status === 'done' && state.batches[b.batchId].result) : [];
  for (const b of doneBatches) {
    const res = verifyObservations({ observations: state.batches[b.batchId].result.observations, source: 'batch', allowedRefs: b.refs, ctx: evidenceCtx, visibleByRef: batchVisible.get(b.batchId) });
    for (const o of res.observations) observations.push({ ...o, batchId: b.batchId });
    rejected.push(...res.rejected);
  }
  const allowedRefs = [...new Set(doneBatches.flatMap(b => b.refs))];
  if (state.synthesis?.status === 'done' && state.synthesis.result) {
    const res = verifyObservations({ observations: state.synthesis.result.observations, source: 'synthesis', allowedRefs, ctx: evidenceCtx });
    observations.push(...res.observations);
    rejected.push(...res.rejected);
  }

  const modelDomains = Object.fromEntries(DOMAINS.map(d => [d, 0]));
  const modelPurposes = Object.fromEntries(PURPOSES.map(p => [p, 0]));
  const disagreements = [];
  const pendingRefs = [], failedRefs = [], unprocessedRefs = [];
  for (const e of coverage.messages) {
    if (e.model) {
      modelDomains[e.model.domain]++;
      modelPurposes[e.model.purpose]++;
      if (e.model.domain !== e.rule.domain || e.model.purpose !== e.rule.purpose) disagreements.push(e);
    }
    if (e.status === 'pending') pendingRefs.push(e.ref);
    if (e.status === 'failed') failedRefs.push(e.ref);
    if (e.status === 'unprocessed') unprocessedRefs.push(e.ref);
  }
  const suggestions = [];
  for (const o of observations) {
    if (o.suggestion && !suggestions.some(s => s.text === o.suggestion)) suggestions.push({ text: o.suggestion, refs: o.supportEvidence.map(e => e.ref), kind: o.kind });
  }
  const cappedSuggestions = suggestions.slice(0, 5);

  const synthStatus = state.synthesis?.status || 'not_started';
  const partialReasons = [];
  if (coverage.totals.failed) partialReasons.push(`有 ${coverage.totals.failed} 条消息所在批次失败或待核对`);
  if (coverage.totals.unprocessed) partialReasons.push(`有 ${coverage.totals.unprocessed} 条消息尚未处理`);
  if (coverage.totals.pending) partialReasons.push(`有 ${coverage.totals.pending} 条消息为待定`);
  if (synthStatus !== 'done') partialReasons.push(`未完成综合轮（状态：${synthStatus}${state.synthesis?.failureReason ? '，' + state.synthesis.failureReason : ''}）`);
  const partial = partialReasons.length > 0;

  const rejectedCounts = {};
  for (const r of rejected) rejectedCounts[r.reason] = (rejectedCounts[r.reason] || 0) + 1;

  const model = {
    schemaVersion: 1,
    kind: 'localchatarchive-ai-analysis',
    simulated: !!simulated,
    generatedAt,
    promptVersion,
    timezone: context.timezone,
    model: { name: plan ? plan.model : '(未指定)', endpointHost: plan ? plan.host : '', endpointPath: plan ? plan.path : '' },
    planHash: state.planHash,
    sourceFingerprint: context.sourceFingerprint,
    archiveFingerprint: context.archiveFingerprint,
    partial,
    partialReasons,
    filters: selection.filters,
    coverage,
    metrics,
    rule: { domains: ruleDomains, purposes: rulePurposes },
    modelSummary: { domains: modelDomains, purposes: modelPurposes, pendingRefs, failedRefs, unprocessedRefs, disagreements: disagreements.map(e => ({ ref: e.ref, rule: { domain: e.rule.domain, purpose: e.rule.purpose }, model: e.model, link: e.link })) },
    observations,
    rejectedObservations: { count: rejected.length, reasons: rejectedCounts },
    suggestions: cappedSuggestions,
    synthesis: { status: synthStatus, failureReason: state.synthesis?.failureReason || null },
    usage: {
      requestsUsed: state.ledger.requestsUsed, maxRequests: plan ? plan.maxRequests : null,
      tokensActual: state.ledger.tokensActual, tokensOutstanding: state.ledger.tokensOutstanding,
      tokensUsed: state.ledger.tokensActual + state.ledger.tokensOutstanding, maxTotalTokens: plan ? plan.maxTotalTokens : null,
      costReserved: state.ledger.costReserved, maxCost: plan ? plan.maxCost : null,
      pricingKnown: !!(plan && plan.pricing.known), currency: plan && plan.pricing.known ? plan.pricing.currency : null,
    },
    limitations: [
      'AI 输出是模型解读，不是事实或诊断；本报告只分析选区内脱敏后的用户发言。',
      '证据可定位到原话，但定位成功不代表推论成立；每项观察都列出支持、反例范围与局限。',
      '聊天记录更容易留下求助场景，存在选择偏差；未选中的消息与助手回答不参与分析。',
      'token 与费用为本地估算，不是服务商账单上限；实际计费以服务商为准。',
      '规则分类与模型分类并排展示，二者都可能出错；未确定与失败消息不计入有效分类。',
    ],
  };
  return model;
}

// ---------------- rendering ----------------

const esc = escapeHTML;
function mdEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\\/g, '\\\\').replace(/[*_`\[\]()#|!]/g, m => '\\' + m)
    .replace(/\r?\n/g, ' ');
}

const CSS = `
:root{color-scheme:light;--ink:#1f2937;--muted:#5b6572;--line:#e5e7eb;--soft:#f6f8f7;--accent:#0f766e;--warn:#92400e}
*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--ink);font:15px/1.75 "Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif}
.wrap{max-width:980px;margin:0 auto;padding:28px 20px 80px}a{color:var(--accent);text-underline-offset:3px}
h1{margin:0 0 6px;font-size:26px}h2{font-size:20px;margin:36px 0 12px;padding-top:8px;border-top:1px solid var(--line)}h3{font-size:16px;margin:0 0 6px}
.eyebrow{color:var(--muted);font-size:12px;margin:0 0 4px}.note{color:var(--muted);font-size:12.5px}
.banner{border:1px solid #e6d5ad;background:#fff8e9;color:var(--warn);border-radius:10px;padding:10px 12px;margin:12px 0;font-size:13px}
.banner.sim{border-color:#c7d2fe;background:#eef2ff;color:#3730a3}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:14px 0}
.card{background:var(--soft);border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.card .num{font-size:22px;font-weight:700;font-variant-numeric:tabular-nums}.card .lbl{font-size:12px;color:var(--muted)}
table{border-collapse:collapse;width:100%;margin:10px 0;font-size:13px}th,td{border:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}th{background:var(--soft);font-weight:600}
.obs-card{border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:14px 0}
.badge{display:inline-block;font-size:11px;padding:2px 7px;border-radius:999px;background:#e6f2f0;color:#0f5f59;margin-right:6px}
.badge.ai{background:#ede9fe;color:#5b21b6}.badge.warn{background:#fef3c7;color:#92400e}
blockquote{margin:4px 0;padding:4px 10px;border-left:3px solid #cbd5e1;background:var(--soft);font-size:13.5px;overflow-wrap:anywhere}
ul.ev{list-style:none;padding:0;margin:6px 0}ul.ev li{margin:6px 0}.src{font-size:12px;color:var(--muted)}
.limits{font-size:12.5px;color:var(--muted)}.suggestion{background:#f0f9f7;border:1px solid #cde7e2;border-radius:8px;padding:8px 10px;font-size:13.5px;margin-top:8px}
.empty{color:var(--muted);font-size:13.5px;background:var(--soft);border:1px dashed var(--line);border-radius:8px;padding:10px 12px}
footer{margin-top:36px;padding-top:12px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
@media(max-width:640px){.wrap{padding:18px 13px 60px}h1{font-size:22px}h2{font-size:18px}.cards{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;

function evidenceHtml(list) {
  if (!list.length) return '<p class="note">未找到反例（仅限本次选区，不代表不存在反例）。</p>';
  return '<ul class="ev">' + list.map(e => `<li><a href="${esc(e.link)}">查看原话</a> <span class="src">${esc(e.ref)} · ${esc(PERIOD_LABEL(e.date))} · ${esc(e.conversationId)} · 节点 ${esc(e.nodeId)}</span><blockquote>${esc(e.quote)}</blockquote></li>`).join('') + '</ul>';
}

function observationCardHtml(o) {
  const counter = o.counterEvidence.length
    ? `<div><strong>反例：</strong>${evidenceHtml(o.counterEvidence)}</div>`
    : '<p class="note"><strong>反例：</strong>未找到反例（仅限本次选区）。</p>';
  return `<article class="obs-card" id="obs-${esc(o.source)}-${esc(o.supportEvidence[0].ref)}">
<div><span class="badge">${esc(KIND_LABELS[o.kind] || o.kind)}</span><span class="badge ai">AI 解读</span><span class="badge">${o.source === 'synthesis' ? '综合轮' : '批次 ' + esc(o.batchId || '')}</span></div>
<h3>${esc(o.claim)}</h3>
<p><strong>支持证据：</strong></p>${evidenceHtml(o.supportEvidence)}
${counter}
${o.limits ? `<p class="limits"><strong>局限：</strong>${esc(o.limits)}</p>` : ''}
${o.suggestion ? `<p class="suggestion"><strong>可验证的下一步：</strong>${esc(o.suggestion)}</p>` : ''}
</article>`;
}

function observationsByKind(model, kind) {
  return model.observations.filter(o => o.kind === kind);
}

function countTable(counts, labels) {
  return '<table><thead><tr><th>类别</th><th>条数</th></tr></thead><tbody>' + Object.keys(counts).map(k => `<tr><td>${esc(labels[k] || k)}（${esc(k)}）</td><td>${counts[k]}</td></tr>`).join('') + '</tbody></table>';
}

export function renderAiHtml(model) {
  const c = model.coverage.totals;
  const m = model.metrics;
  const r = m.range;
  const usage = model.usage;
  const banners = [];
  if (model.simulated) banners.push('<div class="banner sim"><strong>模拟传输测试报告：</strong>本报告由自动化测试中的假传输/模拟响应生成，仅用于工程验证，不代表真实模型的分析效果。</div>');
  if (model.partial) banners.push(`<div class="banner"><strong>局部报告：</strong>${esc(model.partialReasons.join('；'))}。</div>`);
  const freqObs = observationsByKind(model, 'frequency');
  const topicObs = observationsByKind(model, 'topics');
  const thinkingObs = observationsByKind(model, 'thinking');
  const learningObs = observationsByKind(model, 'learning');
  const cardsHtml = list => list.length ? list.map(observationCardHtml).join('') : '<p class="empty">本次没有通过证据核验的此类观察。</p>';
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' file: data:; font-src 'self' file:; connect-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'">
<title>AI 个人分析报告 · LocalChatArchive</title>
<style>${CSS}${guideCss}</style>
</head>
<body><div class="wrap">
<header>${guide}
<p class="eyebrow">LocalChatArchive V3 · 离线 AI 分析报告 · 提示词版本 ${esc(model.promptVersion)}</p>
<h1>AI 个人分析报告</h1>
<p class="note">模型：${esc(model.model.name)}（${esc(model.model.endpointHost)}${esc(model.model.endpointPath)}） · 生成时间：${esc(model.generatedAt)} · 时区：${esc(model.timezone)} · 范围：${model.partial ? '局部选区报告' : '本次选区'}</p>
${banners.join('\n')}
</header>

<section id="scope">
<h2>1. 数据范围与覆盖</h2>
<p>本报告只分析用户明确选中、经本地脱敏后的主线用户发言片段；不包含助手回答、其他分支、标题、附件、绝对时间或真实标识。覆盖率按去重后的消息计算：<strong>选中 = 完全排除 + 有效分类 + 待定 + 失败 + 未处理</strong>。</p>
<div class="cards">
<div class="card"><div class="num">${c.total}</div><div class="lbl">档案独立主线用户消息总量</div></div>
<div class="card"><div class="num">${c.selected}</div><div class="lbl">本次选中</div></div>
<div class="card"><div class="num">${c.excluded}</div><div class="lbl">完全排除（脱敏/清洗）</div></div>
<div class="card"><div class="num">${c.classified}</div><div class="lbl">有效分类</div></div>
<div class="card"><div class="num">${c.pending}</div><div class="lbl">待定</div></div>
<div class="card"><div class="num">${c.failed}</div><div class="lbl">失败或待核对</div></div>
<div class="card"><div class="num">${c.unprocessed}</div><div class="lbl">未处理</div></div>
<div class="card"><div class="num">${c.equationHolds ? '成立' : '不成立'}</div><div class="lbl">覆盖恒等式</div></div>
</div>
${Object.keys(model.coverage.exclusionReasons).length ? `<p class="note">完全排除原因：${esc(Object.entries(model.coverage.exclusionReasons).map(([k, v]) => `${EXIT_REASONS[k] || k} ${v} 条`).join('；'))}。</p>` : ''}
${Object.keys(model.coverage.fragmentExclusionReasons).length ? `<p class="note">片段排除计数：${esc(Object.entries(model.coverage.fragmentExclusionReasons).map(([k, v]) => `${EXIT_REASONS[k] || k} ${v} 个`).join('；'))}。</p>` : ''}
<p class="note">状态说明：待定 = 模型标记不确定或同一消息跨分片结果冲突；失败 = 批次失败、鉴权失败或计费待核对；未处理 = 尚未发送或未完成。未完整处理的分片不计入有效分类。</p>
</section>

<section id="frequency">
<h2>2. 聊天频率（本地复算）</h2>
<p class="note">以下数值由本机按选区重新计算，AI 不能修改数值，也不能据此推断离线活动。</p>
${r.start ? `<p>观察窗口 <strong>${esc(r.start)} ~ ${esc(r.end)}</strong>（${r.days} 天，活跃 ${r.activeDays} 天，最长连续活跃 ${r.longestStreak} 天）；日均 ${esc(r.meanAll == null ? '—' : Math.round(r.meanAll * 100) / 100)} 条，活跃日均 ${esc(r.meanActive == null ? '—' : Math.round(r.meanActive * 100) / 100)} 条。无有效时间消息不计入日期图。</p>
<table><thead><tr><th>日期</th><th>独立用户发言</th></tr></thead><tbody>${m.daily.map(d => `<tr><td>${esc(d.date)}</td><td>${d.count}</td></tr>`).join('')}</tbody></table>
<table><thead><tr><th>周（周一起）</th><th>条数</th></tr></thead><tbody>${m.weekly.map(w => `<tr><td>${esc(w.weekStart)}</td><td>${w.count}</td></tr>`).join('')}</tbody></table>
<table><thead><tr><th>月份</th><th>条数</th></tr></thead><tbody>${m.monthly.map(x => `<tr><td>${esc(x.month)}</td><td>${x.count}</td></tr>`).join('')}</tbody></table>`
    : '<p class="empty">选区内没有有效日期，无法计算频率趋势；不会伪造日期或均值。</p>'}
${cardsHtml(freqObs)}
</section>

<section id="classification">
<h2>3. 内容分类（规则与模型并排）</h2>
<p>规则结果来自 V1 本地规则（不修改 V1 的 <code>insights/</code> 文件）；模型结果为已通过结构校验的批次标签。两者并排展示，不一致处单列。</p>
<table><thead><tr><th>领域</th><th>规则条数</th><th>模型条数</th></tr></thead><tbody>${DOMAINS.map(d => `<tr><td>${esc(DOMAIN_LABELS[d] || d)}（${d}）</td><td>${model.rule.domains[d]}</td><td>${model.modelSummary.domains[d]}</td></tr>`).join('')}</tbody></table>
<table><thead><tr><th>目的</th><th>规则条数</th><th>模型条数</th></tr></thead><tbody>${PURPOSES.map(p => `<tr><td>${esc(PURPOSE_LABELS[p] || p)}（${p}）</td><td>${model.rule.purposes[p]}</td><td>${model.modelSummary.purposes[p]}</td></tr>`).join('')}</tbody></table>
<p class="note">待定编号：${model.modelSummary.pendingRefs.length ? esc(model.modelSummary.pendingRefs.join(', ')) : '无'}；失败编号：${model.modelSummary.failedRefs.length ? esc(model.modelSummary.failedRefs.join(', ')) : '无'}；未处理编号：${model.modelSummary.unprocessedRefs.length ? esc(model.modelSummary.unprocessedRefs.join(', ')) : '无'}。</p>
<h3>规则与模型不一致</h3>
${model.modelSummary.disagreements.length ? `<table><thead><tr><th>编号</th><th>规则</th><th>模型</th><th>模型理由</th><th>原话</th></tr></thead><tbody>${model.modelSummary.disagreements.map(d => `<tr><td>${esc(d.ref)}</td><td>${esc(d.rule.domain)} / ${esc(d.rule.purpose)}</td><td>${esc(d.model.domain)} / ${esc(d.model.purpose)}</td><td>${esc(d.model.reason)}</td><td>${d.link ? `<a href="${esc(d.link)}">查看原话</a>` : '—'}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">没有规则与模型不一致的有效分类项。</p>'}
${cardsHtml(topicObs)}
</section>

<section id="thinking">
<h2>4. 思维方式</h2>
<p class="note">只展示通过本地证据核验的 AI 观察；每项列出支持原话、反例范围与局限。定位到原话不代表推论成立。</p>
${cardsHtml(thinkingObs)}
</section>

<section id="learning">
<h2>5. 学习习惯</h2>
<p class="note">只串联看得到的提问、尝试、反馈与修正；不认定已经学会，不修改课程进度。</p>
${cardsHtml(learningObs)}
</section>

<section id="personal">
<h2>6. 个人报告与可验证的下一步</h2>
${model.suggestions.length ? `<ul>${model.suggestions.map(s => `<li>${esc(s.text)} <span class="src">（依据：${esc(s.refs.join(', '))}）</span></li>`).join('')}</ul>` : '<p class="empty">证据不足，本次不给出个性化建议；继续积累记录或扩大选区后再分析。</p>'}
<p class="note">不做人格判断、心理诊断、智力或能力评分，也不修改学习进度。证据少时减少或放弃结论。</p>
</section>

<section id="method">
<h2>7. 方法、用量与限制</h2>
<ul>
<li>模型：${esc(model.model.name)}；接口主机与路径：${esc(model.model.endpointHost)}${esc(model.model.endpointPath)}；提示词版本：${esc(model.promptVersion)}；生成时间：${esc(model.generatedAt)}。</li>
<li>两轮流程：第一轮按批分类与提取观察，第二轮仅使用已核验候选与本地指标综合；综合轮状态：${esc(model.synthesis.status)}${model.synthesis.failureReason ? '（' + esc(model.synthesis.failureReason) + '）' : ''}。</li>
<li>用量：请求 ${usage.requestsUsed}/${usage.maxRequests}；tokens 实际 ${usage.tokensActual} + 预扣未对账 ${usage.tokensOutstanding} = ${usage.tokensUsed}/${usage.maxTotalTokens}；费用估算上限 ${usage.pricingKnown ? esc(String(usage.costReserved)) + ' ' + esc(usage.currency) : '费用未知'}；不是账单上限。</li>
<li>被拒收的模型观察：${model.rejectedObservations.count} 条${model.rejectedObservations.count ? '（' + esc(Object.entries(model.rejectedObservations.reasons).map(([k, v]) => `${k}=${v}`).join('，')) + '）' : ''}。</li>
${model.limitations.map(l => `<li>${esc(l)}</li>`).join('')}
</ul>
<p class="note">本报告不嵌入请求日志、认证头或原始响应；证据短引来自本次获批的脱敏原文片段，最多 80 字。</p>
</section>
<footer>LocalChatArchive V2 · 离线报告（无脚本、无远程资源）· 生成时间 ${esc(model.generatedAt)}</footer>
</div></body></html>
`;
}

export function renderAiMarkdown(model) {
  const c = model.coverage.totals;
  const m = model.metrics;
  const r = m.range;
  const usage = model.usage;
  const L = [];
  const evMd = list => list.length ? list.map(e => `  - [查看原话](${e.link})（${mdEscape(e.ref)}，${mdEscape(PERIOD_LABEL(e.date))}，${mdEscape(e.conversationId)}，节点 ${mdEscape(e.nodeId)}）：「${mdEscape(e.quote)}」`).join('\n') : '  - 未找到反例（仅限本次选区，不代表不存在反例）。';
  const obsMd = list => list.length ? list.map(o => {
    const lines = [];
    lines.push(`### ${mdEscape(KIND_LABELS[o.kind] || o.kind)}：${mdEscape(o.claim)}`);
    lines.push('');
    lines.push(`- 来源：AI 解读（${o.source === 'synthesis' ? '综合轮' : '批次 ' + mdEscape(o.batchId || '')}）`);
    lines.push('- 支持证据：');
    lines.push(evMd(o.supportEvidence));
    lines.push('- 反例：');
    lines.push(o.counterEvidence.length ? evMd(o.counterEvidence) : '  - 未找到反例（仅限本次选区）。');
    if (o.limits) lines.push(`- 局限：${mdEscape(o.limits)}`);
    if (o.suggestion) lines.push(`- 可验证的下一步：${mdEscape(o.suggestion)}`);
    lines.push('');
    return lines.join('\n');
  }).join('\n') : '本次没有通过证据核验的此类观察。\n';
  L.push('# AI 个人分析报告');
  L.push('');
  if (model.simulated) L.push('> **模拟传输测试报告**：本报告由自动化测试中的假传输/模拟响应生成，仅用于工程验证，不代表真实模型的分析效果。');
  if (model.partial) L.push(`> **局部报告**：${mdEscape(model.partialReasons.join('；'))}。`);
  L.push(`> 模型：${mdEscape(model.model.name)}（${mdEscape(model.model.endpointHost)}${mdEscape(model.model.endpointPath)}） · 生成时间：${mdEscape(model.generatedAt)} · 时区：${mdEscape(model.timezone)} · 提示词版本：${mdEscape(model.promptVersion)}`);
  L.push('');
  L.push('## 1. 数据范围与覆盖');
  L.push('');
  L.push('| 指标 | 数值 |');
  L.push('|---|---|');
  L.push(`| 档案独立主线用户消息总量 | ${c.total} |`);
  L.push(`| 本次选中 | ${c.selected} |`);
  L.push(`| 完全排除（脱敏/清洗） | ${c.excluded} |`);
  L.push(`| 有效分类 | ${c.classified} |`);
  L.push(`| 待定 | ${c.pending} |`);
  L.push(`| 失败或待核对 | ${c.failed} |`);
  L.push(`| 未处理 | ${c.unprocessed} |`);
  L.push(`| 覆盖恒等式（选中 = 完全排除 + 有效分类 + 待定 + 失败 + 未处理） | ${c.equationHolds ? '成立' : '不成立'} |`);
  L.push('');
  if (Object.keys(model.coverage.exclusionReasons).length) L.push(`完全排除原因：${mdEscape(Object.entries(model.coverage.exclusionReasons).map(([k, v]) => `${EXIT_REASONS[k] || k} ${v} 条`).join('；'))}。`);
  if (Object.keys(model.coverage.fragmentExclusionReasons).length) L.push(`片段排除计数：${mdEscape(Object.entries(model.coverage.fragmentExclusionReasons).map(([k, v]) => `${EXIT_REASONS[k] || k} ${v} 个`).join('；'))}。`);
  L.push('');
  L.push('## 2. 聊天频率（本地复算）');
  L.push('');
  if (r.start) {
    L.push(`- 观察窗口：${r.start} ~ ${r.end}（${r.days} 天，活跃 ${r.activeDays} 天，最长连续活跃 ${r.longestStreak} 天）`);
    L.push(`- 日均 ${r.meanAll == null ? '—' : Math.round(r.meanAll * 100) / 100} 条；活跃日均 ${r.meanActive == null ? '—' : Math.round(r.meanActive * 100) / 100} 条`);
    L.push('');
    L.push('| 日期 | 独立用户发言 |');
    L.push('|---|---|');
    for (const d of m.daily) L.push(`| ${d.date} | ${d.count} |`);
    L.push('');
    L.push('| 周（周一起） | 条数 |');
    L.push('|---|---|');
    for (const w of m.weekly) L.push(`| ${w.weekStart} | ${w.count} |`);
    L.push('');
    L.push('| 月份 | 条数 |');
    L.push('|---|---|');
    for (const x of m.monthly) L.push(`| ${x.month} | ${x.count} |`);
  } else L.push('选区内没有有效日期，无法计算频率趋势；不会伪造日期或均值。');
  L.push('');
  L.push(obsMd(observationsByKind(model, 'frequency')));
  L.push('## 3. 内容分类（规则与模型并排）');
  L.push('');
  L.push('| 领域 | 规则条数 | 模型条数 |');
  L.push('|---|---|---|');
  for (const d of DOMAINS) L.push(`| ${mdEscape(DOMAIN_LABELS[d] || d)}（${d}） | ${model.rule.domains[d]} | ${model.modelSummary.domains[d]} |`);
  L.push('');
  L.push('| 目的 | 规则条数 | 模型条数 |');
  L.push('|---|---|---|');
  for (const p of PURPOSES) L.push(`| ${mdEscape(PURPOSE_LABELS[p] || p)}（${p}） | ${model.rule.purposes[p]} | ${model.modelSummary.purposes[p]} |`);
  L.push('');
  L.push(`待定编号：${model.modelSummary.pendingRefs.join(', ') || '无'}；失败编号：${model.modelSummary.failedRefs.join(', ') || '无'}；未处理编号：${model.modelSummary.unprocessedRefs.join(', ') || '无'}。`);
  L.push('');
  L.push('### 规则与模型不一致');
  L.push('');
  if (model.modelSummary.disagreements.length) {
    for (const d of model.modelSummary.disagreements) L.push(`- ${d.ref}：规则 ${d.rule.domain}/${d.rule.purpose}，模型 ${d.model.domain}/${d.model.purpose}（${mdEscape(d.model.reason)}）${d.link ? ` [查看原话](${d.link})` : ''}`);
  } else L.push('没有规则与模型不一致的有效分类项。');
  L.push('');
  L.push(obsMd(observationsByKind(model, 'topics')));
  L.push('## 4. 思维方式');
  L.push('');
  L.push(obsMd(observationsByKind(model, 'thinking')));
  L.push('## 5. 学习习惯');
  L.push('');
  L.push(obsMd(observationsByKind(model, 'learning')));
  L.push('## 6. 个人报告与可验证的下一步');
  L.push('');
  if (model.suggestions.length) for (const s of model.suggestions) L.push(`- ${mdEscape(s.text)}（依据：${mdEscape(s.refs.join(', '))}）`);
  else L.push('证据不足，本次不给出个性化建议。');
  L.push('');
  L.push('## 7. 方法、用量与限制');
  L.push('');
  L.push(`- 模型：${mdEscape(model.model.name)}；接口主机与路径：${mdEscape(model.model.endpointHost)}${mdEscape(model.model.endpointPath)}；提示词版本：${mdEscape(model.promptVersion)}；生成时间：${mdEscape(model.generatedAt)}`);
  L.push(`- 综合轮状态：${model.synthesis.status}${model.synthesis.failureReason ? '（' + mdEscape(model.synthesis.failureReason) + '）' : ''}`);
  L.push(`- 用量：请求 ${usage.requestsUsed}/${usage.maxRequests}；tokens ${usage.tokensUsed}/${usage.maxTotalTokens}；费用估算上限 ${usage.pricingKnown ? usage.costReserved + ' ' + usage.currency : '费用未知'}（不是账单上限）`);
  L.push(`- 被拒收的模型观察：${model.rejectedObservations.count} 条`);
  for (const l of model.limitations) L.push(`- ${mdEscape(l)}`);
  L.push('');
  return L.join('\n');
}

// ---------------- self-check & atomic publish ----------------

export function selfCheckReport({ html, markdown, summary, coverage, model, selection, context, archiveDir, outputDir, secrets = [] }) {
  const errors = [];
  if (!coverage.totals.equationHolds) errors.push('覆盖恒等式不成立');
  if (coverage.totals.selected !== coverage.messages.length) errors.push('覆盖条目数与选中数不一致');
  const messageByRef = new Map(selection.messages.map(m => [m.ref, m]));
  const checkLink = (link, page, anchor, nodeId) => {
    if (typeof link !== 'string' || !link.includes('#')) return false;
    const [rel, hash] = [link.slice(0, link.lastIndexOf('#')), link.slice(link.lastIndexOf('#') + 1)];
    let decoded;
    try { decoded = rel.split('/').map(s => decodeURIComponent(s)).join('/'); } catch { return false; }
    const resolved = path.resolve(outputDir, decoded);
    const relToArchive = path.relative(path.resolve(archiveDir), resolved);
    if (relToArchive.startsWith('..') || path.isAbsolute(relToArchive)) return false;
    if (relToArchive.split(path.sep).join('/') !== page) return false;
    if (decodeURIComponent(hash) !== anchor) return false;
    return validateArchiveTarget(archiveDir, page, anchor, nodeId);
  };
  for (const e of coverage.messages) {
    if (e.link && !checkLink(e.link, e.page, e.anchor, e.nodeId)) errors.push(`覆盖表链接无效：${e.ref}`);
  }
  for (const o of model.observations) {
    for (const ev of [...o.supportEvidence, ...o.counterEvidence]) {
      if (!checkLink(ev.link, ev.page, ev.anchor, ev.nodeId)) { errors.push(`证据链接无效：${ev.ref}`); continue; }
      const msg = messageByRef.get(ev.ref);
      if (!msg || msg.status !== 'included') { errors.push(`证据引用了未纳入的消息：${ev.ref}`); continue; }
      const cp = Array.from(ev.quote || '');
      if (!ev.quote || cp.length > 80 || containsPlaceholder(ev.quote) || containsSensitiveSpan(ev.quote)) errors.push(`证据引文无效：${ev.ref}`);
      if (!msg.user.rawText.includes(ev.quote)) errors.push(`证据引文不在原文中：${ev.ref}`);
      if (!msg.fragments.some(f => f.text.includes(ev.quote))) errors.push(`证据引文不在获批脱敏文本中：${ev.ref}`);
    }
  }
  if (/<script\b/i.test(html)) errors.push('HTML 包含脚本标签');
  if (!html.includes("connect-src 'none'")) errors.push('HTML 缺少 connect-src none CSP');
  if (/(?:src|href)="https?:\/\//i.test(html)) errors.push('HTML 包含远程资源');
  if (/<a\s[^>]*href="(?!\.\.?\/|#)/i.test(html.replace(/<a href="\.\.\/[^"]*"/g, '<a href="../'))) { /* relative links only checked below */ }
  if (/\]\(https?:\/\//i.test(markdown) || /!\[[^\]]*\]\(https?:/i.test(markdown)) errors.push('Markdown 包含远程链接或图片');
  const serialized = JSON.stringify({ summary, coverage }) + html + markdown;
  for (const s of secrets) if (typeof s === 'string' && s.length >= 4 && serialized.includes(s)) errors.push('输出中检测到疑似密钥');
  if (errors.length) throw new AiError('报告自检失败：' + errors.slice(0, 5).join('；'), 'VALIDATION');
}

export function writeReportAtomic({ outputDir, model, selection, context, archiveDir, secrets = [] }) {
  const staging = createStaging(outputDir);
  try {
    const html = renderAiHtml(model);
    const markdown = renderAiMarkdown(model);
    const coverage = model.coverage;
    const summary = { ...model };
    delete summary.coverage;
    summary.coverageTotals = coverage.totals;
    selfCheckReport({ html, markdown, summary, coverage, model, selection, context, archiveDir, outputDir, secrets });
    fs.writeFileSync(path.join(staging, 'index.html'), html);
    fs.writeFileSync(path.join(staging, 'report.md'), markdown);
    fs.writeFileSync(path.join(staging, 'summary.json'), JSON.stringify({ ...summary, generatedAt: model.generatedAt }, null, 2) + '\n');
    fs.writeFileSync(path.join(staging, 'coverage.json'), JSON.stringify(coverage, null, 2) + '\n');
    publishStaging(staging, outputDir);
    return { html, markdown, summary, coverage };
  } catch (e) {
    cleanupStaging(staging);
    throw e;
  }
}
