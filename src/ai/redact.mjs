// Data minimization: turn approved original text segments into outgoing redacted fragments.
// Never serializes rawText, message objects, attachments, titles, IDs, paths, URLs or credentials.

export const PLACEHOLDER_RE = /\[(?:图片已省略|代码已省略|附件已省略|文件已省略|[^\]]*已隐藏)\]/;
const PLACEHOLDER_RE_G = /\[(?:图片已省略|代码已省略|附件已省略|文件已省略|[^\]]*已隐藏)\]/g;

const FILE_EXT = 'pdf|png|jpe?g|gif|webp|svg|txt|md|csv|xlsx?|docx?|pptx?|zip|rar|7z|json|jsonl|ya?ml|py|cpp|cc|cxx|h|hpp|js|mjs|ts|log|dat|exe|sh|bat|ps1|apk|mp3|mp4|mov';
const LOCAL_TARGET_RE = /^(?:sandbox:|file:|data:|mailto:|\/|~|\.{1,2}\/|[A-Za-z]:[\\/]|\\\\)/i;
const URL_TARGET_RE = /^https?:\/\//i;
const LABEL_SENSITIVE_RE = new RegExp(`(?:\\/[^\\s]|\\\\|:\\/|https?:\\/\\/|[\\w\\u4e00-\\u9fff.-]+\\.(?:${FILE_EXT})\\b|sk-[A-Za-z0-9_-]{8,}|@)`, 'i');
const CREDENTIAL_CUE_RE = /(?:api[_-]?key|apikey|access[_-]?token|token|secret|password|passwd|pwd|密码|口令)\s*(?:[:=：]|是)?\s*$/i;

