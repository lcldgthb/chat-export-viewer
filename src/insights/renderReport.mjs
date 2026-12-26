// Deterministic report renderer: one summary object → HTML, Markdown, daily.csv, labels.csv.
// No timestamps are generated here so verify-archive can recompute byte-identical outputs.

import { guide, guideCss } from '../guide.mjs';
import { escapeHTML } from '../../dil-render.mjs';
import { DOMAINS, PURPOSES, DOMAIN_LABELS, PURPOSE_LABELS } from './classify.mjs';
import { SIGNAL_GROUPS } from './observe.mjs';

const esc = escapeHTML;
const WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

function percentages(counts, total) {
  const keys = Object.keys(counts);
  if (!total) return Object.fromEntries(keys.map(k => [k, 0]));
  const raw = keys.map(k => ({ k, exact: counts[k] * 100 / total, floor: Math.floor(counts[k] * 100 / total) }));
  let remainder = 100 - raw.reduce((s, x) => s + x.floor, 0);
  raw.slice().sort((a, b) => (b.exact - b.floor) - (a.exact - a.floor) || keys.indexOf(a.k) - keys.indexOf(b.k))
    .forEach(x => { if (remainder > 0) { x.floor++; remainder--; } });
  return Object.fromEntries(raw.map(x => [x.k, x.floor]));
}

function fmtNum(n) {
  if (n == null) return '无有效日期';
  if (Number.isInteger(n)) return String(n);
  return String(Math.round(n * 100) / 100);
}

// ---------------- SVG charts (static, no scripts) ----------------

function svgText(x, y, text, cls, anchor = 'middle') {
  return `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}">${esc(text)}</text>`;
}

function dailyChartSVG(daily) {
  if (!daily.length) return '';
  const max = Math.max(1, ...daily.map(d => d.count));
  const dense = daily.length > 120;
  const barW = dense ? 4 : 18;
  const step = dense ? 6 : 26;
  const padL = 36, padT = 18, padB = 44, h = 190;
  const width = Math.max(320, padL + daily.length * step + 12);
  const plotH = h - padT - padB;
  let s = `<svg class="chart" viewBox="0 0 ${width} ${h}" width="${width}" height="${h}" role="img" aria-label="每日独立用户发言趋势：${esc(daily[0].date)} 至 ${esc(daily[daily.length - 1].date)}，共 ${daily.length} 天，单日最高 ${max} 次">`;
  s += `<line x1="${padL}" y1="${padT + plotH}" x2="${width - 8}" y2="${padT + plotH}" class="axis"/>`;
  s += `<line x1="${padL}" y1="${padT}" x2="${width - 8}" y2="${padT}" class="grid"/>`;
  s += svgText(padL - 6, padT + 4, String(max), 'tick', 'end');
  s += svgText(padL - 6, padT + plotH, '0', 'tick', 'end');
  daily.forEach((d, i) => {
    const bh = d.count > 0 ? Math.max(2, Math.round((d.count / max) * plotH)) : 0;
    const x = padL + i * step + (step - barW) / 2;
    const y = padT + plotH - bh;
    s += `<g><title>${esc(d.date)}：${d.count} 次</title>`;
    if (d.count > 0) s += `<rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="${dense ? 1 : 3}" class="bar"/>`;
    if (!dense && daily.length <= 45) s += svgText(x + barW / 2, padT + plotH + 15, d.date.slice(5), 'tick');
    s += '</g>';
  });
  s += '</svg>';
  return s;
}

function calendarSVG(daily) {
  if (!daily.length) return '';
  const start = daily[0].date, last = daily[daily.length - 1].date;
  const max = Math.max(1, ...daily.map(d => d.count));
  const dayNum = ds => Date.parse(ds + 'T00:00:00Z') / 86400000;
  const startWeekday = (new Date(dayNum(start) * 86400000).getUTCDay() + 6) % 7;
  const cell = 14, gap = 2, step = cell + gap, padL = 32, padT = 22;
  const totalCells = startWeekday + daily.length;
  const weeks = Math.ceil(totalCells / 7);
  const width = padL + weeks * step + 8;
  const height = padT + 7 * step + 8;
  let s = `<svg class="chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="活跃日历：${esc(start)} 至 ${esc(last)}，共 ${daily.length} 天，深色格表示发言更多">`;
  for (let row = 0; row < 7; row += 2) s += svgText(padL - 5, padT + row * step + 11, WEEKDAY_NAMES[row], 'tick', 'end');
  let lastMonth = '';
  daily.forEach((d, i) => {
    const pos = startWeekday + i;
    const col = Math.floor(pos / 7), row = pos % 7;
    const level = d.count === 0 ? 0 : Math.min(4, Math.ceil((d.count / max) * 4));
    const x = padL + col * step, y = padT + row * step;
    s += `<g><title>${esc(d.date)}：${d.count} 次</title><rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" class="heat heat-${level}"/></g>`;
    const month = d.date.slice(0, 7);
    if (month !== lastMonth) {
      lastMonth = month;
      s += svgText(x, padT - 7, `${Number(d.date.slice(5, 7))}月`, 'tick', 'start');
    }
  });
  s += '</svg>';
  return s;
}

