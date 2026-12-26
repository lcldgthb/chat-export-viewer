// Offline archive builder: renders conversations into self-contained static pages,
// catalog/search indexes, local vendor assets and validation.json.

import fs from 'node:fs';
import { guide, guideCss, artNotice } from './guide.mjs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as marked from 'marked';
import hljs from 'highlight.js/lib/common';
import { compileDIL } from '../dil-compile.mjs';
import { createDILRenderer, escapeHTML } from '../dil-render.mjs';
import { createMarkdown } from '../markdown-adapter.mjs';
import { createReferenceHandler } from '../citation.mjs';
import { createAttachmentStore, isActiveAttachmentType, isImageAttachmentType } from '../attachments.mjs';
import { buildModels } from './model.mjs';
import { localDateTime, parseTimestamp } from './time.mjs';
import { writeInsights } from './insights/index.mjs';

const PACKAGE_VERSION = '3.0.0';

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(from, to);
    else if (entry.isFile()) fs.copyFileSync(from, to);
  }
}

function bump(obj, key, n = 1) { obj[key] = (obj[key] || 0) + n; }

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function normalizeNewlines(text) { return String(text).replace(/\r\n?/g, '\n'); }

export function renderUserText(text, markdownEngine) {
  const post = [];
  const saved = [];
  const stashSaved = value => `\uE000S${saved.push(value) - 1}\uE001`;
  const stashPost = (kind, value) => `\uE000Q${post.push({ kind, value }) - 1}\uE001`;
  let s = normalizeNewlines(text);
  const lines = s.split('\n');
  const out = [];
  let fence = null, block = [];
  const openRe = /^[ \t]*(`{3,}|~{3,})(.*)$/;
  const closeRe = open => new RegExp('^[ \\t]*' + (open.ch === '`' ? '`' : '~') + '{' + open.len + ',}[ \\t]*$');
  for (const line of lines) {
    if (!fence) {
      const m = openRe.exec(line);
      if (m && !(m[1][0] === '`' && m[2].includes('`'))) { fence = { ch: m[1][0], len: m[1].length, close: closeRe({ ch: m[1][0], len: m[1].length }) }; block = [line]; }
      else out.push(line);
    } else {
      block.push(line);
      if (fence.close.test(line)) { out.push(stashSaved(block.join('\n'))); fence = null; block = []; }
    }
  }
  if (fence) out.push(stashSaved(block.join('\n')));
  s = out.join('\n');
  s = s.replace(/(`+)(?!`)([^\n]*?[^`])\1(?!`)/g, v => stashSaved(v));
  s = s.replace(/\\\[[\s\S]*?\\\]/g, v => stashPost('math', v));
  s = s.replace(/\$\$[\s\S]*?\$\$/g, v => stashPost('math', v));
  s = s.replace(/\\\([\s\S]*?\\\)/g, v => stashPost('math', v));
  const restoreSaved = v => v.replace(/\uE000S(\d+)\uE001/g, (_, i) => saved[Number(i)]);
  const markdownInput = restoreSaved(s);
  const html = markdownEngine(markdownInput);
  return html.replace(/\uE000Q(\d+)\uE001/g, (_, i) => {
    const token = post[Number(i)];
    return token.kind === 'math' ? escapeHTML(token.value) : token.value;
  });
}

const highlightCache = new Map();
function highlightCode(text, lang) {
  const language = String(lang || 'text').replace(/^language-/, '').toLowerCase();
  const key = language + '\u0000' + text;
  if (highlightCache.has(key)) return highlightCache.get(key);
  let out;
  if (language === 'text' || language === 'plaintext' || language === 'txt') out = escapeHTML(text);
  else if (hljs.getLanguage(language)) {
    try { out = hljs.highlight(text, { language, ignoreIllegals: true }).value; }
    catch { out = escapeHTML(text); }
  } else out = escapeHTML(text);
  highlightCache.set(key, out);
  return out;
}

function htmlToText(html) {
  let s = String(html || '');
  s = s.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  s = s.replace(/<button[\s\S]*?<\/button>/gi, ' ');
  s = s.replace(/<[^>]+>/g, ' ');
  s = s.replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, '&');
  s = s.replace(/&#x([0-9a-f]+);/gi, (_, hex) => { try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ' '; } });
  s = s.replace(/&#(\d+);/g, (_, dec) => { try { return String.fromCodePoint(Number(dec)); } catch { return ' '; } });
  return s.replace(/\s+/g, ' ').trim();
}
function plainTextFromRaw(text) {
  return String(text || '').replace(/\uE200[\s\S]*?\uE201/g, ' ').replace(/[`*_>#|>-]/g, ' ').replace(/\s+/g, ' ').trim();
}

function walkComponents(nodes, componentUsage) {
  for (const n of nodes || []) {
    if (!n) continue;
    if (n.type === 'element') {
      bump(componentUsage, n.name);
      walkComponents(n.children, componentUsage);
    } else if (n.type === 'each') walkComponents(n.body, componentUsage);
    else if (n.type === 'if') for (const b of n.branches) walkComponents(b.body, componentUsage);
  }
}
function hasDynamic(nodes) {
  for (const n of nodes || []) if (n.type !== 'text') return true;
  return false;
}

