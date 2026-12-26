// Local selection context for V2: verified archive + raw export → normalized users with
// stable local refs (U01…), conversation codes (C1…), filters, exclusions and redaction.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { annualSample } from './annual.mjs';
import { verifyArchive } from '../verify.mjs';
import { loadExport } from '../input.mjs';
import { normalize } from '../insights/normalize.mjs';
import { classifyUser, DOMAINS, PURPOSES } from '../insights/classify.mjs';
import { isValidTimezone } from '../time.mjs';
import { AiError } from './errors.mjs';
import { redactUserMessage } from './redact.mjs';

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

function walkFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (e.isSymbolicLink()) throw new AiError('目录中包含符号链接，已拒绝读取', 'VALIDATION');
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(full, base, out);
    else if (e.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

export function directoryFingerprint(dir) {
  const h = crypto.createHash('sha256');
  for (const rel of walkFiles(dir)) {
    h.update(rel + '\0');
    h.update(sha256(fs.readFileSync(path.join(dir, ...rel.split('/')))));
    h.update('\0');
  }
  return h.digest('hex');
}

function sourceFingerprintOf(sourceDir, info) {
  const h = crypto.createHash('sha256');
  for (const name of info.files) {
    h.update(name + '\0');
    h.update(sha256(fs.readFileSync(path.join(sourceDir, name))));
    h.update('\0');
  }
  for (const optional of ['export_manifest.json', 'conversation_asset_file_names.json', 'library_files.json']) {
    const full = path.join(sourceDir, optional);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      h.update(optional + '\0');
      h.update(sha256(fs.readFileSync(full)));
      h.update('\0');
    }
  }
  return h.digest('hex');
}

/**
 * Load and verify the archive against the raw export, then normalize all conversations.
 * Pages, anchors and dedupe attribution come from the full export before any filtering.
 */
export function loadAiContext({ source, archive }) {
  if (!source || !archive) throw new AiError('缺少 --source <导出目录> 或 --archive <已校验档案目录>', 'USAGE');
  const sourceDir = path.resolve(source);
  const archiveDir = path.resolve(archive);
  if (!fs.existsSync(archiveDir) || !fs.statSync(archiveDir).isDirectory()) throw new AiError('档案目录不存在或不是目录', 'USAGE');
  const verification = verifyArchive({ source: sourceDir, output: archiveDir });
  if (!verification.passed) {
    throw new AiError('档案校验失败，已拒绝使用：' + (verification.errors[0] || '档案与源数据不一致'), 'VALIDATION');
  }
  let validation;
  try { validation = JSON.parse(fs.readFileSync(path.join(archiveDir, 'validation.json'), 'utf8')); }
  catch { throw new AiError('无法读取档案的 validation.json', 'VALIDATION'); }
  const timezone = validation.settings?.timezone;
  if (!isValidTimezone(timezone)) throw new AiError('档案时区无效', 'VALIDATION');
  let loaded;
  try { loaded = loadExport(sourceDir); } catch (e) { throw new AiError('无法读取导出源：' + e.message, 'VALIDATION'); }
  let normalized;
  try {
    normalized = normalize(loaded.conversations, {
      timezone,
      duplicateConversations: loaded.info.duplicateConversations,
      inputSyntheticIds: loaded.info.syntheticIds,
    });
  } catch (e) { throw new AiError('无法整理导出数据：' + e.message, 'VALIDATION'); }

  const convCodeById = new Map();
  normalized.conversations.forEach((c, i) => convCodeById.set(c.id, 'C' + (i + 1)));
  const convById = new Map(normalized.conversations.map(c => [c.id, c]));
  const convByCode = new Map(normalized.conversations.map(c => [convCodeById.get(c.id).toLowerCase(), c.id]));
  const users = normalized.users.map((u, i) => ({
    ...u,
    ref: 'U' + String(i + 1).padStart(2, '0'),
    convCode: convCodeById.get(u.conversationId),
  }));
  const userByRef = new Map(users.map(u => [u.ref, u]));
  const userByConvAnchor = new Map(users.map(u => [`${u.conversationId}#${u.anchor}`, u]));
  const ruleLabelCache = new Map();
  const ruleLabelOf = user => {
    if (!ruleLabelCache.has(user.ref)) ruleLabelCache.set(user.ref, classifyUser(user));
    return ruleLabelCache.get(user.ref);
  };

  return {
    sourceDir, archiveDir, timezone, loaded, normalized, users,
    convCodeById, convById, convByCode, userByRef, userByConvAnchor, ruleLabelOf,
    sourceFingerprint: sourceFingerprintOf(sourceDir, loaded.info),
    archiveFingerprint: directoryFingerprint(archiveDir),
    validation,
  };
}