function hourHeatSVG(hours) {
  const max = Math.max(1, ...hours.map(h => h.count));
  const cell = 22, gap = 2, step = cell + gap, padL = 12, padT = 8, labelH = 20;
  const width = padL + 24 * step + 8;
  const height = padT + cell + labelH;
  let s = `<svg class="chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="按小时分布热力图：共 24 个小时格，颜色越深表示独立用户发言越多">`;
  hours.forEach((h, i) => {
    const level = h.count === 0 ? 0 : Math.min(4, Math.ceil((h.count / max) * 4));
    const x = padL + i * step;
    s += `<g><title>${String(i).padStart(2, '0')}:00–${String(i).padStart(2, '0')}:59：${h.count} 次</title><rect x="${x}" y="${padT}" width="${cell}" height="${cell}" rx="3" class="heat heat-${level}"/>`;
    if (h.count > 0) s += svgText(x + cell / 2, padT + cell / 2 + 3.5, String(h.count), 'heat-num');
    if (i % 3 === 0) s += svgText(x + cell / 2, padT + cell + 14, String(i), 'tick');
    s += '</g>';
  });
  s += '</svg>';
  return s;
}

function weekdaySVG(weekdays) {
  const max = Math.max(1, ...weekdays.map(w => w.count));
  const rowH = 26, padL = 44, barW = 240, width = padL + barW + 70, height = 7 * rowH + 6;
  let s = `<svg class="chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="按星期分布：周一至周日，单日最高 ${max} 次">`;
  weekdays.forEach((w, i) => {
    const y = 4 + i * rowH;
    const bw = w.count > 0 ? Math.max(2, Math.round((w.count / max) * barW)) : 0;
    s += `<g><title>${WEEKDAY_NAMES[i]}：${w.count} 次</title>${svgText(padL - 6, y + 15, WEEKDAY_NAMES[i], 'tick', 'end')}<rect x="${padL}" y="${y + 3}" width="${barW}" height="15" rx="3" class="track"/>`;
    if (bw) s += `<rect x="${padL}" y="${y + 3}" width="${bw}" height="15" rx="3" class="bar"/>`;
    s += svgText(padL + barW + 8, y + 15, `${w.count} 次`, 'tick', 'start') + '</g>';
  });
  s += '</svg>';
  return s;
}

function barsSVG(entries) {
  const rowH = 28, labelW = 96, barW = 230, pad = 6, width = labelW + barW + 128, height = entries.length * rowH + pad * 2;
  const max = Math.max(1, ...entries.map(e => e.count));
  let s = `<svg class="chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="分类条形图：${esc(entries.map(e => `${e.label} ${e.count} 次`).join('，'))}">`;
  entries.forEach((e, i) => {
    const y = pad + i * rowH;
    const w = e.count > 0 ? Math.max(2, Math.round((e.count / max) * barW)) : 0;
    const cls = e.key === 'unknown' ? 'bar bar-unknown' : 'bar';
    s += `<g><title>${esc(e.label)}：${e.count} 次，占 ${e.percent}%</title>${svgText(labelW - 8, y + 17, e.label, 'tick', 'end')}<rect x="${labelW}" y="${y + 5}" width="${barW}" height="16" rx="3" class="track"/>`;
    if (w) s += `<rect x="${labelW}" y="${y + 5}" width="${w}" height="16" rx="3" class="${cls}"/>`;
    s += svgText(labelW + barW + 8, y + 17, `${e.count} 次 · ${e.percent}%`, 'tick', 'start') + '</g>';
  });
  s += '</svg>';
  return s;
}

// ---------------- HTML report ----------------

