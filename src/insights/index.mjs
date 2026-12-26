// Offline insights orchestrator: normalize → aggregate → classify → observe → render.
// Deterministic: the same conversations + timezone always produce identical summary/CSV/HTML/MD.

import { computeAnnual } from '../annual/stats.mjs';
import { annualFiles } from '../annual/render.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { normalize } from './normalize.mjs';
import { aggregate } from './aggregate.mjs';
import { classifyUser, DOMAINS, PURPOSES, RULE_VERSION } from './classify.mjs';
import { observe } from './observe.mjs';
import { renderInsights } from './renderReport.mjs';

export const VERSION = '1.0.0';

export function computeInsights(conversations, options = {}) {
  const { timezone } = options;
  const normalized = normalize(conversations, {
    timezone,
    duplicateConversations: options.duplicateConversations || 0,
    inputSyntheticIds: options.inputSyntheticIds || 0,
  });
  const agg = aggregate(normalized);
  const labels = normalized.users.map(u => classifyUser(u));
  const domains = Object.fromEntries(DOMAINS.map(d => [d, 0]));
  const purposes = Object.fromEntries(PURPOSES.map(p => [p, 0]));
  for (const l of labels) { domains[l.domain]++; purposes[l.purpose]++; }
  const observations = observe(normalized);

  const summary = {
    schemaVersion: 1,
    generator: { name: 'LocalChatArchive', version: VERSION, mode: 'offline-rules', modelUsed: false },
    ruleVersion: RULE_VERSION,
    timezone,
    quality: normalized.quality,
    range: agg.range,
    daily: agg.daily,
    weekly: agg.weekly,
    monthly: agg.monthly,
    hours: agg.hours,
    weekdays: agg.weekdays,
    participation: agg.participation,
    newConversations: agg.newConversations,
    conversationCreation: agg.conversationCreation,
    domains,
    purposes,
    observations,
    notes: [
      '本报告仅基于本次导出中主线可见的用户消息，由本地规则计算，未调用模型或网络。',
      '分类为本地规则初分，可能出错；未确定项不会被默认归入任何领域或目的。',
      '观察信号只代表聊天中的表达方式，不代表能力、性格或实际掌握程度。',
    ],
  };
  return options.annual ? { summary, labels, annual:computeAnnual(normalized,labels) } : { summary, labels };
}

export function writeInsights({ conversations, timezone, outputDir, annual = false, duplicateConversations = 0, inputSyntheticIds = 0 }) {
  const result = computeInsights(conversations, { timezone, annual, duplicateConversations, inputSyntheticIds });
  const { summary, labels } = result;
  const rendered = renderInsights({ ...result, guide: true });
  if (annual) {
    const annualDir = path.join(outputDir, 'annual');
    fs.mkdirSync(annualDir);
    const demo = conversations.length>0 && conversations.every(c=>c.annualDemo===true);
    for (const [name,contents] of Object.entries(annualFiles(result.annual,{demo}))) {
      fs.writeFileSync(path.join(annualDir,name),contents);
    }
  }
  const dir = path.join(outputDir, 'insights');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), rendered.html);
  fs.writeFileSync(path.join(dir, 'report.md'), rendered.markdown);
  fs.writeFileSync(path.join(dir, 'daily.csv'), rendered.dailyCsv);
  fs.writeFileSync(path.join(dir, 'labels.csv'), rendered.labelsCsv);
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({ ...summary, generatedAt: new Date().toISOString() }, null, 2) + '\n');
  return { ...result, rendered };
}
