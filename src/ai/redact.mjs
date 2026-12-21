// Data minimization: turn approved original text segments into outgoing redacted fragments.
// Never serializes rawText, message objects, attachments, titles, IDs, paths, URLs or credentials.

export const PLACEHOLDER_RE = /\[(?:图片已省略|代码已省略|[^\]]*已隐藏)\]/;
const PLACEHOLDER_RE_G = /\[(?:图片已省略|代码已省略|[^\]]*已隐藏)\]/g;

const RULES = [
  [/!\[[^\]]*\]\([^)]*\)/g, '[图片已省略]'],
  [/<https?:\/\/[^>\s]+>/gi, '[链接已隐藏]'],
  [/\bsandbox:[^\s<>()\[\]{}"']+/gi, '[链接已隐藏]'],
  [/\bhttps?:\/\/[^\s<>()\[\]{}"']+/gi, '[链接已隐藏]'],
  [/\bwww\.[^\s<>()\[\]{}"']+/gi, '[链接已隐藏]'],
  [/`+[^`]*`+/g, '[代码已省略]'],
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
  [/\b[A-Za-z]:\\[^\s<>()\[\]{}"']+/g, '[路径已隐藏]'],
  [/\b[A-Za-z]:\/[^\s<>()\[\]{}"']+/g, '[路径已隐藏]'],
  [/\\\\[^\s<>()\[\]{}"']+/g, '[路径已隐藏]'],
  [/(?<![\w.])\/(?:Users|home|root|tmp|var|etc|opt|mnt|private|workspace)\/[^\s<>()\[\]{}"']*/g, '[路径已隐藏]'],
  [/(?<![\w])(?:\.\.?\/)[^\s<>()\[\]{}"']+/g, '[路径已隐藏]'],
  [/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g, '[编号已隐藏]'],
  [/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[地址已隐藏]'],
  [/\b\d{6,}\b/g, '[编号已隐藏]'],
  [/\b(?=[A-Za-z0-9_-]{14,}\b)(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{14,}\b/g, '[编号已隐藏]'],
];

/** Redact sensitive spans in a single text fragment. Returns { text, redactions }. */
export function redactText(text) {
  let s = String(text ?? '');
  let redactions = 0;
  s = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, (_, label) => { redactions++; return label || '[链接已隐藏]'; });
  for (const [re, replacement] of RULES) {
    s = s.replace(re, () => { redactions++; return replacement; });
  }
  s = s.replace(/[ \t]{2,}/g, ' ').replace(/\s+([，。！？；：,.!?;:])/g, '$1').replace(/\n{3,}/g, '\n\n').trim();
  return { text: s, redactions };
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
  for (const [re] of RULES) {
    re.lastIndex = 0;
    if (re.test(s)) return true;
  }
  return /\[([^\]]*)\]\([^)]*\)/.test(s);
}

const CLEAN_REASON = {
  image_only: 'image_only',
  empty: 'empty',
  referential: 'referential',
  quoted_or_code_only: 'quoted_or_code_only',
  pasted_material: 'pasted_material',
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
  for (const seg of baseSegments) {
    index++;
    const start = Math.max(0, Math.min(user.rawText.length, seg.start));
    const end = Math.max(start, Math.min(user.rawText.length, seg.end));
    const original = user.rawText.slice(start, end);
    const { text } = redactText(original);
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