const REPORT_CSS = `
:root{color-scheme:light;--ink:#1f2937;--muted:#5b6572;--line:#e5e7eb;--bg:#ffffff;--soft:#f6f8f7;--accent:#0f766e;--warn:#92400e}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.75 "Microsoft YaHei UI","Microsoft YaHei",system-ui,-apple-system,sans-serif}
a{color:var(--accent);text-underline-offset:3px}
.wrap{max-width:980px;margin:0 auto;padding:28px 20px 80px}
header.top{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:flex-start;border-bottom:1px solid var(--line);padding-bottom:18px;margin-bottom:8px}
.eyebrow{margin:0 0 4px;color:var(--muted);font-size:12px}
h1{margin:0;font-size:26px;line-height:1.3}
h2{font-size:20px;margin:38px 0 12px;padding-top:8px;border-top:1px solid var(--line)}
h3{font-size:16px;margin:0 0 6px}
p{margin:8px 0}
nav a{font-size:13px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:14px 0}
.card{background:var(--soft);border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.card .num{font-size:22px;font-weight:700;line-height:1.3;font-variant-numeric:tabular-nums}
.card .lbl{font-size:12px;color:var(--muted);line-height:1.5}
.card .sub{font-size:11px;color:var(--muted)}
.note{color:var(--muted);font-size:12.5px}
.warn{color:var(--warn);font-size:12.5px}
.chart-scroll{overflow-x:auto;max-width:100%;padding:6px 0}
svg.chart{display:block;max-width:100%;height:auto}
svg.chart.dense{max-width:none}
svg .bar{fill:var(--accent)}
svg .bar-unknown{fill:#9ca3af}
svg .track{fill:#eef2f1}
svg .axis{stroke:#9ca3af;stroke-width:1}
svg .grid{stroke:#e5e7eb;stroke-width:1;stroke-dasharray:3 3}
svg .tick{fill:#5b6572;font-size:10px;font-family:inherit}
svg .heat-num{fill:#ffffff;font-size:9px;font-family:inherit}
svg .heat-0{fill:#eef2f1}
svg .heat-1{fill:#b7ded8}
svg .heat-2{fill:#7cc3b8}
svg .heat-3{fill:#2f9c8c}
svg .heat-4{fill:#0f766e}
table{border-collapse:collapse;width:100%;margin:10px 0;font-size:13px}
th,td{border:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
th{background:var(--soft);font-weight:600}
details{margin:8px 0}
summary{cursor:pointer;font-size:13px;color:var(--muted)}
.obs-card{border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:14px 0;background:#fff}
.obs-head{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.badge{display:inline-block;font-size:11px;padding:2px 7px;border-radius:999px;background:#e6f2f0;color:#0f5f59}
.badge.single{background:#fef3c7;color:#92400e}
.meta{font-size:12px;color:var(--muted)}
blockquote{margin:4px 0;padding:4px 10px;border-left:3px solid #cbd5e1;background:var(--soft);font-size:13.5px;overflow-wrap:anywhere}
.evidence{list-style:none;padding:0;margin:8px 0}
.evidence li{margin:8px 0}
.evidence .src{font-size:12px;color:var(--muted)}
.limits{font-size:12.5px;color:var(--muted)}
.suggestion{background:#f0f9f7;border:1px solid #cde7e2;border-radius:8px;padding:8px 10px;font-size:13.5px;margin-top:8px}
.empty{color:var(--muted);font-size:13.5px;background:var(--soft);border:1px dashed var(--line);border-radius:8px;padding:10px 12px}
ul.plain{padding-left:20px}
li{margin:4px 0}
footer{margin-top:40px;padding-top:14px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
@media(max-width:640px){
.wrap{padding:18px 13px 60px}
h1{font-size:22px}
h2{font-size:18px}
.cards{grid-template-columns:repeat(2,minmax(0,1fr))}
.obs-card{padding:12px}
body{font-size:14.5px}
}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}
`;

function evidenceLink(page, anchor) {
  return `../${page}#${anchor}`;
}

function evidenceListHTML(evidence) {
  if (!evidence.length) return '<p class="note">命中消息中没有可安全展示的短引文（可能为空消息、仅图片或包含疑似敏感信息）。</p>';
  return '<ul class="evidence">' + evidence.map(e =>
    `<li><a href="${esc(evidenceLink(e.page, e.anchor))}">查看原话</a> <span class="src">${esc(e.date || '无有效日期')} · ${esc(e.conversationId)} · 节点 ${esc(e.nodeId)}</span><blockquote>${esc(e.quote)}</blockquote></li>`
  ).join('') + '</ul>';
}

function observationCardHTML(o) {
  const badge = o.multiDay ? '<span class="badge">在多个日期出现</span>' : '<span class="badge single">一次性或证据不足</span>';
  const counters = o.counterEvidence && o.counterEvidence.length
    ? `<div class="counter"><p><strong>情境差异（相反请求，${o.counterCount} 次）</strong>：以下消息明确要求不解释原理，说明这一行为并非在所有情境下都出现。</p>${evidenceListHTML(o.counterEvidence)}</div>`
    : (o.id === 'ask_principle' ? '<p class="note">未检测到“只要结论、不要解释”等明确相反请求；这不等于不存在反例。</p>' : '');
  return `<article class="obs-card" id="obs-${esc(o.id)}">
<div class="obs-head"><h3>${esc(o.label)}</h3>${badge}</div>
<p class="observable"><strong>可观察的表达：</strong>${esc(o.observable)}</p>
<p class="statement">${esc(o.statement)}</p>
<p class="meta">命中 ${o.count} 次 · 涉及 ${o.conversationCount} 段对话 · ${o.dateCount} 个已知日期 · 引文显示 ${o.evidence.length}/${o.count}</p>
${evidenceListHTML(o.evidence)}
${counters}
<p class="limits"><strong>局限：</strong>${esc(o.limits)}</p>
${o.suggestion ? `<p class="suggestion"><strong>可验证建议：</strong>${esc(o.suggestion)}</p>` : ''}
</article>`;
}

function domainEntries(map) {
  const total = Object.values(map).reduce((a, b) => a + b, 0);
  const pct = percentages(map, total);
  return Object.keys(map).map(key => ({ key, label: DOMAIN_LABELS[key] || key, count: map[key], percent: pct[key] }));
}
function purposeEntries(map) {
  const total = Object.values(map).reduce((a, b) => a + b, 0);
  const pct = percentages(map, total);
  return Object.keys(map).map(key => ({ key, label: PURPOSE_LABELS[key] || key, count: map[key], percent: pct[key] }));
}

function tableRows(pairs) {
  return pairs.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');
}

