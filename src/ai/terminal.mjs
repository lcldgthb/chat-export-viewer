// Terminal I/O helpers. Sanitizes control characters before printing untrusted text so that
// escape sequences cannot hide the real target or outgoing content. Never handles API keys.

import readline from 'node:readline/promises';
import { stdin, stdout, stderr } from 'node:process';

export function sanitizeForTerminal(value) {
  return String(value ?? '')
    .replace(/\u001b/g, '\\x1b')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ch => '\\x' + ch.charCodeAt(0).toString(16).padStart(2, '0'))
    .replace(/[\u0080-\u009f]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
}

export function createTerminalIO({ input = stdin, output = stdout, error = stderr } = {}) {
  const interactive = !!(input.isTTY && output.isTTY);
  let rl = null;
  const ensureRl = () => {
    if (!rl) rl = readline.createInterface({ input, output });
    return rl;
  };
  return {
    isTTY: interactive,
    write(text) { output.write(sanitizeForTerminal(text)); },
    writeErr(text) { error.write(sanitizeForTerminal(text)); },
    async readLine(prompt) {
      if (!interactive) return null;
      const answer = await ensureRl().question(prompt);
      return String(answer ?? '').trim();
    },
    close() { if (rl) { try { rl.close(); } catch { /* ignore */ } rl = null; } },
  };
}
