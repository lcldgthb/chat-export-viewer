// Deterministic request plan: batch packing, token estimation, cost estimate, limits and
// frozen request bodies. No network and no API key are involved here.

import { ANNUAL_VERSION, annualMessages } from './annual.mjs';
import crypto from 'node:crypto';
import { AiError } from './errors.mjs';
import { PROMPT_VERSION, BATCH_SYSTEM_PROMPT, SYNTHESIS_SYSTEM_PROMPT, buildBatchMessages, buildSynthesisMessages } from './prompts.mjs';

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const jsonBytes = value => Buffer.byteLength(JSON.stringify(value), 'utf8');

export const DEFAULT_LIMITS = {
  maxRequests: 4,
  maxInputBytes: 12000,
  maxOutputTokens: 2048,
  maxTotalTokens: 24000,
  limitField: 'max_completion_tokens',
};

/**
 * Local token estimate without a service tokenizer:
 * each CJK/full-width character counts as 1 token, other characters as 1/4 token.
 * Clearly an estimate (actual tokenization may differ by ±30% or more).
 */
export function estimateTokens(text) {
  let cjk = 0, other = 0;
  for (const ch of String(text ?? '')) {
    const cp = ch.codePointAt(0);
    if ((cp >= 0x2e80 && cp <= 0x9fff) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xffef)) cjk++;
    else other++;
  }
  return Math.max(1, cjk + Math.ceil(other / 4));
}

export function estimateMessagesTokens(messages) {
  let total = 3;
  for (const m of messages) total += estimateTokens(m.content) + 4;
  return total;
}

export function computeCost(estInputTokens, maxOutputTokens, pricing) {
  if (!pricing || !pricing.known) return null;
  const amount = (estInputTokens * pricing.priceInput + maxOutputTokens * pricing.priceOutput) / 1e6;
  return { amount, currency: pricing.currency };
}

/** Split text into contiguous chunks whose JSON-escaped byte size is <= maxBytes. */
export function splitTextByJsonBytes(text, maxBytes) {
  const s = String(text ?? '');
  if (jsonBytes(s) - 2 <= maxBytes) return [s];
  const parts = [];
  let cur = '';
  const flush = () => { if (cur) { parts.push(cur); cur = ''; } };
  for (const ch of s) {
    const candidate = cur + ch;
    if (cur && jsonBytes(candidate) - 2 > maxBytes) {
      // Prefer breaking after sentence punctuation or whitespace near the end of the chunk.
      const boundary = Math.max(cur.lastIndexOf('。'), cur.lastIndexOf('！'), cur.lastIndexOf('？'), cur.lastIndexOf('；'), cur.lastIndexOf('\n'), cur.lastIndexOf(' '), cur.lastIndexOf('. '));
      if (boundary > Math.floor(cur.length * 0.5)) {
        const head = cur.slice(0, boundary + 1);
        const tail = cur.slice(boundary + 1) + ch;
        parts.push(head.trimEnd());
        cur = tail;
      } else { flush(); cur = ch; }
    } else cur = candidate;
  }
  flush();
  return parts.filter(p => p.length > 0);
}

function makeBatchBody(batchId, items, options) {
  return JSON.stringify({
    model: options.model,
    messages: buildBatchMessages({ batchId, items }),
    stream: false,
    [options.limitField]: options.maxOutputTokens,
  });
}

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}

/**
 * Build the frozen round-1 request plan for the selected included messages.
 * @param {object} context loaded AI context
 * @param {object} selection result of selectMessages()
 * @param {object} options {url, model, limitField, maxRequests, maxInputBytes, maxOutputTokens, maxTotalTokens, pricing, maxCost}
 */