export function renderHTML(summary, annual=false, showGuide=false) {
  const s = summary;
  const q = s.quality;
  const r = s.range;
  const totalUsers = q.uniqueUsers;
  const domainUnknownPct = totalUsers ? Math.round((s.domains.unknown / totalUsers) * 100) : 0;
  const purposeUnknownPct = totalUsers ? Math.round((s.purposes.unknown / totalUsers) * 100) : 0;
  const domEntries = domainEntries(s.domains);
  const purEntries = purposeEntries(s.purposes);
  const windowText = r.start ? `${r.start} ~ ${r.end}（${r.days} 天，活跃 ${r.activeDays} 天）` : '无有效日期';
  const activeDates = s.daily.filter(d => d.count > 0);
  const thinkingObs = s.observations.filter(o => o.group === 'thinking');
  const learningObs = s.observations.filter(o => o.group === 'learning');
  const groupHTML = (list, emptyText) => {
    const cards = list.filter(o => o.count > 0).map(observationCardHTML).join('');
    return cards || `<p class="empty">${esc(emptyText)}</p>`;
  };
  const suggestions = s.observations.filter(o => o.count > 0 && o.multiDay && o.suggestion);

  const maxHour = s.hours.reduce((a, b) => (b.count > a.count ? b : a), s.hours[0]);
  const maxWeekday = s.weekdays.reduce((a, b) => (b.count > a.count ? b : a), s.weekdays[0]);

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' file: data:; font-src 'self' file:; connect-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'">
<title>本地分析报告 · LocalChatArchive</title>
<style>${REPORT_CSS}${showGuide ? guideCss : ''}</style>
</head>
<body>
<div class="wrap">
<header class="top">
<div>${showGuide ? guide : ''}<p class="eyebrow">LocalChatArchive · 本地规则分析 · 规则版本 ${esc(s.ruleVersion)} · 时区 ${esc(s.timezone)}</p><h1>本地分析报告</h1></div>
<nav>${annual?'<a href="../annual/index.html">年度故事</a> · ':''}<a href="../index.html">← 返回聊天阅读器</a></nav>
</header>
<p class="note">本报告完全在本机离线生成：只读取本次导出中用户可见的主线用户消息，不调用任何模型、在线服务或 API Key。分类与观察均由可复查的规则计算，属于“本地规则初分”，可能有误。</p>

<section id="scope">
<h2>1. 范围与数据质量</h2>
<div class="cards">
<div class="card"><div class="num">${q.uniqueUsers}</div><div class="lbl">独立用户发言</div><div class="sub">去重后进入统计的主线用户消息</div></div>
<div class="card"><div class="num">${q.grossUsers}</div><div class="lbl">主线用户发言（含副本）</div><div class="sub">跨会话共享节点计入的次数</div></div>
<div class="card"><div class="num">${q.duplicateUsers}</div><div class="lbl">跨会话重复副本</div><div class="sub">相同节点只统计一次</div></div>
<div class="card"><div class="num">${q.unknownTime}</div><div class="lbl">无有效时间</div><div class="sub">计入发言与分类，不进日期图</div></div>
<div class="card"><div class="num">${q.branchUsers}</div><div class="lbl">分支用户发言（排除）</div><div class="sub">可阅读，但不进入用户分母</div></div>
<div class="card"><div class="num">${esc(r.start ? `${r.days}` : '—')}</div><div class="lbl">观察窗口天数</div><div class="sub">${esc(windowText)}</div></div>
<div class="card"><div class="num">${esc(fmtNum(r.meanAll))}</div><div class="lbl">日均发言（自然日）</div><div class="sub">独立用户发言 ÷ 窗口天数</div></div>
<div class="card"><div class="num">${esc(fmtNum(r.meanActive))}</div><div class="lbl">活跃日均发言</div><div class="sub">独立用户发言 ÷ 活跃日数</div></div>
<div class="card"><div class="num">${q.conversations}</div><div class="lbl">对话数</div><div class="sub">按会话 ID 去重</div></div>
<div class="card"><div class="num">${q.assistantMessages}</div><div class="lbl">助手主线消息（排除）</div><div class="sub">不计入用户分母</div></div>
<div class="card"><div class="num">${domainUnknownPct}%</div><div class="lbl">领域未确定率</div><div class="sub">${s.domains.unknown}/${totalUsers} 条</div></div>
<div class="card"><div class="num">${purposeUnknownPct}%</div><div class="lbl">目的未确定率</div><div class="sub">${s.purposes.unknown}/${totalUsers} 条</div></div>
</div>
<details open><summary>口径与排除项</summary>
<table><tbody>
${tableRows([
  ['观察窗口', r.start ? `${r.start} 至 ${r.end}，含首尾共 ${r.days} 天，其中 ${r.activeDays} 天有发言，最长连续活跃 ${r.longestStreak} 天` : '无有效日期'],
  ['计入用户分母', '主线上角色为 user、内容类型为 text 或 multimodal_text 且未被隐藏的消息；图像消息即使没有文字也计 1 次'],
  ['排除项', `助手消息 ${q.assistantMessages} 条、其他分支消息 ${q.branchMessages} 条（其中分支用户发言 ${q.branchUsers} 条）、系统/工具/隐藏消息、思考与推理摘要；分支消息仍可在阅读器中展开阅读`],
  ['跨会话副本', `完全相同的会话副本 ${q.duplicateConversations} 份只处理一次；共享同一节点 ID 且消息内容一致的用户消息只计 1 次（重复 ${q.duplicateUsers} 次），证据归属按会话 ID 排序的第一个页面`],
  ['无有效时间', `${q.unknownTime} 条消息缺少有效时间戳，计入独立发言与分类，但不进入每日/每周/小时分布，也不用于证明跨日规律`],
  ['缺失或合成 ID', `缺少可信 ID 的条目 ${q.syntheticIds} 个，仅在会话内使用稳定键，不跨会话猜重`],
  ['新建会话', `创建时间无效 ${s.conversationCreation.invalid} 段；创建时间落在观察窗口之外 ${s.conversationCreation.outsideWindow} 段`],
  ['统计窗口含义', '只代表本次导出中可见的记录；导出空白日不能解释为确定没有使用'],
])}
</tbody></table>
</details>
</section>

<section id="daily">
<h2>2. 日趋势与活跃日历</h2>
${r.start ? `<p>观察窗口 <strong>${esc(r.start)} ~ ${esc(r.end)}</strong>，共 ${r.days} 个自然日，其中 ${r.activeDays} 天有独立用户发言；最长连续活跃 <strong>${r.longestStreak}</strong> 天。日均 ${esc(fmtNum(r.meanAll))} 条（按自然日），活跃日均 ${esc(fmtNum(r.meanActive))} 条。</p>
<div class="chart-scroll">${dailyChartSVG(s.daily)}</div>
<h3>活跃日历</h3>
<div class="chart-scroll">${calendarSVG(s.daily)}</div>
<p class="note">颜色越深表示当天独立用户发言越多。活跃日：${activeDates.length ? activeDates.map(d => `${esc(d.date)}（${d.count}）`).join('、') : '无'}。</p>
<details><summary>查看每日数据表</summary><table><thead><tr><th>日期</th><th>独立用户发言</th><th>参与对话数</th><th>新建会话</th></tr></thead><tbody>
${s.daily.map((d, i) => `<tr><td>${esc(d.date)}</td><td>${d.count}</td><td>${s.participation[i]?.conversations ?? 0}</td><td>${s.newConversations[i]?.count ?? 0}</td></tr>`).join('')}
</tbody></table></details>`
  : '<p class="empty">无有效日期：所有独立用户发言都缺少有效时间戳，因此不绘制日趋势、活跃日历和均值（不伪造日期）。</p>'}
</section>

<section id="heatmap">
<h2>3. 小时与星期分布</h2>
${r.start ? `<p>按所选时区 <strong>${esc(s.timezone)}</strong> 的本地时间分桶。最常出现的时段是 <strong>${String(maxHour.hour).padStart(2, '0')}:00</strong>（${maxHour.count} 次）；最常出现的星期是 <strong>${WEEKDAY_NAMES[maxWeekday.weekday]}</strong>（${maxWeekday.count} 次）。这里统计的是消息时间，不代表在线时长。</p>
<h3>小时分布（0–23 时）</h3>
<div class="chart-scroll">${hourHeatSVG(s.hours)}</div>
<h3>星期分布（周一为一周起点）</h3>
<div class="chart-scroll">${weekdaySVG(s.weekdays)}</div>
<details><summary>查看小时与星期数据表</summary><table><thead><tr><th>小时</th><th>次数</th></tr></thead><tbody>${s.hours.map(h => `<tr><td>${String(h.hour).padStart(2, '0')}:00</td><td>${h.count}</td></tr>`).join('')}</tbody></table><table><thead><tr><th>星期</th><th>次数</th></tr></thead><tbody>${s.weekdays.map(w => `<tr><td>${WEEKDAY_NAMES[w.weekday]}</td><td>${w.count}</td></tr>`).join('')}</tbody></table></details>`
  : '<p class="empty">无有效日期：无法计算小时与星期分布。</p>'}
</section>

<section id="labels">
<h2>4. 领域与目的（本地规则初分）</h2>
<p>每条独立用户消息分别判定一个领域和一个目的，规则基于中英文词组表与明确优先级；高特异短语优先，多类同强度冲突、仅有图片、长篇粘贴或“继续”等指代记为“未确定”。一条消息不会因为所在对话标题而被统一贴标签。百分比按最大余数法取整，合计 100%。</p>
<h3>领域分布</h3>
<div class="chart-scroll">${barsSVG(domEntries)}</div>
<table><thead><tr><th>领域</th><th>条数</th><th>占比</th></tr></thead><tbody>${domEntries.map(e => `<tr><td>${esc(e.label)}（${esc(e.key)}）</td><td>${e.count}</td><td>${e.percent}%</td></tr>`).join('')}</tbody></table>
<h3>目的分布</h3>
<div class="chart-scroll">${barsSVG(purEntries)}</div>
<table><thead><tr><th>目的</th><th>条数</th><th>占比</th></tr></thead><tbody>${purEntries.map(e => `<tr><td>${esc(e.label)}（${esc(e.key)}）</td><td>${e.count}</td><td>${e.percent}%</td></tr>`).join('')}</tbody></table>
<p class="note">适用语言：简体中文与英文关键词；其他语言或口语化表达更容易落入“未确定”。规则初分可能出错，逐条结果见 <code>labels.csv</code>。</p>
</section>

<section id="thinking">
<h2>5. 思维方式观察</h2>
<p class="note">只统计聊天提问中有明确措辞的信号；以下“在多个日期出现”要求至少 2 段独立归属的对话且至少 2 个已知日期都有命中，仅用于保守展示，不代表统计显著性或稳定人格特质。</p>
${groupHTML(thinkingObs, '未发现明确的思维信号（追问原理、要求验证、比较方案均为 0 次）。')}
</section>

<section id="learning">
<h2>6. 学习习惯观察</h2>
<p class="note">区分“请求、尝试、自述完成和实际掌握”：索题不等于完成，自述尝试不等于独立掌握，复习请求不代表已经记住。</p>
${groupHTML(learningObs, '未发现明确的学习习惯信号（索要练习、主动复习、自述尝试并请求反馈均为 0 次）。')}
</section>

<section id="suggestions">
<h2>7. 建议</h2>
${suggestions.length ? `<ul class="plain">${suggestions.map(o => `<li><strong>${esc(o.label)}：</strong>${esc(o.suggestion)}（依据：${esc(o.conversationCount)} 段对话、${esc(o.dateCount)} 个日期、${o.count} 次明确表达）</li>`).join('')}</ul>` : '<p class="empty">当前证据不足以给出个性化建议：没有信号同时在多个对话和多个日期出现。可以继续积累记录后再查看，或把它当作一次性事实而非模式。</p>'}
<p class="note">建议只针对本报告中有据可查的表达，不涉及能力评价、心理诊断或课程进度变更。</p>
</section>

<section id="method">
<h2>8. 方法与限制</h2>
<ul class="plain">
<li><strong>数据来源：</strong>本次导出中主线（current_node 沿 parent 回溯）上可见的 user 消息；助手回答、其他分支、系统/工具/隐藏消息、思考与推理摘要不进入用户统计。</li>
<li><strong>时间口径：</strong>使用消息自身的 create_time（Unix 秒）换算后，按 IANA 时区 ${esc(s.timezone)} 的本地日历拆分年月日与小时；null、空串或无效时间不会被当作 1970 年；周一为一周起点；窗口只含首尾自然日。</li>
<li><strong>分类口径：</strong>规则版本 ${esc(s.ruleVersion)}，中英文关键词加权；代码围栏、引用行、转述、长篇粘贴材料在分类前剔除；保留用户自己的短问题；未确定项不会被默认归入技术或学习。</li>
<li><strong>观察口径：</strong>统计明确措辞（为什么/原理、验证/反例、比较、出题/考我、复习/抽查、我试过/我的解法等）；一条消息对同一信号最多计 1 次，可同时命中多个信号；引文均为原文中连续、简短的片段，并跳过疑似密钥、邮箱、手机号等敏感片段。</li>
<li><strong>选择偏差：</strong>聊天记录更容易留下“求助”场景，不能据此推断你在其他时间的学习或工作方式；导出缺失的对话不在统计内。</li>
<li><strong>不做的事：</strong>不调用模型、不联网、不读取 API Key、不做心理诊断、不做能力评分、不推断实际掌握程度、不修改课程进度。</li>
<li><strong>证据不足：</strong>某信号只在单段对话或单个日期出现时只作为一次性事实展示；未检测到相反请求不代表不存在反例。</li>
</ul>
</section>

<footer>LocalChatArchive ${esc(s.generator.version)} · 本地规则分析 · 生成时间见 summary.json · 本页不加载任何脚本，不发起任何网络请求。</footer>
</div>
</body>
</html>
`;
}

// ---------------- Markdown report ----------------

function mdText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\\/g, '\\\\').replace(/[*_`\[\]|#]/g, m => '\\' + m)
    .replace(/\r?\n/g, ' ');
}

