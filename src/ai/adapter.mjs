// OpenAI-compatible Chat Completions adapter (non-streaming). This is the ONLY module that
// performs network I/O. Request construction, response limits and error classification live here;
// no API key, header, body or raw response is ever logged, returned in errors, or persisted.

export const DEFAULT_TIMEOUT_MS = 60000;
export const DEFAULT_MAX_RESPONSE_BYTES = 262144;

async function defaultTransport({ url, headers, body, timeoutMs, maxResponseBytes, fetchImpl }) {
  const fetchFn = fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== 'function') return { kind: 'network' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res;
    try {
      res = await fetchFn(url, { method: 'POST', headers, body, redirect: 'error', signal: controller.signal });
    } catch (e) {
      if (controller.signal.aborted) return { kind: 'timeout' };
      return { kind: 'network' };
    }
    const status = res.status;
    try {
      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let total = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxResponseBytes) {
            try { await reader.cancel(); } catch { /* ignore */ }
            return { kind: 'response', status, tooLarge: true };
          }
          chunks.push(Buffer.from(value));
        }
        return { kind: 'response', status, bodyText: Buffer.concat(chunks).toString('utf8') };
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > maxResponseBytes) return { kind: 'response', status, tooLarge: true };
      return { kind: 'response', status, bodyText: buf.toString('utf8') };
    } catch {
      if (controller.signal.aborted) return { kind: 'timeout' };
      return { kind: 'network' };
    }
  } finally {
    clearTimeout(timer);
  }
}

function finiteNonNegative(n) {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

/**
 * @param {{transport?: Function, fetchImpl?: Function, timeoutMs?: number, maxResponseBytes?: number}} options
 */
export function createChatAdapter(options = {}) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const transport = options.transport || (req => defaultTransport({ ...req, fetchImpl: options.fetchImpl }));

  return {
    async complete({ endpoint, apiKey, body, batchId }) {
      const headers = {
        'content-type': 'application/json',
        accept: 'application/json',
        authorization: 'Bearer ' + apiKey,
      };
      let res;
      try {
        res = await transport({ url: endpoint, method: 'POST', headers, body, timeoutMs, maxResponseBytes });
      } catch (e) {
        const code = e && (e.name === 'AbortError' || e.name === 'TimeoutError') ? 'timeout' : 'network';
        return { ok: false, code, retryable: false, billingUnknown: true };
      }
      if (!res || typeof res !== 'object') return { ok: false, code: 'network', retryable: false, billingUnknown: true };
      if (res.kind === 'timeout') return { ok: false, code: 'timeout', retryable: false, billingUnknown: true };
      if (res.kind === 'network') return { ok: false, code: 'network', retryable: false, billingUnknown: true };
      const status = res.status;
      if (res.tooLarge) return { ok: false, code: 'response_too_large', status, retryable: false, billingUnknown: false };
      if (status === 401 || status === 403) return { ok: false, code: 'auth_failed', status, retryable: false, billingUnknown: false };
      if (status === 429) return { ok: false, code: 'rate_limited', status, retryable: true, billingUnknown: false };
      if (status >= 500) return { ok: false, code: 'server_error', status, retryable: false, billingUnknown: true };
      if (status < 200 || status >= 300) return { ok: false, code: 'http_error', status, retryable: false, billingUnknown: false };
      let parsed;
      try { parsed = JSON.parse(res.bodyText); } catch { return { ok: false, code: 'response_invalid', status, retryable: false, billingUnknown: false }; }
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.choices) || parsed.choices.length === 0) {
        return { ok: false, code: 'response_invalid', status, retryable: false, billingUnknown: false };
      }
      const choice = parsed.choices[0];
      if (!choice || typeof choice !== 'object') return { ok: false, code: 'response_invalid', status, retryable: false, billingUnknown: false };
      if (choice.finish_reason !== undefined && choice.finish_reason !== null && choice.finish_reason !== 'stop') {
        return { ok: false, code: 'response_invalid', status, retryable: false, billingUnknown: false };
      }
      const message = choice.message;
      if (!message || typeof message !== 'object') return { ok: false, code: 'response_invalid', status, retryable: false, billingUnknown: false };
      const hasToolCalls = message.tool_calls !== undefined && message.tool_calls !== null && !(Array.isArray(message.tool_calls) && message.tool_calls.length === 0);
      const hasFunctionCall = message.function_call !== undefined && message.function_call !== null;
      const hasRefusal = message.refusal !== undefined && message.refusal !== null && !(typeof message.refusal === 'string' && message.refusal.trim() === '');
      if (hasToolCalls || hasFunctionCall || hasRefusal) {
        return { ok: false, code: 'response_invalid', status, retryable: false, billingUnknown: false };
      }
      if (typeof message.content !== 'string') return { ok: false, code: 'response_invalid', status, retryable: false, billingUnknown: false };
      let usage = null;
      let actualTokens = null;
      if (parsed.usage && typeof parsed.usage === 'object' && finiteNonNegative(parsed.usage.prompt_tokens) && finiteNonNegative(parsed.usage.completion_tokens)) {
        usage = { promptTokens: parsed.usage.prompt_tokens, completionTokens: parsed.usage.completion_tokens };
        actualTokens = usage.promptTokens + usage.completionTokens;
        if (finiteNonNegative(parsed.usage.total_tokens)) usage.totalTokens = parsed.usage.total_tokens;
      }
      return { ok: true, content: message.content, usage, actualTokens, status };
    },
  };
}
