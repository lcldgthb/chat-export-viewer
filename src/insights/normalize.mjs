// Normalize raw conversations into main-line user messages with stable attribution,
// deduplication of shared prefix nodes and timezone-aware local dates.

import { buildModels } from '../model.mjs';
import { localDateTime, localParts, parseTimestamp, isValidTimezone } from '../time.mjs';
import { cleanUserText } from './classify.mjs';

export class InsightError extends Error {}

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}

function extractParts(msg) {
  const parts = Array.isArray(msg.content?.parts) ? msg.content.parts : [];
  const strings = [];
  let images = 0, unknownParts = 0;
  const attachmentIds = [];
  for (const p of parts) {
    if (typeof p === 'string') strings.push(p);
    else if (p && typeof p === 'object' && p.content_type === 'image_asset_pointer' && p.asset_pointer) {
      images++;
      attachmentIds.push('img:' + String(p.asset_pointer));
    } else if (p && typeof p === 'object') {
      unknownParts++;
      attachmentIds.push('part:' + String(p.content_type || ''));
    }
  }
  for (const a of msg.metadata?.attachments || []) {
    if (a && a.id) attachmentIds.push('att:' + String(a.id));
  }
  return { rawText: strings.join('\n'), images, unknownParts, attachmentIds };
}

/**
 * @param {object[]} conversations raw conversations (already conversation-ID deduped by loader)
 * @param {{ timezone: string, duplicateConversations?: number, inputSyntheticIds?: number }} options
 */
export function normalize(conversations, options = {}) {
  const timezone = options.timezone;
  if (!isValidTimezone(timezone)) throw new InsightError(`无效时区：${String(timezone).slice(0, 60)}`);
  const models = buildModels(conversations);
  const sorted = models.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const users = [];
  const seenNodes = new Map(); // nodeId -> { signature, conversationId }
  let grossUsers = 0, duplicateUsers = 0, unknownTime = 0;
  let branchUsers = 0, assistantMessages = 0, branchMessages = 0, syntheticIds = options.inputSyntheticIds || 0;

  const byId = new Map(conversations.map(c => [c.id ?? c.conversation_id, c]));
  const conversationsSummary = sorted.map(model => {
    const conv = byId.get(model.id);
    const createdMs = parseTimestamp(conv?.create_time);
    let createdDate = null;
    if (createdMs != null) createdDate = localParts(createdMs, timezone).date;
    let userCount = 0;
    for (const entry of model.main) {
      const msg = entry.message;
      const role = msg.author?.role;
      if (role === 'assistant') { assistantMessages++; continue; }
      if (role !== 'user') continue;
      grossUsers++;
      // Only an explicit node.id inside a conversation with a real ID is a trustworthy
      // cross-conversation identity. Mapping-key fallbacks (e.g. "n") are local to this conversation.
      const trustedNodeId = !model.syntheticId && entry.hasExplicitNodeId ? entry.nodeId : null;
      if (!trustedNodeId && !model.syntheticId) syntheticIds++;
      const parts = extractParts(msg);
      const timestampRaw = msg.create_time ?? null;
      const signature = canonical({
        messageId: msg.id ?? null,
        role,
        timestamp: timestampRaw,
        contentType: msg.content?.content_type ?? null,
        parts: msg.content?.parts ?? null,
        attachments: parts.attachmentIds,
      });
      if (trustedNodeId) {
        const prev = seenNodes.get(trustedNodeId);
        if (prev) {
          if (prev.conversationId === model.id) {
            throw new InsightError(`节点 ID 冲突：${trustedNodeId} 在会话 ${model.id} 内重复出现，已停止分析`);
          }
          if (prev.signature !== signature) {
            throw new InsightError(`节点 ID 冲突：${trustedNodeId} 在会话 ${prev.conversationId} 与 ${model.id} 中内容不一致，已停止分析`);
          }
          duplicateUsers++;
          continue;
        }
        seenNodes.set(trustedNodeId, { signature, conversationId: model.id });
      }
      const timestamp = parseTimestamp(msg.create_time);
      let date = null, hour = null;
      if (timestamp != null) {
        const p = localParts(timestamp, timezone);
        date = p.date; hour = p.hour;
      } else unknownTime++;
      const flags = {
        hasImage: parts.images > 0,
        emptyText: parts.rawText.trim() === '',
        hasUnknownParts: parts.unknownParts > 0,
        syntheticId: !trustedNodeId,
      };
      const cleaned = cleanUserText(parts.rawText, flags);
      userCount++;
      users.push({
        conversationId: model.id,
        nodeId: entry.nodeId,
        messageId: msg.id ?? null,
        role: 'user',
        timestamp,
        localTime: timestamp == null ? '' : localDateTime(timestamp, timezone),
        date,
        hour,
        page: model.page,
        anchor: entry.anchor,
        rawText: parts.rawText,
        analysisText: cleaned.text,
        segments: cleaned.segments,
        cleanReason: cleaned.reason,
        flags,
      });
    }
    branchMessages += model.branches.length;
    branchUsers += model.branches.filter(b => b.message.author?.role === 'user').length;
    return {
      id: model.id,
      title: model.title,
      page: model.page,
      createdMs,
      createdDate,
      updateMs: parseTimestamp(conv?.update_time),
      userMessages: model.counts.userMessages,
      assistantMessages: model.counts.assistantMessages,
      branchMessages: model.counts.branchMessages,
    };
  });

  const quality = {
    conversations: models.length,
    pages: models.length,
    grossUsers,
    duplicateUsers,
    uniqueUsers: users.length,
    unknownTime,
    branchUsers,
    assistantMessages,
    branchMessages,
    duplicateConversations: options.duplicateConversations || 0,
    syntheticIds,
  };
  return { timezone, models, users, conversations: conversationsSummary, quality };
}