function mdLink(page, anchor, text) {
  return `[${text}](../${page}#${anchor})`;
}

function mdEvidence(evidence) {
  if (!evidence.length) return '- 命中消息中没有可安全展示的短引文。';
  return evidence.map(e => `- ${mdLink(e.page, e.anchor, '查看原话')}（${mdText(e.date || '无有效日期')}，${mdText(e.conversationId)}，节点 ${mdText(e.nodeId)}）：「${mdText(e.quote)}」`).join('\n');
}

function mdObservation(o) {
  const lines = [];
  lines.push(`### ${mdText(o.label)}（${o.multiDay ? '在多个日期出现' : '一次性或证据不足'}）`);
  lines.push('');
  lines.push(`- 可观察的表达：${mdText(o.observable)}`);
  lines.push(`- 频次与范围：命中 ${o.count} 次，涉及 ${o.conversationCount} 段对话、${o.dateCount} 个已知日期；引文显示 ${o.evidence.length}/${o.count}。`);
  lines.push(`- 结论：${mdText(o.statement)}`);
  lines.push('- 原话：');
  lines.push(mdEvidence(o.evidence).split('\n').map(l => '  ' + l).join('\n'));
  if (o.counterEvidence && o.counterEvidence.length) {
    lines.push(`- 情境差异（相反请求，${o.counterCount} 次）：`);
    lines.push(mdEvidence(o.counterEvidence).split('\n').map(l => '  ' + l).join('\n'));
  } else if (o.id === 'ask_principle') {
    lines.push('- 情境差异：未检测到“只要结论、不要解释”等明确相反请求；这不等于不存在反例。');
  }
  lines.push(`- 局限：${mdText(o.limits)}`);
  if (o.suggestion) lines.push(`- 可验证建议：${mdText(o.suggestion)}`);
  lines.push('');
  return lines.join('\n');
}