export function buildPlan({ context, selection, options }) {
  const included = selection.includedMessages;
  const annual = selection.annual;
  const promptVersion = annual ? ANNUAL_VERSION : PROMPT_VERSION;
  const errors = [];
  const convCodes = new Map();
  for (const m of included) {
    if (!convCodes.has(m.user.conversationId)) convCodes.set(m.user.conversationId, 'C' + (convCodes.size + 1));
  }
  const knownDates = [...new Set(included.map(m => m.user.date).filter(Boolean))].sort();
  const periodMap = new Map(knownDates.map((d, i) => [d, 'D' + (i + 1)]));

  const emptyBodyBytes = Buffer.byteLength(makeBatchBody('B01', [], options), 'utf8');
  const available = options.maxInputBytes - emptyBodyBytes;
  if (!annual && available < 64) throw new AiError('--max-input-bytes 太小，无法容纳系统提示和单条消息；请显式调大该限额', 'USAGE');
  const itemTextLimit = Math.max(8, available - 160);

  // Split base fragments into transport parts that can fit a single-item request.
  const queue = [];
  for (const msg of included) {
    const conversation = convCodes.get(msg.user.conversationId);
    const period = msg.user.date ? (periodMap.get(msg.user.date) || 'unknown') : 'unknown';
    const parts = [];
    for (const f of msg.fragments) {
      if (annual) parts.push(f.text);
      else for (const piece of splitTextByJsonBytes(f.text, itemTextLimit)) parts.push(piece);
    }
    queue.push({ ref: msg.ref, conversation, period, parts });
  }

  const rawBatches = [];
  let current = null;
  const nextBatchId = () => 'B' + String(rawBatches.length + 1).padStart(2, '0');
  const closeCurrent = () => { if (current && current.items.length) { rawBatches.push(current); current = null; } };
  const startNew = () => { current = { batchId: nextBatchId(), items: [] }; };

  const addPart = (entry, text) => {
    for (let guard = 0; guard < 100; guard++) {
      if (!current) startNew();
      const existing = current.items.find(it => it.ref === entry.ref);
      let candidateItems;
      if (existing) {
        candidateItems = current.items.map(it => it.ref === entry.ref ? { ...it, text: it.text + '\n' + text } : it);
      } else {
        candidateItems = [...current.items, { ref: entry.ref, conversation: entry.conversation, period: entry.period, text }];
      }
      const bytes = Buffer.byteLength(makeBatchBody(current.batchId, candidateItems, options), 'utf8');
      if (bytes <= options.maxInputBytes) {
        current.items = candidateItems;
        return;
      }
      if (current.items.length) { closeCurrent(); continue; }
      // Single part too large even in an empty batch: split it further at a safe boundary.
      const half = Math.max(8, Math.floor((jsonBytes(text) - 2) / 2));
      const pieces = splitTextByJsonBytes(text, half);
      if (pieces.length <= 1) throw new AiError('--max-input-bytes 太小，无法容纳单条消息；请显式调大该限额', 'USAGE');
      // Replace this part with its pieces and process them one by one.
      for (const p of pieces.slice(0, -1)) addPart(entry, p);
      text = pieces[pieces.length - 1];
    }
    throw new AiError('无法把消息装入请求批次，请检查 --max-input-bytes 限额', 'USAGE');
  };

  if (annual) {
    rawBatches.push({batchId:'B01',items:queue.map(({ref,conversation,period,parts})=>({ref,conversation,period,text:parts.join('')}))});
  } else for (const entry of queue) {
    for (const part of entry.parts) addPart(entry, part);
  }
  closeCurrent();

  const pricing = options.pricing || { known: false };
  const batches = rawBatches.map(b => {
    const messages = annual ? annualMessages(b.items,annual.metrics) : buildBatchMessages({ batchId: b.batchId, items: b.items });
    const body = annual ? JSON.stringify({model:options.model,messages,stream:false,[options.limitField]:options.maxOutputTokens}) : makeBatchBody(b.batchId, b.items, options);
    if (annual && Buffer.byteLength(body)>options.maxInputBytes) errors.push({code:'annual_bytes', message:'年度请求超过字节上限，请排除部分选摘或调大 --max-input-bytes'});
    const bodyBytes = Buffer.byteLength(body, 'utf8');
    const estInputTokens = estimateMessagesTokens(messages);
    const reservedTokens = estInputTokens + options.maxOutputTokens;
    return {
      batchId: b.batchId,
      refs: [...new Set(b.items.map(it => it.ref))],
      items: b.items,
      body, bodyBytes, bodySha256: sha256(body),
      estInputTokens, maxOutputTokens: options.maxOutputTokens, reservedTokens,
      costEstimate: computeCost(estInputTokens, options.maxOutputTokens, pricing),
    };
  });

  const round1Requests = batches.length;
  const round1Tokens = batches.reduce((s, b) => s + b.reservedTokens, 0);
  const round1Cost = pricing.known ? batches.reduce((s, b) => s + b.costEstimate.amount, 0) : null;

  const synthInputTokens = estimateTokens(SYNTHESIS_SYSTEM_PROMPT) + 320 + included.length * 26 + batches.length * 110;
  const synthesisReserve = annual ? {reservedTokens:0, estInputTokens:0, costEstimate:computeCost(0,0,pricing)} : {
    estInputTokens: synthInputTokens,
    maxOutputTokens: options.maxOutputTokens,
    reservedTokens: synthInputTokens + options.maxOutputTokens,
    costEstimate: computeCost(synthInputTokens, options.maxOutputTokens, pricing),
  };

  if (options.maxCost != null && !pricing.known) errors.push({ code: 'max_cost_without_price', message: '设置了 --max-cost 但缺少经核实的输入/输出单价或币种，禁止发送' });
  if (round1Requests > options.maxRequests) errors.push({ code: 'max_requests_exceeded', message: `需要 ${round1Requests} 个批次的请求，超过 --max-requests ${options.maxRequests}；请缩小选区或显式调大限额` });
  if (round1Tokens > options.maxTotalTokens) errors.push({ code: 'max_total_tokens_exceeded', message: `批次预留 ${round1Tokens} tokens 超过 --max-total-tokens ${options.maxTotalTokens}；请缩小选区或显式调大限额` });
  if (pricing.known && options.maxCost != null && round1Cost > options.maxCost + 1e-9) errors.push({ code: 'max_cost_exceeded', message: '批次估算费用超过 --max-cost 上限；请缩小选区或显式调大限额' });

  let synthesis = { available: false, reason: null };
  if (!annual && !errors.length) {
    const remainingRequests = options.maxRequests - round1Requests;
    const remainingTokens = options.maxTotalTokens - round1Tokens;
    const remainingCost = pricing.known && options.maxCost != null ? options.maxCost - round1Cost : null;
    if (remainingRequests < 1) synthesis = { available: false, reason: 'max_requests' };
    else if (remainingTokens < synthesisReserve.reservedTokens) synthesis = { available: false, reason: 'max_total_tokens' };
    else if (remainingCost != null && synthesisReserve.costEstimate.amount > remainingCost + 1e-9) synthesis = { available: false, reason: 'max_cost' };
    else synthesis = { available: true, reason: null };
  }

  const selectionHash = sha256(JSON.stringify({
    timezone: context.timezone,
    messages: selection.messages.map(m => ({
      ref: m.ref, status: m.status, reasons: m.reasons,
      fragments: m.fragments.map(f => f.text),
      excludedFragments: m.excludedFragments,
    })),
    userExcluded: selection.userExcluded,
    filters: selection.filters,
  }));
  const planHash = sha256(canonical({
    version: 1,
    endpoint: options.url.endpoint,
    root: options.url.root,
    model: options.model,
    limitField: options.limitField,
    maxOutputTokens: options.maxOutputTokens,
    maxRequests: options.maxRequests,
    maxInputBytes: options.maxInputBytes,
    maxTotalTokens: options.maxTotalTokens,
    promptVersion,
    timeoutMs: options.timeoutMs || 60000,
    sourceFingerprint: context.sourceFingerprint,
    archiveFingerprint: context.archiveFingerprint,
    timezone: context.timezone,
    selectionHash,
    batches: batches.map(b => ({ batchId: b.batchId, bodySha256: b.bodySha256, bodyBytes: b.bodyBytes, estInputTokens: b.estInputTokens, reservedTokens: b.reservedTokens })),
    synthesisReserve,
    pricing: { priceInput: pricing.known ? pricing.priceInput : null, priceOutput: pricing.known ? pricing.priceOutput : null, currency: pricing.known ? pricing.currency : null },
    maxCost: options.maxCost,
  }));

  return {
    endpoint: options.url.endpoint,
    root: options.url.root,
    host: options.url.host,
    path: options.url.path,
    model: options.model,
    limitField: options.limitField,
    maxOutputTokens: options.maxOutputTokens,
    maxRequests: options.maxRequests,
    maxInputBytes: options.maxInputBytes,
    maxTotalTokens: options.maxTotalTokens,
    promptVersion,
    timeoutMs: options.timeoutMs || 60000,
    timezone: context.timezone,
    sourceFingerprint: context.sourceFingerprint,
    archiveFingerprint: context.archiveFingerprint,
    selectionHash,
    pricing: {
      known: !!pricing.known,
      priceInput: pricing.known ? pricing.priceInput : null,
      priceOutput: pricing.known ? pricing.priceOutput : null,
      currency: pricing.known ? pricing.currency : null,
    },
    maxCost: options.maxCost,
    batches,
    synthesisReserve,
    synthesis,
    round1: { requests: round1Requests, reservedTokens: round1Tokens, costEstimate: round1Cost == null ? null : { amount: round1Cost, currency: pricing.currency } },
    errors,
    planHash,
    confirmationPhrase: '确认-' + planHash.slice(0, 8).toUpperCase(),
    codenames: { conversationCodes: [...convCodes.values()], periodCount: knownDates.length },
  };
}

