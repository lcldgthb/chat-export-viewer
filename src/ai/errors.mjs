// Shared error/exit-code definitions for the V2 AI analysis CLI.

export const EXIT = { OK: 0, USAGE: 2, VALIDATION: 3, CANCELLED: 4, PARTIAL: 5 };

export class AiError extends Error {
  constructor(message, kind = 'USAGE', detail = {}) {
    super(message);
    this.name = 'AiError';
    this.kind = kind;
    this.exitCode = EXIT[kind] ?? 1;
    this.detail = detail;
  }
}

/** Remove known secret values from any message before printing or persisting it. */
export function redactSecrets(text, secrets = []) {
  let s = String(text ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) s = s.split(secret).join('[已隐藏]');
  }
  return s;
}