export function renderMarkdown(summary) {
  const s = summary;
  const q = s.quality;
  const r = s.range;
  const totalUsers = q.uniqueUsers;
  const domEntries = domainEntries(s.domains);
  const purEntries = purposeEntries(s.purposes);
  const activeDates = s.daily.filter(d => d.count > 0);
  const L = [];
  L.push('# 本地分析报告');
  L.push('');
  L.push(`> 由 LocalChatArchive ${s.generator.version} 在本机离线生成（规则版本 ${s.ruleVersion}，时区 ${s.timezone}）。未调用任何模型、在线服务或 API Key。返回：[聊天阅读器](../index.html)。`);
  L.push('');
  L.push('## 1. 范围与数据质量');
  L.push('');
  L.push('| 指标 | 数值 |');
  L.push('|---|---|');
  const rows = [
    ['独立用户发言', q.uniqueUsers],
    ['主线用户发言（含跨会话副本）', q.grossUsers],
    ['跨会话重复副本（只计一次）', q.duplicateUsers],
    ['无有效时间', q.unknownTime],
    ['分支用户发言（排除，仅阅读）', q.branchUsers],
    ['对话数', q.conversations],
    ['助手主线消息（排除）', q.assistantMessages],
    ['分支消息（排除）', q.branchMessages],
    ['完全相同的会话副本（去重）', q.duplicateConversations],
    ['缺失/合成 ID 数', q.syntheticIds],
    ['观察窗口', r.start ? `${r.start} ~ ${r.end}` : '无有效日期'],
    ['窗口天数 / 活跃日', `${r.days} / ${r.activeDays}`],
    ['最长连续活跃天数', r.longestStreak],
    ['日均发言（自然日）', fmtNum(r.meanAll)],
    ['活跃日均发言', fmtNum(r.meanActive)],
    ['创建时间无效的会话', s.conversationCreation.invalid],
    ['创建时间在窗口外的会话', s.conversationCreation.outsideWindow],
  ];
  for (const [k, v] of rows) L.push(`| ${mdText(k)} | ${mdText(v)} |`);
  L.push('');
  L.push(`排除项：助手消息 ${q.assistantMessages} 条、分支消息 ${q.branchMessages} 条（含分支用户发言 ${q.branchUsers} 条）、系统/工具/隐藏消息、思考与推理摘要均不进入用户分母。共享同一节点 ID 且内容一致的用户消息只计 1 次，证据归属按会话 ID 排序的第一个页面。`);
  L.push('');
  L.push('## 2. 每日趋势与活跃日历');
  L.push('');
  if (r.start) {
    L.push(`- 观察窗口：${r.start} 至 ${r.end}，含首尾 ${r.days} 个自然日；活跃日 ${r.activeDays} 天；最长连续活跃 ${r.longestStreak} 天。`);
    L.push(`- 日均 ${fmtNum(r.meanAll)} 条（自然日），活跃日均 ${fmtNum(r.meanActive)} 条。`);
    L.push(`- 活跃日：${activeDates.map(d => `${d.date}（${d.count}）`).join('、')}。`);
    L.push('');
    L.push('| 日期 | 独立用户发言 | 参与对话数 | 新建会话 |');
    L.push('|---|---|---|---|');
    for (let i = 0; i < s.daily.length; i++) L.push(`| ${s.daily[i].date} | ${s.daily[i].count} | ${s.participation[i]?.conversations ?? 0} | ${s.newConversations[i]?.count ?? 0} |`);
  } else {
    L.push('无有效日期：所有独立用户发言都缺少有效时间戳，因此不生成日趋势与均值。');
  }
  L.push('');
  L.push('## 3. 小时与星期分布');
  L.push('');
  if (r.start) {
    L.push(`按 ${s.timezone} 本地时间分桶；消息时间不代表在线时长。`);
    L.push('');
    L.push('| 小时 | 次数 |');
    L.push('|---|---|');
    for (const h of s.hours) L.push(`| ${String(h.hour).padStart(2, '0')}:00 | ${h.count} |`);
    L.push('');
    L.push('| 星期 | 次数 |');
    L.push('|---|---|');
    for (const w of s.weekdays) L.push(`| ${WEEKDAY_NAMES[w.weekday]} | ${w.count} |`);
  } else {
    L.push('无有效日期：无法计算小时与星期分布。');
  }
  L.push('');
  L.push('## 4. 领域与目的（本地规则初分）');
  L.push('');
  L.push(`规则版本 ${s.ruleVersion}，中英文词组表加权；每条独立用户消息分别判定，一条消息不会因对话标题被统一贴标签。未确定率：领域 ${s.domains.unknown}/${totalUsers}，目的 ${s.purposes.unknown}/${totalUsers}。百分比按最大余数法取整。`);
  L.push('');
  L.push('| 领域 | 条数 | 占比 |');
  L.push('|---|---|---|');
  for (const e of domEntries) L.push(`| ${mdText(e.label)}（${e.key}） | ${e.count} | ${e.percent}% |`);
  L.push('');
  L.push('| 目的 | 条数 | 占比 |');
  L.push('|---|---|---|');
  for (const e of purEntries) L.push(`| ${mdText(e.label)}（${e.key}） | ${e.count} | ${e.percent}% |`);
  L.push('');
  L.push('## 5. 思维方式观察');
  L.push('');
  const thinking = s.observations.filter(o => o.group === 'thinking' && o.count > 0);
  if (thinking.length) for (const o of thinking) L.push(mdObservation(o));
  else L.push('未发现明确的思维信号（追问原理、要求验证、比较方案均为 0 次）。');
  L.push('');
  L.push('## 6. 学习习惯观察');
  L.push('');
  const learning = s.observations.filter(o => o.group === 'learning' && o.count > 0);
  if (learning.length) for (const o of learning) L.push(mdObservation(o));
  else L.push('未发现明确的学习习惯信号（索要练习、主动复习、自述尝试并请求反馈均为 0 次）。');
  L.push('');
  L.push('## 7. 建议');
  L.push('');
  const suggestions = s.observations.filter(o => o.count > 0 && o.multiDay && o.suggestion);
  if (suggestions.length) for (const o of suggestions) L.push(`- **${mdText(o.label)}**：${mdText(o.suggestion)}（依据：${o.conversationCount} 段对话、${o.dateCount} 个日期、${o.count} 次明确表达）`);
  else L.push('当前证据不足以给出个性化建议：没有信号同时在多个对话和多个日期出现。');
  L.push('');
  L.push('## 8. 方法与限制');
  L.push('');
  L.push('- 数据来源：导出主线（current_node 沿 parent 回溯）上可见的 user 消息；助手回答、其他分支、系统/工具/隐藏消息、思考与推理摘要不进入用户统计。');
  L.push(`- 时间口径：使用消息自身 create_time 按 IANA 时区 ${s.timezone} 的本地日历拆分；null、空串或无效时间不当作 1970 年；周一为一周起点；窗口含首尾自然日。`);
  L.push(`- 分类口径：规则版本 ${s.ruleVersion}；分类前剔除代码围栏、引用行、转述和长篇粘贴材料；仅图片、“继续”等指代或没有依据时记为未确定；适用语言为简体中文与英文关键词。`);
  L.push('- 观察口径：只统计明确措辞；同一消息对同一信号最多计 1 次，可命中多个信号；引文取自原文连续短片段并跳过疑似密钥、邮箱、手机号等敏感内容；“在多个日期出现”要求至少 2 段独立归属对话且至少 2 个已知日期都有命中，不构成统计显著性或人格判断。');
  L.push('- 选择偏差：聊天记录更容易留下求助场景；导出空白日不能解释为确定没有使用；缺失对话不在统计内。');
  L.push('- 不做的事：不调用模型、不联网、不读取 API Key、不做心理诊断、不做能力评分、不推断实际掌握程度、不修改课程进度。');
  L.push('');
  L.push('## 9. 来源与文件');
  L.push('');
  L.push('- `summary.json`：完整统计、分类、观察与证据（schemaVersion 1）。');
  L.push('- `daily.csv`：每日独立用户发言频率。');
  L.push('- `labels.csv`：每条独立用户消息的两轴分类、规则 ID 与不确定原因（不含正文）。');
  L.push('- 原话链接均指向 `../pages/<页面>.html#<锚点>`，可在离线阅读器中定位。');
  L.push('');
  return L.join('\n');
}

// ---------------- CSV ----------------

export function csvField(value) {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function renderDailyCSV(summary) {
  const lines = ['date,count'];
  for (const d of summary.daily) lines.push(`${csvField(d.date)},${csvField(d.count)}`);
  return lines.join('\n') + '\n';
}

export function renderLabelsCSV(labels) {
  const header = ['sourceKey', 'conversationId', 'nodeId', 'messageId', 'time', 'date', 'domain', 'domainRule', 'purpose', 'purposeRule', 'uncertain'];
  const lines = [header.join(',')];
  for (const l of labels) {
    lines.push([l.sourceKey, l.conversationId, l.nodeId, l.messageId ?? '', l.time, l.date, l.domain, l.domainRule, l.purpose, l.purposeRule, l.uncertain.join(';')].map(csvField).join(','));
  }
  return lines.join('\n') + '\n';
}

export function renderInsights({ summary, labels, annual, guide: showGuide }) {
  return {
    html: renderHTML(summary, !!annual, showGuide),
    markdown: renderMarkdown(summary),
    dailyCsv: renderDailyCSV(summary),
    labelsCsv: renderLabelsCSV(labels),
  };
}