/** Build the exact synthesis request after round 1 has verified results. */
export function buildSynthesisRequest({ plan, metrics, candidates, allowedRefs }) {
  const messages = buildSynthesisMessages({ metrics, candidates, allowedRefs });
  const body = JSON.stringify({
    model: plan.model,
    messages,
    stream: false,
    [plan.limitField]: plan.maxOutputTokens,
  });
  const bodyBytes = Buffer.byteLength(body, 'utf8');
  if (bodyBytes > plan.maxInputBytes) return { ok: false, reason: 'max_input_bytes_exceeded' };
  const estInputTokens = estimateMessagesTokens(messages);
  const reservedTokens = estInputTokens + plan.maxOutputTokens;
  const costEstimate = plan.pricing.known ? computeCost(estInputTokens, plan.maxOutputTokens, plan.pricing) : null;
  const bodySha256 = sha256(body);
  const hash = sha256(canonical({ planHash: plan.planHash, bodySha256, estInputTokens, reservedTokens }));
  return {
    ok: true, body, bodyBytes, bodySha256,
    estInputTokens, maxOutputTokens: plan.maxOutputTokens, reservedTokens, costEstimate,
    confirmationPhrase: '确认-' + hash.slice(0, 8).toUpperCase(),
    hash,
  };
}