function splitList(value, flag) {
  if (typeof value !== 'string') throw new AiError(`${flag} 需要取值`, 'USAGE');
  const parts = value.split(',').map(s => s.trim());
  if (!parts.length || parts.some(p => !p)) throw new AiError(`${flag} 列表中存在空项，已拒绝`, 'USAGE');
  return parts;
}

export function parseDateStrict(value, flag) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new AiError(`${flag} 日期格式必须为 YYYY-MM-DD`, 'USAGE');
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) throw new AiError(`${flag} 不是有效日期`, 'USAGE');
  return value;
}

export function parseFilters(args) {
  const filters = {
    all: !!args.all,
    conversations: args.conversation !== undefined ? splitList(args.conversation, '--conversation') : [],
    from: args.from !== undefined ? parseDateStrict(args.from, '--from') : null,
    to: args.to !== undefined ? parseDateStrict(args.to, '--to') : null,
    domains: args.domain !== undefined ? splitList(args.domain, '--domain') : [],
    purposes: args.purpose !== undefined ? splitList(args.purpose, '--purpose') : [],
    excludes: args.exclude !== undefined ? splitList(args.exclude, '--exclude') : [],
  };
  if (args['annual-year'] !== undefined) {
    const year=args['annual-year'];
    if(!/^\d{4}$/.test(year)||args.list||hasSelectionFilters(filters))throw new AiError('--annual-year 需要四位年份，仅允许配合 --exclude 选择选摘','USAGE');
    filters.annualYear=year;
    filters.from=year+'-01-01'; filters.to=year+'-12-31';
  }
  if (filters.from && filters.to && filters.from > filters.to) throw new AiError('--from 不能晚于 --to', 'USAGE');
  for (const d of filters.domains) if (!DOMAINS.includes(d)) throw new AiError('--domain 包含未知领域值（允许：' + DOMAINS.join('、') + '）', 'USAGE');
  for (const p of filters.purposes) if (!PURPOSES.includes(p)) throw new AiError('--purpose 包含未知目的值（允许：' + PURPOSES.join('、') + '）', 'USAGE');
  return filters;
}

export function hasSelectionFilters(filters) {
  return !!(filters.all || filters.conversations.length || filters.from || filters.to || filters.domains.length || filters.purposes.length);
}

function resolveConversationToken(context, rawToken, flag) {
  const token = String(rawToken ?? "").trim();
  if (!token) throw new AiError(flag + " 不能为空", "USAGE");
  const lower = token.toLowerCase();
  if (lower.startsWith("code:")) {
    const code = token.slice(5).trim().toLowerCase();
    if (!/^c\d+$/.test(code) || !context.convByCode.has(code)) {
      throw new AiError(flag + " 的本地会话编号不存在（示例：code:C1；请先用 --list 查看）", "USAGE");
    }
    return context.convByCode.get(code);
  }
  if (lower.startsWith("id:")) {
    const id = token.slice(3);
    if (!context.convById.has(id)) throw new AiError(flag + " 的会话 ID 不存在（请先用 --list 查看）", "USAGE");
    return id;
  }
  const byId = context.convById.has(token) ? token : null;
  const codeMatch = /^c\d+$/.test(lower) && context.convByCode.has(lower) ? context.convByCode.get(lower) : null;
  const ciId = [...context.convById.keys()].find(id => id.toLowerCase() === lower) || null;
  if (codeMatch && ciId && ciId !== codeMatch) {
    throw new AiError(flag + " 的取值同时匹配本地会话编号 " + lower.toUpperCase() + " 与另一段会话的真实 ID，存在歧义；请改用显式写法 code:" + lower.toUpperCase() + " 或 id:" + token + "（可用 --list 查看）", "USAGE");
  }
  if (byId) return byId;
  if (codeMatch) return codeMatch;
  if (ciId) {
    // Case-insensitive ID matching is only accepted when it cannot collide with a local code.
    if (token === ciId) return ciId;
  }
  throw new AiError(flag + " 指定了不存在的会话编号或 ID（请先用 --list 查看本地编号；可用 code:C1 或 id:<会话ID> 显式指定）", "USAGE");
}

