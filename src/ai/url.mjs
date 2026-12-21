// Custom OpenAI-compatible service URL validation and API key binding.
// Only user-supplied HTTPS service roots are accepted; no implicit /v1, no HTTP fallback.

import { AiError } from './errors.mjs';

export const LIMIT_FIELDS = ['max_completion_tokens', 'max_tokens'];

function fail(message) { throw new AiError(message, 'USAGE'); }

function hasUnsafePathSyntax(raw) {
  const afterScheme = raw.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '');
  const slash = afterScheme.indexOf('/');
  const rawPath = slash === -1 ? '' : afterScheme.slice(slash).replace(/\/+$/, '');
  if (!rawPath) return false;
  if (rawPath.includes('\\') || rawPath.includes('//')) return true;
  if (/(^|\/)\.{1,2}(\/|$)/.test(rawPath)) return true;
  if (/%2e|%2f|%5c/i.test(rawPath)) return true;
  return false;
}

/**
 * Normalize a service root URL.
 * Returns { root, endpoint, host, path } where endpoint = root + "/chat/completions" exactly once.
 */
export function normalizeBaseUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 2048) fail('服务地址格式无效：请填写完整的 HTTPS 服务根地址（例如 https://gateway.example/v1）');
  const s = raw.trim();
  if (/[\u0000-\u001f\u007f\s\\]/.test(s)) fail('服务地址包含空白、反斜杠或控制字符，已拒绝');
  if (/^http:\/\//i.test(s)) fail('只接受 HTTPS 服务地址；不会为测试或便捷而放开 HTTP');
  if (!/^https:\/\//i.test(s)) fail('服务地址必须以 https:// 开头');
  if (s.includes('?') || s.includes('#')) fail('服务地址不能包含查询参数或片段');
  if (hasUnsafePathSyntax(s)) fail('服务地址包含歧义路径（重复斜杠、. 或 .. 段、编码斜杠或反斜杠），已拒绝');
  if (/sk-[A-Za-z0-9_-]{8,}/.test(s)) fail('服务地址中疑似包含密钥，已拒绝；请把密钥只放在环境变量 LOCALCHAT_API_KEY 中');
  let u;
  try { u = new URL(s); } catch { fail('服务地址无法解析，请检查主机名、端口和路径'); }
  if (u.protocol !== 'https:') fail('只接受 HTTPS 服务地址');
  if (u.username || u.password) fail('服务地址不能包含账号或密码等用户信息');
  if (u.search || u.hash) fail('服务地址不能包含查询参数或片段');
  if (!u.hostname) fail('服务地址缺少主机名');
  const pathname = u.pathname || '/';
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { fail('服务地址路径编码无效'); }
  const decodedTrim = decoded.replace(/\/+$/, '');
  if (/[\u0000-\u001f\u007f\\]/.test(decoded) || decodedTrim.includes('//') || /(^|\/)\.{1,2}(\/|$)/.test(decodedTrim)) {
    fail('服务地址包含歧义路径，已拒绝');
  }
  const stripped = pathname.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(stripped)) {
    fail('服务地址已包含 /chat/completions：请只填写服务根路径（例如 https://gateway.example/v1），程序会自动追加一次 /chat/completions');
  }
  if (/\/chat\/completions\//i.test(stripped)) fail('服务地址路径不应包含 /chat/completions 子路径');
  const root = u.origin + (stripped === '' ? '' : stripped);
  return { root, endpoint: root + '/chat/completions', host: u.host, path: stripped || '/' };
}

export function validateLimitField(value) {
  if (value == null) return 'max_completion_tokens';
  if (!LIMIT_FIELDS.includes(value)) fail('输出上限字段只能是 max_completion_tokens 或 max_tokens');
  return value;
}

/**
 * Read the dedicated API key only after send confirmation. Requires LOCALCHAT_KEY_FOR
 * to equal the normalized service root (including path). Never falls back to other keys.
 */
export function readKeyBinding(env, root) {
  const rawKey = env?.LOCALCHAT_API_KEY;
  const rawFor = env?.LOCALCHAT_KEY_FOR;
  if (typeof rawKey !== 'string' || !rawKey.trim()) return { ok: false, reason: 'missing_key' };
  const key = rawKey.trim();
  if (/[\s\u0000-\u001f\u007f]/.test(key)) return { ok: false, reason: 'invalid_key' };
  if (typeof rawFor !== 'string' || !rawFor.trim()) return { ok: false, reason: 'missing_binding' };
  let bound;
  try { bound = normalizeBaseUrl(rawFor); } catch { return { ok: false, reason: 'invalid_binding' }; }
  if (bound.root !== root) return { ok: false, reason: 'binding_mismatch' };
  return { ok: true, key };
}

export function keyErrorText(reason) {
  switch (reason) {
    case 'missing_key': return '未设置环境变量 LOCALCHAT_API_KEY，未发送任何请求';
    case 'invalid_key': return '环境变量 LOCALCHAT_API_KEY 格式无效，未发送任何请求';
    case 'missing_binding': return '未设置环境变量 LOCALCHAT_KEY_FOR（必须等于规范化后的服务根地址），未发送任何请求';
    case 'invalid_binding': return '环境变量 LOCALCHAT_KEY_FOR 不是有效的 HTTPS 服务根地址，未发送任何请求';
    case 'binding_mismatch': return 'LOCALCHAT_KEY_FOR 与本次目标服务根地址不一致；请为这个服务单独配置密钥与绑定后重新确认，未发送任何请求';
    default: return '密钥绑定校验失败，未发送任何请求';
  }
}