function extractHeadings(html) {
  const out = [];
  for (const m of html.matchAll(/<h([23]) id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g)) {
    out.push({ depth: Number(m[1]), id: m[2], title: htmlToText(m[3]) });
  }
  return out;
}

const safeJSON = obj => JSON.stringify(obj).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

// Stream the same page rendering to disk or a read-only comparison callback.
function renderPages({ conversations, inputInfo, sourceDir, outputDir, repoRoot, analysis, timezone, copyAssets, onPage }) {
  const here = repoRoot;

  const models = buildModels(conversations);
  const modelById = new Map(models.map(m => [m.id, m]));
  const attachments = createAttachmentStore(sourceDir, { copyAssets });

  const stats = {
    conversations: conversations.length,
    pages: 0,
    mainMessages: { user: 0, assistant: 0, total: 0 },
    branchConversations: 0,
    branchMessages: 0,
    excludedInternal: { thoughts: 0, reasoningRecapAttached: 0, other: 0 },
    codeBlocks: 0,
    svgDiagrams: 0,
    mathMessages: 0,
    userImages: { parts: 0, rendered: 0, missing: 0 },
    attachments: { metadata: 0, rendered: 0, copied: 0, missing: 0, duplicates: 0 },
    sandboxLinks: { total: 0, resolved: 0, missing: 0 },
    activeBlocked: 0,
    citations: {},
  };
  const validation = {
    generatedAt: new Date().toISOString(),
    tool: { name: 'LocalChatArchive', version: PACKAGE_VERSION },
    input: { mode: inputInfo.mode, files: inputInfo.files },
    settings: { timezone, analysis: !!analysis },
    stats,
    missingAttachments: [],
    missingSandboxLinks: [],
    remoteImages: [],
    unrecoveredComponents: [],
    renderErrors: [],
    truncatedBlocks: [],
    referenceWarnings: [],
    branchConversations: [],
    assets: [],
    notes: [],
  };
  const refCounts = {};
  const componentUsage = {};
  const messagesSearch = [];
  const catalogs = [];


  const formatDateTime = seconds => {
    const ms = parseTimestamp(seconds);
    return ms == null ? '' : localDateTime(ms, timezone);
  };

  function recordMissingSandbox(conv, node, message, href, label) {
    // Count every rendered placeholder, including repeated links in the same message.
    stats.sandboxLinks.missing++;
    validation.missingSandboxLinks.push({
      conversationId: conv.id,
      nodeId: node.id,
      messageId: message?.id || null,
      href: String(href).slice(0, 300),
      label: String(label || href).slice(0, 200),
    });
  }
  function updateMissingAsset(conv, node, message, item, kind) {
    const id = String(item.id || item.asset_pointer || '').slice(0, 300);
    validation.missingAttachments.push({
      conversationId: conv.id,
      nodeId: node.id,
      messageId: message?.id || null,
      kind,
      id,
      name: String(item.name || item.originalName || '').slice(0, 200),
      reference: String(item.reference || id).slice(0, 300),
    });
  }

  function buildPageForConversation(conv, model, convIndex) {
    const main = model.main;
    const branchNodes = model.branches;
    stats.branchMessages += branchNodes.length;
    stats.excludedInternal.thoughts += model.excluded.thoughts;
    stats.excludedInternal.reasoningRecapAttached += model.excluded.reasoningRecapAttached;
    stats.excludedInternal.other += model.excluded.other;
    if (branchNodes.length) {
      stats.branchConversations++;
      validation.branchConversations.push({ id: conv.id, branchMessages: branchNodes.length });
    }
    let convUserCount = 0, convAssistantCount = 0;
    const htmlParts = [];
    const payloadMessages = [];
    const headings = [];
    const rawSourceBlocks = [];

    function makeResolvers(node, msg, resolveMap) {
      resolveMap = resolveMap || { images: {}, links: {} };
      return {
        resolveImage(href, alt) {
          if (typeof href !== 'string') return null;
          if (/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(href)) return null;
          if (href.startsWith('sandbox:')) {
            stats.sandboxLinks.total++;
            const id = attachments.resolveSandbox(conv.id, node.id, msg.id, href);
            const info = id ? attachments.getInfo(id) : null;
            if (!info || !isImageAttachmentType(info.type)) {
              recordMissingSandbox(conv, node, msg, href, alt || '');
              return `<span class="missing-media">图片未随导出保存：${escapeHTML(alt || href)}<small>${escapeHTML(href.slice(0, 220))}</small></span>`;
            }
            const asset = attachments.ensureAsset(id, outputDir);
            stats.sandboxLinks.resolved++;
            resolveMap.images[href] = asset.urlPath;
            return `<img class="chat-image" src="${asset.urlPath}" alt="${escapeHTML(alt || asset.originalName)}" loading="lazy">`;
          }
          if (/^https?:\/\//i.test(href)) {
            validation.remoteImages.push({ conversationId: conv.id, nodeId: node.id, messageId: msg.id, href: href.slice(0, 300), alt: String(alt || '').slice(0, 200) });
            return `<span class="missing-media">远程图片未随导出保存：${escapeHTML(alt || '图片')}<small>${escapeHTML(href.slice(0, 220))}</small></span>`;
          }
          if (!href.trim()) return `<span class="missing-media">图片未随导出保存：${escapeHTML(alt || '图片')}</span>`;
          validation.remoteImages.push({ conversationId: conv.id, nodeId: node.id, messageId: msg.id, href: href.slice(0, 200), alt: String(alt || '').slice(0, 200), unexportedReference: true });
          return `<span class="missing-media">图片引用未包含在导出中：${escapeHTML(alt || href)}<small>${escapeHTML(href.slice(0, 220))}</small></span>`;
        },
        resolveLink(href, bodyHTML) {
          if (typeof href !== 'string') return null;
          if (href.startsWith('sandbox:')) {
            stats.sandboxLinks.total++;
            const id = attachments.resolveSandbox(conv.id, node.id, msg.id, href);
            const info = id ? attachments.getInfo(id) : null;
            if (!info) {
              recordMissingSandbox(conv, node, msg, href, htmlToText(bodyHTML));
              return `<span class="missing-attachment">${bodyHTML}<small>未随导出保存：${escapeHTML(href.slice(0, 220))}</small></span>`;
            }
            if (isActiveAttachmentType(info.type)) {
              stats.activeBlocked++;
              recordMissingSandbox(conv, node, msg, href, htmlToText(bodyHTML));
              return `<span class="missing-attachment">${bodyHTML}<small>主动内容（${escapeHTML(info.type)}）不会自动打开，也未复制到阅读器</small></span>`;
            }
            const asset = attachments.ensureAsset(id, outputDir);
            stats.sandboxLinks.resolved++;
            resolveMap.links[href] = asset.urlPath;
            return `<a class="ui-link" href="${asset.urlPath}" target="_blank" rel="noopener noreferrer">${bodyHTML}</a>`;
          }
          if (/^(?:https?:|mailto:|#)/i.test(href)) return null;
          return `<span class="ui-link" title="${escapeHTML(href)}">${bodyHTML}</span>`;
        },
      };
    }

    function renderUserNode(node, msg, anchor, isBranch, parentId) {
      const partsHTML = [];
      const renderedImageIds = new Set();
      const resolvers = makeResolvers(node, msg);
      const prefix = anchor + '-';
      const markdownEngine = createMarkdown(marked, {
        highlight: highlightCode,
        headingPrefix: prefix,
        resolveImage: resolvers.resolveImage,
        resolveLink: resolvers.resolveLink,
      }).render;
      const parts = Array.isArray(msg.content?.parts) ? msg.content.parts : [];
      for (const part of parts) {
        if (typeof part === 'string') {
          if (/\\\(|\\\[|\$\$/.test(part)) stats.mathMessages++;
          partsHTML.push(renderUserText(part, markdownEngine));
        } else if (part && typeof part === 'object' && part.content_type === 'image_asset_pointer' && part.asset_pointer) {
          stats.userImages.parts++;
          const id = String(part.asset_pointer).replace(/^sediment:\/\//, '').split('#')[0];
          const asset = attachments.ensureAsset(id, outputDir);
          if (!asset || !isImageAttachmentType(asset.type)) {
            stats.userImages.missing++;
            updateMissingAsset(conv, node, msg, { id, name: '用户上传图片', reference: part.asset_pointer }, 'image_pointer');
            partsHTML.push(`<span class="missing-media">用户上传图片未随导出保存：${escapeHTML(id.slice(0, 160))}</span>`);
          } else {
            stats.userImages.rendered++;
            renderedImageIds.add(id);
            const dims = [];
            if (Number.isFinite(part.width)) dims.push(`width="${Math.max(0, Math.round(part.width))}"`);
            if (Number.isFinite(part.height)) dims.push(`height="${Math.max(0, Math.round(part.height))}"`);
            partsHTML.push(`<figure class="user-image" data-file-id="${escapeHTML(id.slice(0, 160))}"><img class="chat-image" src="${asset.urlPath}" alt="用户上传的图片：${escapeHTML(asset.originalName)}" loading="lazy" ${dims.join(' ')}></figure>`);
          }
        } else if (part && typeof part === 'object' && part.content_type !== 'image_asset_pointer') {
          partsHTML.push(`<span class="missing-media">未识别的非文本内容（${escapeHTML(String(part.content_type || '未知类型').slice(0, 80))}）</span>`);
        }
      }
      const chipHTML = [];
      const seenAtt = new Set();
      for (const att of msg.metadata?.attachments || []) {
        stats.attachments.metadata++;
        const id = String(att?.id || '').replace(/^sediment:\/\//, '').split('#')[0];
        if (id && seenAtt.has(id)) { stats.attachments.duplicates++; continue; }
        if (id) seenAtt.add(id);
        // A pointer already displayed this metadata attachment in the message body.
        if (renderedImageIds.has(id)) { stats.attachments.rendered++; continue; }
        if (!id) {
          stats.attachments.missing++;
          const name = String(att?.name || att?.originalName || '未知附件').slice(0,160);
          updateMissingAsset(conv, node, msg, { name }, 'metadata_attachment');
          chipHTML.push(`<span class="missing-attachment">附件缺少文件标识：${escapeHTML(name)}</span>`);
          continue;
        }
        const info = attachments.getInfo(id);
        if (info && isActiveAttachmentType(info.type)) {
          stats.attachments.missing++;
          stats.activeBlocked++;
          updateMissingAsset(conv, node, msg, { id, name: att.name || att.originalName || '', reference: att.id }, 'active_attachment');
          chipHTML.push(`<span class="missing-attachment">主动内容附件（${escapeHTML(info.type)}）不会自动打开，也未复制到阅读器：${escapeHTML(String(att.name || id).slice(0, 160))}<small>${escapeHTML(id.slice(0, 160))}</small></span>`);
          continue;
        }
        const asset = attachments.ensureAsset(id, outputDir);
        if (!asset) {
          stats.attachments.missing++;
          updateMissingAsset(conv, node, msg, { id, name: att.name || att.originalName || '', reference: att.id }, 'metadata_attachment');
          chipHTML.push(`<span class="missing-attachment">附件未随导出保存：${escapeHTML(String(att.name || id).slice(0, 160))}<small>${escapeHTML(id.slice(0, 160))}</small></span>`);
          continue;
        }
        stats.attachments.rendered++;
        const mime = typeof att.mime_type === 'string' ? att.mime_type.slice(0, 100) : '';
        const name = att.name || att.originalName || asset.originalName;
        if (isImageAttachmentType(asset.type) && (mime.startsWith('image/') || !mime)) {
          chipHTML.push(`<figure class="user-image" data-file-id="${escapeHTML(id.slice(0, 160))}"><img class="chat-image" src="${asset.urlPath}" alt="用户上传的图片：${escapeHTML(String(name).slice(0, 200))}" loading="lazy"></figure>`);
        } else {
          const size = Number.isFinite(att.size) ? att.size : asset.bytes;
          chipHTML.push(`<a class="attachment-chip" href="${asset.urlPath}" target="_blank" rel="noopener noreferrer"><span>附件：${escapeHTML(String(name).slice(0, 200))}</span><small>${escapeHTML(mime || asset.type)} · ${escapeHTML(formatBytes(size))}</small></a>`);
        }
      }
      const attachmentsHTML = chipHTML.length ? `<div class="user-attachments">${chipHTML.join('')}</div>` : '';
      const body = partsHTML.join('\n') + attachmentsHTML;
      const timeText = formatDateTime(msg.create_time);
      if (isBranch) {
        return `<div class="branch-message" id="${anchor}" data-node-id="${escapeHTML(node.id)}"><div class="branch-meta">其他分支 · 用户 · 节点 ${escapeHTML(node.id)} · 父节点 ${escapeHTML(parentId || '')} · ${escapeHTML(timeText)}</div><div class="user-bubble">${body || '<p>（空消息）</p>'}</div></div>`;
      }
      return `<section class="user-message" id="${anchor}" data-node-id="${escapeHTML(node.id)}" data-message-id="${escapeHTML(msg.id || '')}" aria-label="你的提问"><div class="user-bubble">${body || '<p>（空消息）</p>'}</div></section>`;
    }

    function renderAssistantNode(node, msg, anchor, isBranch, parentId, recapText) {
      const raw = (Array.isArray(msg.content?.parts) ? msg.content.parts : []).filter(p => typeof p === 'string').join('\n');
      if (/\\\(|\\\[|\$\$/.test(raw)) stats.mathMessages++;
      const localWarnings = [];
      const refHandler = createReferenceHandler({ counts: refCounts, warnings: localWarnings });
      const resolveMap = { images: {}, links: {} };
      const resolvers = makeResolvers(node, msg, resolveMap);
      const codeCache = {};
      let compiled = null, html = '', error = null;
      try {
        compiled = compileDIL(raw, { onReference: inner => refHandler.html(inner) });
        const markdownEngine = createMarkdown(marked, {
          codeCache,
          highlight: highlightCode,
          headingPrefix: `${anchor}-`,
          resolveImage: resolvers.resolveImage,
          resolveLink: resolvers.resolveLink,
        });
        const renderer = createDILRenderer(compiled, {
          snapshot: msg.metadata?.view_state?.root || {},
          markdown: markdownEngine.render,
        });
        html = renderer.render().html;
        if (compiled.truncatedBlocks) {
          validation.truncatedBlocks.push({ conversationId: conv.id, nodeId: node.id, messageId: msg.id || null, isBranch, blocks: compiled.truncatedBlocks });
        }
        walkComponents(compiled.nodes, componentUsage);
        const interactive = compiled.statements.length > 0 || hasDynamic(compiled.nodes);
        if (interactive) {
          const hasResolveMap = Object.keys(resolveMap.images).length || Object.keys(resolveMap.links).length;
          payloadMessages.push({
            container: `answer-${anchor}`,
            compiled,
            snapshot: msg.metadata?.view_state?.root || {},
            codeCache,
            headingPrefix: `${anchor}-`,
            resolveMap: hasResolveMap ? resolveMap : undefined,
          });
        }
      } catch (e) {
        error = e.message || String(e);
        validation.renderErrors.push({ conversationId: conv.id, nodeId: node.id, messageId: msg.id || null, isBranch, error: error.slice(0, 300) });
        // Degraded fallback keeps the original text visible instead of dropping the message.
        try {
          const md = createMarkdown(marked, { highlight: highlightCode, headingPrefix: `${anchor}-` }).render;
          html = `<div class="missing-media">此消息的部分格式无法完整还原（${escapeHTML(error.slice(0, 140))}），以下按普通 Markdown 显示原文。</div>` + renderUserText(raw, md);
        } catch { html = `<pre>${escapeHTML(raw)}</pre>`; }
      }
      for (const w of localWarnings) validation.referenceWarnings.push({ conversationId: conv.id, nodeId: node.id, ...w });
      const answerId = `answer-${anchor}`;
      const recapHTML = recapText ? `<details class="reasoning"><summary>思考摘要</summary><p>${escapeHTML(recapText)}</p></details>` : '';
      const label = `<div class="assistant-label"><span class="assistant-avatar" aria-hidden="true">AI</span><span>ChatGPT</span><small>${escapeHTML(formatDateTime(msg.create_time))}</small></div>`;
      const plain = htmlToText(recapHTML + html);
      const contentHeadings = extractHeadings(html);
      if (isBranch) {
        return { html: `<div class="branch-message" id="${anchor}" data-node-id="${escapeHTML(node.id)}"><div class="branch-meta">其他分支 · ChatGPT · 节点 ${escapeHTML(node.id)} · 父节点 ${escapeHTML(parentId || '')} · ${escapeHTML(formatDateTime(msg.create_time))}</div>${recapHTML}<div id="${answerId}" class="answer branch-answer">${html}</div></div>`, plain, headings: contentHeadings };
      }
      return { html: `<section class="assistant-message" id="${anchor}" data-node-id="${escapeHTML(node.id)}" data-message-id="${escapeHTML(msg.id || '')}" aria-label="ChatGPT 的回答">${label}${recapHTML}<div id="${answerId}" class="answer">${html}</div></section>`, plain, headings: contentHeadings };
    }

    // --- main path (anchors m0, m1, … assigned by readable message order) ---
    for (const entry of main) {
      const m = entry.message;
      const node = { ...entry.node, id: entry.nodeId };
      const role = m.author?.role;
      const rawForSource = (Array.isArray(m.content?.parts) ? m.content.parts : []).map(p => typeof p === 'string' ? p : '[图片/附件：' + (p.asset_pointer || p.content_type || '') + ']').join('\n');
      if (role === 'user') {
        const html = renderUserNode(node, m, entry.anchor, false);
        htmlParts.push(html);
        convUserCount++;
        rawSourceBlocks.push({ role: '用户', nodeId: node.id, text: rawForSource });
        // Image-only messages have no text nodes. Index the visible image descriptions.
        const text = htmlToText(html.replace(/<img\b[^>]*\balt="([^"]*)"[^>]*>/gi, ' $1 ')) ||
          (html.includes('<img ') ? '图片' : '（空消息）');
        messagesSearch.push({ c: convIndex, m: entry.anchor, r: 'user', t: text });
      } else {
        const res = renderAssistantNode(node, m, entry.anchor, false, null, entry.recap);
        htmlParts.push(res.html);
        convAssistantCount++;
        rawSourceBlocks.push({ role: 'ChatGPT', nodeId: node.id, text: rawForSource });
        const searchText = res.plain || plainTextFromRaw(rawForSource);
        if (searchText) messagesSearch.push({ c: convIndex, m: entry.anchor, r: 'assistant', t: searchText });
        for (const h of res.headings) headings.push(h);
      }
    }

    // --- other branches (folded, never merged into main line) ---
    const branchHTML = [];
    for (const entry of branchNodes) {
      const m = entry.message;
      const node = { ...entry.node, id: entry.nodeId };
      const raw = (Array.isArray(m.content?.parts) ? m.content.parts : []).filter(p => typeof p === 'string').join('\n');
      if (m.author?.role === 'user') {
        const html = renderUserNode(node, m, entry.anchor, true, entry.parent);
        branchHTML.push(html);
        const text = htmlToText(html);
        if (text) messagesSearch.push({ c: convIndex, m: entry.anchor, r: 'branch', t: text });
      } else {
        const res = renderAssistantNode(node, m, entry.anchor, true, entry.parent, '');
        branchHTML.push(res.html);
        const branchText = res.plain || plainTextFromRaw(raw);
        if (branchText) messagesSearch.push({ c: convIndex, m: entry.anchor, r: 'branch', t: branchText });
      }
    }
    if (branchNodes.length) {
      htmlParts.push(`<details class="other-branches" id="other-branches"><summary>其他分支消息（${branchNodes.length} 条，不属于当前主线）</summary><p class="branch-note">以下消息来自当前主线以外的节点，按原始时间排列并单独保留，不混入主线对话；每条消息注明了节点与父节点编号。</p>${branchHTML.join('\n')}</details>`);
    }

    const pageNoteParts = ['本页由原始导出数据在本地离线还原，未调用模型改写。'];
    if (branchNodes.length) pageNoteParts.push(`另有 ${branchNodes.length} 条其他分支消息保留在文末折叠区，未混入主线。`);
    if (validation.missingSandboxLinks.some(x => x.conversationId === conv.id)) pageNoteParts.push('部分 sandbox 附件未包含在导出包中，已在原位标注缺失引用。');
    htmlParts.push(`<p class="page-note">${escapeHTML(pageNoteParts.join(' '))}</p>`);
    const rawText = rawSourceBlocks.map(b => `--- ${b.role} · 节点 ${b.nodeId} ---\n${b.text}`).join('\n\n');
    htmlParts.push(`<details class="original-source"><summary>查看原始对话文本（主线，未渲染标记）</summary><pre>${escapeHTML(rawText)}</pre></details>`);

    const title = model.title;
    const updated = formatDateTime(conv.update_time);
    const payload = safeJSON({ messages: payloadMessages });
    const shell = fs.readFileSync(path.join(here, 'archive-page-shell.html'), 'utf8');
    const fields = { TITLE: escapeHTML(title), UPDATED: escapeHTML(updated), BODY: htmlParts.join('\n'), PAYLOAD: payload };
    const pageHTML = shell.replace(/\[\[([A-Z]+)\]\]/g, (_, key) => { if (!(key in fields)) throw new Error('未知页面模板字段：' + key); return fields[key]; });
    stats.svgDiagrams += (pageHTML.match(/class="original-diagram"/g) || []).length;
    stats.codeBlocks += (pageHTML.match(/<div class="code-block"/g) || []).length;
    onPage(model, pageHTML);
    stats.pages++;
    const createdMs = parseTimestamp(conv.create_time);
    const updatedMs = parseTimestamp(conv.update_time);
    catalogs.push({
      id: conv.id,
      title,
      created: createdMs == null ? '' : new Date(createdMs).toISOString(),
      updated: updatedMs == null ? '' : new Date(updatedMs).toISOString(),
      updatedText: updated,
      page: model.page,
      messages: convUserCount + convAssistantCount,
      userMessages: convUserCount,
      assistantMessages: convAssistantCount,
      branches: branchNodes.length,
      headings,
      missingAttachments: validation.missingAttachments.filter(x => x.conversationId === conv.id).length,
    });
  }

  // Catalog order: updated desc, tie by id ascending (deterministic).
  const ordered = conversations.map((conv, i) => ({ conv, model: models[i] })).sort((a, b) => {
    const ta = Number.isFinite(Number(a.conv.update_time)) ? Number(a.conv.update_time) : 0;
    const tb = Number.isFinite(Number(b.conv.update_time)) ? Number(b.conv.update_time) : 0;
    return tb - ta || (a.conv.id < b.conv.id ? -1 : a.conv.id > b.conv.id ? 1 : 0);
  });
  for (let convIndex = 0; convIndex < ordered.length; convIndex++) {
    buildPageForConversation(ordered[convIndex].conv, ordered[convIndex].model, convIndex);
  }
  for (const cat of catalogs) {
    stats.mainMessages.user += cat.userMessages;
    stats.mainMessages.assistant += cat.assistantMessages;
  }
  stats.mainMessages.total = stats.mainMessages.user + stats.mainMessages.assistant;
  stats.branchConversations = validation.branchConversations.length;

  // Asset fingerprint/validation
  for (const entry of attachments.assets.values()) {
    if (!entry) continue;
    validation.assets.push({ id: entry.id, file: entry.publicPath, originalName: entry.originalName, type: entry.type, bytes: entry.bytes, sha256: entry.sha256 });
  }
  stats.attachments.copied = validation.assets.length;
  const assetHash = crypto.createHash('sha256');
  for (const a of validation.assets.slice().sort((x, y) => x.id.localeCompare(y.id))) assetHash.update(a.id + ':' + a.sha256);
  const assetFingerprint = assetHash.digest('hex');

  // Degradation summary
  const unrecovered = [];
  const addUnrecovered = (key, label, count, note) => { if (count > 0) unrecovered.push({ key, label, count, note }); };
  addUnrecovered('async-image', 'AsyncImage 在线生成图片', componentUsage.AsyncImage || 0, '导出包只保留图片描述 query，没有图片文件；原位显示占位框与描述。');
  addUnrecovered('async-image-group', 'AsyncImageGroup 在线图片组', componentUsage.AsyncImageGroup || 0, '同样未随导出保存图片，原位显示占位框与描述。');
  addUnrecovered('image-group', 'image_group 在线配图标记', refCounts.image_group || 0, '网页搜索配图未包含在导出中，原位显示占位与查询描述。');
  addUnrecovered('learning-quiz', 'LearningQuiz 在线测验', componentUsage.LearningQuiz || 0, '离线仅静态展示题干与选项，不评分、不提交。');
  addUnrecovered('learning-viz', 'LearningViz 在线可视化', componentUsage.LearningViz || 0, '离线仅显示组件类型与初始参数占位。');
  addUnrecovered('display-automation', 'DisplayAutomation 自动化', (componentUsage.DisplayAutomation || 0) + (refCounts['genui:display_automation'] || 0), '离线显示自动化 ID 占位，不执行任何自动化。');
  addUnrecovered('map-widget', 'MapWidgetV2 地图组件', componentUsage.MapWidgetV2 || 0, '地图数据未随导出保存，原位显示占位。');
  addUnrecovered('chart', 'Chart 图表组件', componentUsage.Chart || 0, '离线以静态数据表展示原始数据，不保留交互图表。');
  addUnrecovered('genui-learning-block', 'genui 学习可视化组件', (refCounts['genui:physics_learning_block'] || 0) + (refCounts['genui:chemistry_learning_block'] || 0), '离线显示类型占位。');
  addUnrecovered('genui-chart', 'genui 图表组件', refCounts['genui:charts_widget_v2'] || 0, '离线以静态数据表展示原始数据。');
  addUnrecovered('user-remote-images', '远程或未解析的 Markdown 图片引用', validation.remoteImages.length, '导出包未包含对应图片文件；原位显示占位与原始引用。');
  addUnrecovered('sandbox-missing', 'sandbox 附件链接未包含在导出中', validation.missingSandboxLinks.length, '保留原位置占位与原始 sandbox 引用；仅对能由导出元数据可靠映射的附件改为本地链接。');
  addUnrecovered('truncated-writing-blocks', '原文在 WritingBlock 中截断', validation.truncatedBlocks.length, '原始导出文本在 WritingBlock 内结束（无闭合标记），按原文展示到结束处。');
  addUnrecovered('simplified-citations', '引用标记/组件简化展示', (refCounts.cite || 0) + (refCounts.filecite || 0) + (refCounts.memcite || 0) + (refCounts.map || 0) + (componentUsage.Cite || 0) + (componentUsage.FileCite || 0) + (componentUsage.MemoryCite || 0), '网页/文件/记忆引用显示为上标标记（附原始引用编号提示），未展开为来源卡片列表。来源链接未随导出提供完整正文。');
  addUnrecovered('entity-widgets', 'Entity 实体组件', (refCounts.entity || 0) + (componentUsage.Entity || 0), '显示实体名称与提示信息，不保留在线实体卡片。');
  addUnrecovered('render-fallbacks', '消息兜底为普通 Markdown 显示', validation.renderErrors.length, '原始消息文本仍完整保留，仅部分富格式未还原。');
  addUnrecovered('missing-attachments', '未随导出保存的附件或图片', validation.missingAttachments.length, '已在消息原位显示占位与附件 ID/名称。');
  addUnrecovered('active-attachments', '主动内容附件未自动打开', stats.activeBlocked, 'HTML/SVG 等主动内容附件不会复制到阅读器，也不会自动打开；如需查看请用外部程序打开原始导出中的文件。');
  validation.unrecoveredComponents = unrecovered.filter(x => x.count > 0);
  validation.stats.citations = refCounts;
  validation.stats.components = Object.fromEntries(Object.entries(componentUsage).sort((a, b) => b[1] - a[1]));
  validation.stats.assetsFingerprint = assetFingerprint;
  validation.stats.mainMessages = stats.mainMessages;
  validation.stats.pages = catalogs.length;
  validation.stats.conversations = conversations.length;
  validation.stats.branchConversations = validation.branchConversations.length;
  validation.stats.branchMessages = stats.branchMessages;
  validation.stats.truncatedBlocks = validation.truncatedBlocks.length;
  validation.stats.missingSandboxLinks = validation.missingSandboxLinks.length;
  validation.stats.remoteImageRefs = validation.remoteImages.length;
  validation.stats.renderErrors = validation.renderErrors.length;
  if (validation.renderErrors.length) validation.notes.push(`有 ${validation.renderErrors.length} 条消息发生兜底渲染，详见 renderErrors。`);
  if (!validation.missingAttachments.length) validation.notes.push('消息正文引用的图片指针与元数据附件 ID 均在导出目录中找到了对应 .dat 文件。');

  return { stats, validation, catalogs, messagesSearch, assetFingerprint };
}

/** Render expected pages from the raw export without creating directories or copying assets. */
export function renderArchivePages(options) {
  return renderPages({ ...options, copyAssets: false, analysis: false });
}

/** Build into a new staging directory. The source export is always read-only. */
export function buildArchive(options) {
  const { conversations, inputInfo, outputDir, repoRoot, annual = false, timezone } = options;
  const analysis = options.analysis || annual;
  const here = repoRoot;
  fs.mkdirSync(path.join(outputDir, 'pages'), { recursive: true });
  fs.mkdirSync(path.join(outputDir, 'assets', 'media'), { recursive: true });
  fs.mkdirSync(path.join(outputDir, 'vendor'), { recursive: true });
  const { stats, validation, catalogs, messagesSearch } = renderPages({
    ...options, analysis, copyAssets: true,
    onPage: (model, html) => fs.writeFileSync(path.join(outputDir, model.page), html),
  });

  // --- shared runtime and styles ---
  const moduleCode = name => fs.readFileSync(path.join(here, name), 'utf8').replace(/^import .*?;\r?\n/gm, '').replace(/^export /gm, '');
  const runtime = '(function(){\n' + ['dil-evaluator.mjs', 'dil-render.mjs', 'markdown-adapter.mjs', 'archive-client.js'].map(moduleCode).join('\n') + '\n})();\n';
  fs.writeFileSync(path.join(outputDir, 'assets', 'archive-runtime.js'), runtime);
  const baseCSS = fs.readFileSync(path.join(here, 'style-base.css'), 'utf8');
  const highlightCSS = fs.readFileSync(path.join(here, 'node_modules/highlight.js/styles/github.min.css'), 'utf8');
  const additionsCSS = fs.readFileSync(path.join(here, 'style-additions.css'), 'utf8');
  fs.writeFileSync(path.join(outputDir, 'assets', 'chat.css'), highlightCSS + '\n' + baseCSS.trim() + '\n' + additionsCSS);
  fs.writeFileSync(path.join(outputDir, 'assets', 'app.css'), fs.readFileSync(path.join(here, 'style-app.css'), 'utf8') + guideCss);
  fs.writeFileSync(path.join(outputDir, 'assets', 'app.js'), fs.readFileSync(path.join(here, 'archive-app.js'), 'utf8'));
  const markedUMD = fs.readFileSync(path.join(here, 'node_modules/marked/lib/marked.umd.js'), 'utf8').replace(/^\/\/# sourceMappingURL=.*$/gm, '');
  fs.writeFileSync(path.join(outputDir, 'vendor', 'marked.umd.js'), markedUMD);
  const katexSrc = path.join(here, 'vendor', 'katex');
  if (!fs.existsSync(path.join(katexSrc, 'katex.min.js'))) throw new Error('缺少本地 KaTeX：vendor/katex');
  // Manual recursive copy: fs.cpSync can abort on Windows when the project path contains non-ASCII characters.
  copyDirRecursive(katexSrc, path.join(outputDir, 'vendor', 'katex'));

  // catalog.js & search-text.js
  const catalogData = {
    generatedAt: new Date().toISOString(),
    stats: {
      conversations: conversations.length,
      mainMessages: stats.mainMessages,
      branchConversations: validation.branchConversations.length,
      branchMessages: stats.branchMessages,
    },
    conversations: catalogs,
  };
  fs.writeFileSync(path.join(outputDir, 'catalog.js'), 'window.CHAT_CATALOG = ' + safeJSON(catalogData) + ';\n');
  fs.writeFileSync(path.join(outputDir, 'search-text.js'), 'window.CHAT_SEARCH = ' + safeJSON(messagesSearch) + ';\n');

  // --- optional local insights (only when the user explicitly opted in) ---
  let insights = null;
  if (analysis) {
    insights = writeInsights({
      conversations, timezone, outputDir, annual,
      duplicateConversations: inputInfo.duplicateConversations || 0,
      inputSyntheticIds: inputInfo.syntheticIds || 0,
    });
    validation.insights = { enabled: true, guide: true, files: ['insights/index.html', 'insights/report.md', 'insights/summary.json', 'insights/daily.csv', 'insights/labels.csv'], schemaVersion: 1 };
  } else {
    validation.insights = { enabled: false };
  }

  if (annual) validation.annual = {enabled:true, schemaVersion:1, years:insights.annual.years.map(y=>y.year)};
  // index.html (link to insights only when the report was generated successfully)
  const indexShell = fs.readFileSync(path.join(here, 'index-shell.html'), 'utf8');
  const insightsLink = insights
    ? '<a class="insights-link" href="insights/index.html"><strong>本地分析报告</strong><small>五项离线统计与观察 · 免 Key</small></a>'
    : '';
  const indexHTML = indexShell
    .replace('[[GUIDE]]', guide)
    .replace('[[STATS]]', escapeHTML(`${conversations.length} 段对话 · 全文搜索 · 离线可用`))
    .replace('[[INSIGHTS]]', (annual?'<a class="insights-link" href="annual/index.html"><strong>我的年度故事</strong><small>年度回顾 · 历年对照 · 分享海报</small></a>':'') + insightsLink);
  fs.writeFileSync(path.join(outputDir, 'index.html'), indexHTML);

  // licenses
  const licenseFiles = [
    ['Intelligent UI parser / scanner（MIT，经本地适配）', path.join(here, 'vendor/intelligent-ui/LICENSE')],
    ['Marked（MIT）', path.join(here, 'node_modules/marked/LICENSE')],
    ['Acorn（MIT）', path.join(here, 'node_modules/acorn/LICENSE')],
    ['highlight.js（BSD-3-Clause）', path.join(here, 'node_modules/highlight.js/LICENSE')],
    ['KaTeX（MIT）', path.join(katexSrc, 'LICENSE')],
    ['KaTeX 字体（SIL Open Font License 1.1）', path.join(katexSrc, 'fonts', 'OFL.txt')],
  ];
  const notices = [artNotice];
  for (const [name, file] of licenseFiles) {
    if (!fs.existsSync(file)) throw new Error(`缺少第三方许可证文件：${path.relative(here, file)}`);
    notices.push(name + '\n\n' + fs.readFileSync(file, 'utf8'));
  }
  fs.writeFileSync(path.join(outputDir, '第三方许可.txt'), notices.join('\n\n====================\n\n'));

  // validation.json
  validation.generatedAt = new Date().toISOString();
  validation.files = {
    index: 'index.html',
    pages: catalogs.length,
    catalogBytes: fs.statSync(path.join(outputDir, 'catalog.js')).size,
    searchBytes: fs.statSync(path.join(outputDir, 'search-text.js')).size,
    assetFiles: validation.assets.length,
    assetBytesLinked: validation.assets.reduce((sum, a) => sum + a.bytes, 0),
  };
  fs.writeFileSync(path.join(outputDir, 'validation.json'), JSON.stringify(validation, null, 2));
  return { stats, validation };
}