const SENSITIVE_RULES = [
  [/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[凭据已隐藏]'],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[凭据已隐藏]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[凭据已隐藏]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, '[凭据已隐藏]'],
  [/\b(?:api[_-]?key|apikey|access[_-]?token|token|secret|password|passwd|pwd)\s*[:=：]\s*\S+/gi, '[凭据已隐藏]'],
  [/(?:密码|口令)\s*[:=：]\s*\S+/g, '[凭据已隐藏]'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[凭据已隐藏]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[邮箱已隐藏]'],
  [/(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d{9}(?!\d)/g, '[电话已隐藏]'],
  [/(?<!\d)0\d{2,3}-\d{7,8}(?!\d)/g, '[电话已隐藏]'],
  [/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g, '[编号已隐藏]'],
  [/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[地址已隐藏]'],
  [/\b\d{6,}\b/g, '[编号已隐藏]'],
  [/\b(?=[A-Za-z0-9_-]{14,}\b)(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{14,}\b/g, '[编号已隐藏]'],
];

/** Remove Markdown images/links (balanced brackets & parentheses, reference style) and raw HTML resource tags. */
function stripMarkup(text, stats) {
  let out = '';
  let i = 0;
  const s = text;
  const readBalanced = (start, open, close) => {
    let depth = 0;
    for (let j = start; j < s.length; j++) {
      const c = s[j];
      if (c === '\\') { j++; continue; }
      if (c === open) depth++;
      else if (c === close) { depth--; if (depth === 0) return j; }
    }
    return -1;
  };
  while (i < s.length) {
    const ch = s[i];
    // Reference definitions: [label]: target
    if (ch === '[' && (i === 0 || s[i - 1] === '\n')) {
      const lineEnd = s.indexOf('\n', i);
      const line = s.slice(i, lineEnd === -1 ? s.length : lineEnd);
      if (/^\[[^\]]+\]:\s*\S/.test(line)) { out += '[链接已隐藏]'; stats.redactions++; i = lineEnd === -1 ? s.length : lineEnd; continue; }
    }
    if (ch === '!' && s[i + 1] === '[') {
      const labelEnd = readBalanced(i + 1, '[', ']');
      if (labelEnd > 0) {
        if (s[labelEnd + 1] === '(') {
          const targetEnd = readBalanced(labelEnd + 1, '(', ')');
          if (targetEnd > 0) { out += '[图片已省略]'; stats.redactions++; i = targetEnd + 1; continue; }
        }
        if (s[labelEnd + 1] === '[') {
          const refEnd = readBalanced(labelEnd + 1, '[', ']');
          if (refEnd > 0) { out += '[图片已省略]'; stats.redactions++; i = refEnd + 1; continue; }
        }
      }
    }
    if (ch === '[') {
      const labelEnd = readBalanced(i, '[', ']');
      if (labelEnd > 0) {
        const label = s.slice(i + 1, labelEnd);
        if (s[labelEnd + 1] === '(') {
          const targetEnd = readBalanced(labelEnd + 1, '(', ')');
          if (targetEnd > 0) {
            const target = s.slice(labelEnd + 2, targetEnd).trim();
            const targetPath = target.replace(/^<|>$/g, '').split(/\s+/)[0] || '';
            if (LOCAL_TARGET_RE.test(targetPath) || !URL_TARGET_RE.test(targetPath)) out += '[附件已省略]';
            else if (LABEL_SENSITIVE_RE.test(label)) out += '[链接已隐藏]';
            else out += label || '[链接已隐藏]';
            stats.redactions++; i = targetEnd + 1; continue;
          }
        }
        if (s[labelEnd + 1] === '[') {
          const refEnd = readBalanced(labelEnd + 1, '[', ']');
          if (refEnd > 0) {
            const ref = s.slice(labelEnd + 2, refEnd);
            out += (LABEL_SENSITIVE_RE.test(label) || new RegExp(`\\.(?:${FILE_EXT})\\b`, 'i').test(ref) || !ref) ? '[附件已省略]' : '[链接已隐藏]';
            stats.redactions++; i = refEnd + 1; continue;
          }
        }
      }
    }
    if (ch === '<' && /[A-Za-z/!]/.test(s[i + 1] || '')) {
      const end = s.indexOf('>', i + 1);
      if (end > 0) {
        const tag = s.slice(i + 1, end);
        if (/^img\b/i.test(tag)) { out += '[图片已省略]'; stats.redactions++; i = end + 1; continue; }
        if (/^a\b/i.test(tag)) {
          const close = s.toLowerCase().indexOf('</a>', end + 1);
          if (close > 0) {
            const inner = s.slice(end + 1, close);
            out += inner.replace(/<[^>]*>/g, '').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, '[邮箱已隐藏]');
            stats.redactions++; i = close + 4; continue;
          }
        }
        if (/^(?:script|style|iframe|object|embed|link|meta|base|form|input|video|audio|source)\b/i.test(tag)) {
          out += ' '; stats.redactions++; i = end + 1; continue;
        }
      }
    }
    out += ch; i++;
  }
  return out;
}

function redactLinePaths(line, stats) {
  let s = line;
  const sub = (re, fn) => { s = s.replace(re, (...args) => { stats.redactions++; return typeof fn === 'function' ? fn(...args) : fn; }); };
  // sandbox references and Windows/UNC/POSIX paths with spaces or CJK characters: remove to end of line.
  sub(/\bsandbox:[^\r\n]*/gi, '[链接已隐藏]');
  sub(/(^|[\s("'“”‘’（【=])([A-Za-z]:[\\/][^\r\n]*)/g, (_, pre) => pre + '[路径已隐藏]');
  sub(/(^|[\s("'“”‘’（【=])(\\\\[^\r\n]*)/g, (_, pre) => pre + '[路径已隐藏]');
  sub(/(^|[\s("'“”‘’（【=])((?:~|\.{1,2})?\/(?:Users|home|root|tmp|var|etc|opt|mnt|private|workspace|Volumes|Desktop|Documents|Downloads)\/[^\r\n]*)/g, (_, pre) => pre + '[路径已隐藏]');
  sub(/(^|[\s("'“”‘’（【=])((?:~|\.{1,2})\/[^\r\n]*)/g, (_, pre) => pre + '[路径已隐藏]');
  sub(/(?<![\w:])(?:\/[A-Za-z0-9._-]+){2,}(?:\/[^\s]*)?/g, '[路径已隐藏]');
  // Quoted or simple file names / attachment names.
  sub(new RegExp(`["'“”‘’][^"'“”‘’\\n]{1,80}\\.(?:${FILE_EXT})["'“”‘’]`, 'gi'), '[文件已省略]');
  sub(new RegExp(`(?<![\\w.-])[\\w\\u4e00-\\u9fff-]+\\.(?:${FILE_EXT})\\b`, 'gi'), '[文件已省略]');
  return s;
}

/** Redact sensitive spans in a single text fragment. Returns { text, redactions }. */
export function redactText(text) {
  const stats = { redactions: 0 };
  let s = String(text ?? '');
  s = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
  // 1. Markup/images/links first, so image descriptions and attachment labels are removed as a whole.
  s = stripMarkup(s, stats);
  // 2. Line-wise paths, URLs, credentials, contacts, IDs.
  s = s.split('\n').map(line => {
    let l = redactLinePaths(line, stats);
    l = l.replace(/<https?:\/\/[^>\s]+>/gi, () => { stats.redactions++; return '[链接已隐藏]'; });
    l = l.replace(/\bhttps?:\/\/[^\s<>()[\]{}"']+/gi, () => { stats.redactions++; return '[链接已隐藏]'; });
    l = l.replace(/\bwww\.[^\s<>()[\]{}"']+/gi, () => { stats.redactions++; return '[链接已隐藏]'; });
    l = l.replace(/`+[^`]*`+/g, () => { stats.redactions++; return '[代码已省略]'; });
    for (const [re, rep] of SENSITIVE_RULES) {
      l = l.replace(re, () => { stats.redactions++; return rep; });
    }
    return l;
  }).join('\n');
  s = s.replace(/[ \t]{2,}/g, ' ').replace(/\s+([，。！？；：,.!?;:])/g, '$1').replace(/\n{3,}/g, '\n\n').trim();
  return { text: s, redactions: stats.redactions };
}

/** Meaningful text left after removing placeholders, whitespace, punctuation and symbols. */
export function meaningfulText(text) {
  return String(text ?? '').replace(PLACEHOLDER_RE_G, '').replace(/[\s\p{P}\p{S}]/gu, '');
}

export function containsPlaceholder(text) {
  return PLACEHOLDER_RE.test(String(text ?? ''));
}

export function containsSensitiveSpan(text) {
  const s = String(text ?? '');
  if (PLACEHOLDER_RE.test(s)) return true;
  if (/\[([^\]]*)\]\([^)]*\)/.test(s)) return true;
  if (/\b(?:https?:\/\/|www\.|sandbox:)/i.test(s)) return true;
  if (/\b[A-Za-z]:[\\/]|\\\\|(?:^|[\s"'(])(?:~|\.{1,2})?\/(?:Users|home|root|tmp|etc|opt|mnt|private)\//.test(s)) return true;
  if (new RegExp(`\\b[\\w\\u4e00-\\u9fff-]+\\.(?:${FILE_EXT})\\b`, 'i').test(s)) return true;
  for (const [re] of SENSITIVE_RULES) {
    const fresh = new RegExp(re.source, re.flags);
    if (fresh.test(s)) return true;
  }
  return false;
}

const CLEAN_REASON = {
  image_only: 'image_only', empty: 'empty', referential: 'referential',
  quoted_or_code_only: 'quoted_or_code_only', pasted_material: 'pasted_material',
};

/**
 * Build the redacted view of one selected user message from its V1-cleaned valid segments.
 * Returns { ref, status: 'included'|'excluded', fragments, excludedFragments, reasons }.
 */
export function redactUserMessage(user, ref) {
  const excludedFragments = [];
  const fragments = [];
  const baseSegments = Array.isArray(user.segments) && user.segments.length ? user.segments : [];
  if (!user.analysisText || !baseSegments.length) {
    const reason = CLEAN_REASON[user.cleanReason] || 'no_valid_text';
    return { ref, status: 'excluded', fragments: [], excludedFragments: [{ index: 0, reason }], reasons: [reason] };
  }
  let index = 0;
  let credentialPending = false;
  for (const seg of baseSegments) {
    index++;
    const start = Math.max(0, Math.min(user.rawText.length, seg.start));
    const end = Math.max(start, Math.min(user.rawText.length, seg.end));
    const original = user.rawText.slice(start, end);
    if (credentialPending) {
      // A credential keyword ended the previous line; never send the following value line.
      credentialPending = false;
      if (meaningfulText(original).length) { excludedFragments.push({ index, reason: 'credential_value' }); continue; }
    }
    const { text } = redactText(original);
    if (CREDENTIAL_CUE_RE.test(text.trim())) {
      credentialPending = true;
      excludedFragments.push({ index, reason: 'credential_cue' });
      continue;
    }
    if (meaningfulText(text).length < 2) {
      excludedFragments.push({ index, reason: 'sensitive_only' });
      continue;
    }
    fragments.push({ index, text, originalStart: start, originalEnd: end });
  }
  if (!fragments.length) {
    const reasons = [...new Set(excludedFragments.map(f => f.reason))];
    return { ref, status: 'excluded', fragments: [], excludedFragments, reasons };
  }
  return { ref, status: 'included', fragments, excludedFragments, reasons: [] };
}

/** Sanitize model-provided text before storing/rendering: strip control chars and known secrets. */
export function sanitizeModelText(text, secrets = []) {
  let s = String(text ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) s = s.split(secret).join('[已隐藏]');
  }
  return s.trim();
}