function parseExcludeToken(context, token) {
  let m = /^U(\d+)(?:\.(\d+))?$/i.exec(token);
  if (m) {
    const ref = 'U' + String(Number(m[1])).padStart(2, '0');
    const user = context.userByRef.get(ref);
    if (!user) throw new AiError('--exclude 指向不存在的本地消息编号', 'USAGE');
    return { ref, fragment: m[2] ? Number(m[2]) : null };
  }
  m = /^([^#]+)#(m\d+)(?:\.(\d+))?$/.exec(token);
  if (m) {
    const convId = resolveConversationToken(context, m[1], '--exclude');
    const user = context.userByConvAnchor.get(`${convId}#${m[2]}`);
    if (!user) throw new AiError('--exclude 指向不存在的消息锚点', 'USAGE');
    return { ref: user.ref, fragment: m[3] ? Number(m[3]) : null };
  }
  throw new AiError('--exclude 取值格式无效（应为本轮编号如 U01、片段 U01.2，或 会话#锚点 如 C1#m0）', 'USAGE');
}

/**
 * Apply filters, user exclusions, redaction and fragment exclusions.
 * Returns selection result with coverage-ready statuses.
 */
export function selectMessages(context, filters) {
  const convIds = filters.conversations.length
    ? new Set(filters.conversations.map(t => resolveConversationToken(context, t, '--conversation')))
    : null;
  const domainSet = filters.domains.length ? new Set(filters.domains) : null;
  const purposeSet = filters.purposes.length ? new Set(filters.purposes) : null;
  const anyFilter = hasSelectionFilters(filters);

  let matched = [];
  if (anyFilter) {
    matched = context.users.filter(u => {
      if (convIds && !convIds.has(u.conversationId)) return false;
      if (filters.from || filters.to) {
        if (!u.date) return false;
        if (filters.from && u.date < filters.from) return false;
        if (filters.to && u.date > filters.to) return false;
      }
      if (domainSet || purposeSet) {
        const label = context.ruleLabelOf(u);
        if (domainSet && !domainSet.has(label.domain)) return false;
        if (purposeSet && !purposeSet.has(label.purpose)) return false;
      }
      return true;
    });
  }

  const messageExcludes = new Set();
  const fragmentExcludes = new Map();
  for (const token of filters.excludes) {
    const ex = parseExcludeToken(context, token);
    if (ex.fragment == null) messageExcludes.add(ex.ref);
    else {
      if (!fragmentExcludes.has(ex.ref)) fragmentExcludes.set(ex.ref, new Set());
      fragmentExcludes.get(ex.ref).add(ex.fragment);
    }
  }

  for (const [ref, indexes] of fragmentExcludes) {
    const user = context.userByRef.get(ref);
    const redacted = redactUserMessage(user, ref);
    const knownIndexes = new Set([...redacted.fragments.map(f => f.index), ...redacted.excludedFragments.map(f => f.index)]);
    for (const idx of indexes) {
      if (!knownIndexes.has(idx)) throw new AiError('--exclude 指向不存在的片段编号', 'USAGE');
    }
  }

  const userExcluded = [];
  const selected = [];
  for (const user of matched) {
    if (messageExcludes.has(user.ref)) { userExcluded.push(user.ref); continue; }
    selected.push(user);
  }

  const messages = [];
  const fragmentExcludedCounts = {};
  for (const user of selected) {
    const redacted = redactUserMessage(user, user.ref);
    const excludedByFragment = fragmentExcludes.get(user.ref);
    if (excludedByFragment) {
      const knownIndexes = new Set([...redacted.fragments.map(f => f.index), ...redacted.excludedFragments.map(f => f.index)]);
      for (const idx of excludedByFragment) {
        if (!knownIndexes.has(idx)) throw new AiError('--exclude 指向不存在的片段编号', 'USAGE');
      }
      if (redacted.status === 'included') {
        const removed = redacted.fragments.filter(f => excludedByFragment.has(f.index));
        redacted.fragments = redacted.fragments.filter(f => !excludedByFragment.has(f.index));
        for (const f of removed) { fragmentExcludedCounts.excluded_by_user = (fragmentExcludedCounts.excluded_by_user || 0) + 1; }
        if (!redacted.fragments.length) {
          redacted.status = 'excluded';
          redacted.reasons = ['excluded_by_user_fragment'];
        }
      }
    }
    for (const f of redacted.excludedFragments) fragmentExcludedCounts[f.reason] = (fragmentExcludedCounts[f.reason] || 0) + 1;
    messages.push({ ...redacted, user });
  }

  const includedMessages = messages.filter(m => m.status === 'included');
  const excludedMessages = messages.filter(m => m.status === 'excluded');
  const selection = {
    filters,
    matchedBeforeExclude: matched.length,
    userExcluded,
    messages,
    includedMessages,
    excludedMessages,
    fragmentExcludedCounts,
    counts: {
      total: context.users.length,
      matched: matched.length,
      selected: messages.length,
      excluded: excludedMessages.length,
      included: includedMessages.length,
      userExcluded: userExcluded.length,
    },
  };
  return filters.annualYear ? annualSample(context,selection) : selection;
}

export function renderList(context, selection) {
  const filters = selection.filters;
  const lines = [];
  lines.push(`LocalChatArchive AI 分析 · 会话列表（时区 ${context.timezone}，未读取 Key，未联网）`);
  lines.push(`导出总计：${context.normalized.conversations.length} 段对话，${context.users.length} 条独立主线用户消息`);
  const showMatched = hasSelectionFilters(filters);
  for (const conv of context.normalized.conversations) {
    const code = context.convCodeById.get(conv.id);
    const convUsers = context.users.filter(u => u.conversationId === conv.id);
    const refs = convUsers.length ? `${convUsers[0].ref}–${convUsers[convUsers.length - 1].ref}` : '无';
    const dates = convUsers.map(u => u.date).filter(Boolean).sort();
    const range = dates.length ? `${dates[0]}..${dates[dates.length - 1]}` : '无有效日期';
    let extra = '';
    if (showMatched) {
      const matched = convUsers.filter(u => selection.messages.some(m => m.ref === u.ref) || selection.userExcluded.includes(u.ref));
      const selectedRefs = selection.messages.filter(m => m.conversationId === conv.id).map(m => m.ref);
      if (!matched.length && !selection.messages.some(m => m.conversationId === conv.id)) continue;
      extra = `  匹配 ${matched.length} 条：${selectedRefs.length ? selectedRefs.join(', ') : '（均被排除）'}`;
    }
    lines.push(`${code}  ${conv.id}  ${range}  用户消息 ${convUsers.length} 条（${refs}）  选择：--conversation code:${code} 或 --conversation id:${conv.id}${extra}`);
  }
  if (showMatched) {
    lines.push(`筛选结果：匹配 ${selection.counts.matched} 条，用户排除 ${selection.counts.userExcluded} 条，选中 ${selection.counts.selected} 条；完全排除 ${selection.counts.excluded} 条，纳入 ${selection.counts.included} 条`);
  } else {
    lines.push('提示：默认不选中任何消息；请用 --conversation code:C1（或 id:<会话ID>）/ --from / --to / --domain 筛选，或显式加 --all 选择全量。');
  }
  return lines.join('\n') + '\n';
}
