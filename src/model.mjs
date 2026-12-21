// Conversation structure: main chain, readable nodes, branch nodes and stable anchors.
// Shared by the reader builder and the optional insights pipeline so anchors never drift.

import crypto from 'node:crypto';

export class ModelError extends Error {}

const SAFE_PAGE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

export function conversationIdOf(conv) {
  return typeof conv?.id === 'string' && conv.id ? conv.id : (typeof conv?.conversation_id === 'string' ? conv.conversation_id : '');
}

export function pageFileForId(id, usedLower) {
  let base;
  if (SAFE_PAGE_ID.test(id) && id !== '.' && id !== '..') base = id;
  else base = 'conv-' + crypto.createHash('sha256').update(String(id)).digest('hex').slice(0, 16);
  let name = `${base}.html`;
  if (usedLower.has(name.toLowerCase())) {
    const suffix = crypto.createHash('sha256').update(String(id)).digest('hex').slice(0, 8);
    name = `${base}-${suffix}.html`;
    let n = 2;
    while (usedLower.has(name.toLowerCase())) name = `${base}-${suffix}-${n++}.html`;
  }
  usedLower.add(name.toLowerCase());
  return `pages/${name}`;
}

export function readableNode(node) {
  const m = node?.message;
  if (!m || typeof m !== 'object') return false;
  const role = m.author?.role;
  if (role !== 'user' && role !== 'assistant') return false;
  const ctype = m.content?.content_type;
  if (ctype !== 'text' && ctype !== 'multimodal_text') return false;
  if (m.metadata?.is_visually_hidden_from_conversation === true) return false;
  return true;
}

/**
 * Follow current_node → parent and reverse. Throws on cycles and broken parent links.
 * An empty conversation (no current_node / empty mapping) is a valid empty set.
 */
export function mainChain(conv) {
  const map = conv?.mapping;
  if (map == null) {
    if (conv?.current_node == null) return [];
    throw new ModelError(`对话 ${conversationIdOf(conv) || '(未知)'} 缺少 mapping，无法还原主线`);
  }
  if (typeof map !== 'object' || Array.isArray(map)) throw new ModelError(`对话 ${conversationIdOf(conv) || '(未知)'} 的 mapping 格式无效`);
  let cur = conv.current_node;
  const chain = [];
  const seen = new Set();
  while (cur != null && cur !== '') {
    const node = map[cur];
    if (!node) throw new ModelError(`对话 ${conversationIdOf(conv) || '(未知)'} 的主线断链：找不到节点 ${String(cur).slice(0, 80)}`);
    if (seen.has(cur)) throw new ModelError(`对话 ${conversationIdOf(conv) || '(未知)'} 的主线存在节点循环`);
    seen.add(cur);
    if (node.message == null) {
      // Structural nodes without a message (rare) are skipped but still walked.
      chain.unshift({ key: cur, node });
    } else if (typeof node.message !== 'object') {
      throw new ModelError(`对话 ${conversationIdOf(conv) || '(未知)'} 的节点 ${String(cur).slice(0, 80)} 消息格式无效`);
    } else {
      chain.unshift({ key: cur, node });
    }
    cur = node.parent;
  }
  return chain;
}

/**
 * Build the structural model for every conversation.
 * Returns models in the same order as the input array.
 */
export function buildModels(conversations) {
  const usedLower = new Set();
  // Assign page names in a deterministic order independent of catalog sorting.
  const pageById = new Map();
  const sortedIds = conversations.map(c => conversationIdOf(c)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const id of sortedIds) if (!pageById.has(id)) pageById.set(id, pageFileForId(id, usedLower));

  return conversations.map(conv => {
    const id = conversationIdOf(conv);
    if (!id) throw new ModelError('存在没有会话 ID 的对话');
    const chain = mainChain(conv);
    const map = conv.mapping && typeof conv.mapping === 'object' && !Array.isArray(conv.mapping) ? conv.mapping : {};
    const onMain = new Set(chain.map(e => e.key));
    const main = [];
    const excluded = { thoughts: 0, reasoningRecapAttached: 0, other: 0 };
    let pendingRecap = '';
    for (const entry of chain) {
      const node = entry.node;
      const m = node.message;
      if (!m) { excluded.other++; continue; }
      const role = m.author?.role;
      const ctype = m.content?.content_type;
      if (role === 'assistant' && ctype === 'thoughts') { excluded.thoughts++; continue; }
      if (role === 'assistant' && ctype === 'reasoning_recap') {
        const text = m.content?.content || (Array.isArray(m.content?.parts) ? m.content.parts.filter(p => typeof p === 'string').join('\n') : '') || '';
        if (text) { pendingRecap = text; excluded.reasoningRecapAttached++; }
        continue;
      }
      if (!readableNode(node)) { excluded.other++; continue; }
      const hasExplicitNodeId = typeof node.id === 'string' && node.id.length > 0;
      const nodeId = hasExplicitNodeId ? node.id : entry.key;
      const isAssistant = role === 'assistant';
      main.push({
        nodeId, key: entry.key, hasExplicitNodeId, parent: node.parent ?? null, node, message: m, anchor: `m${main.length}`,
        recap: isAssistant && pendingRecap ? pendingRecap : '',
      });
      if (isAssistant) pendingRecap = '';
    }
    const branchEntries = [];
    for (const [key, node] of Object.entries(map)) {
      if (onMain.has(key) || !node || typeof node !== 'object') continue;
      if (!node.message) continue;
      if (!readableNode(node)) continue;
      const hasExplicitNodeId = typeof node.id === 'string' && node.id.length > 0;
      branchEntries.push({ nodeId: hasExplicitNodeId ? node.id : key, key, hasExplicitNodeId, parent: node.parent ?? null, node, message: node.message });
    }
    branchEntries.sort((a, b) => {
      const ta = Number.isFinite(a.message.create_time) ? a.message.create_time : 0;
      const tb = Number.isFinite(b.message.create_time) ? b.message.create_time : 0;
      return ta - tb || (a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0);
    });
    const branches = branchEntries.map((e, i) => ({ ...e, anchor: `b${i}` }));
    return {
      id,
      title: typeof conv.title === 'string' && conv.title ? conv.title : '未命名对话',
      createTime: conv.create_time ?? null,
      updateTime: conv.update_time ?? null,
      page: pageById.get(id),
      syntheticId: conv.__syntheticConversationId === true,
      main,
      branches,
      excluded,
      counts: {
        userMessages: main.filter(e => e.message.author?.role === 'user').length,
        assistantMessages: main.filter(e => e.message.author?.role === 'assistant').length,
        branchMessages: branches.length,
        branchUserMessages: branches.filter(e => e.message.author?.role === 'user').length,
      },
    };
  });
}
