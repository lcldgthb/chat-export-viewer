// Strict command-line parsing shared by build/verify/launcher entry points.

export class CliError extends Error {}

/**
 * @param {string[]} argv
 * @param {{ value?: string[], boolean?: string[] }} spec
 */
export function parseArgs(argv, spec = {}) {
  const valueFlags = new Set(spec.value || []);
  const booleanFlags = new Set(spec.boolean || []);
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') { out.help = true; continue; }
    if (typeof arg !== 'string' || !arg.startsWith('--')) throw new CliError(`无法识别的参数：${arg}（选项以 -- 开头，查看帮助请加 --help）`);
    let name = arg;
    let val;
    const eq = arg.indexOf('=');
    if (eq > 0) { name = arg.slice(0, eq); val = arg.slice(eq + 1); }
    const key = name.slice(2);
    if (booleanFlags.has(key)) {
      if (val !== undefined) throw new CliError(`${name} 不接受取值`);
      out[key] = true;
      continue;
    }
    if (!valueFlags.has(key)) {
      const hint = key === 'ai' ? '（此入口仅支持离线生成，AI 请另用 analyze-ai.mjs）' : '';
      throw new CliError(`不支持的选项：${name}${hint}`);
    }
    if (val === undefined) {
      if (i + 1 >= argv.length || (typeof argv[i + 1] === 'string' && argv[i + 1].startsWith('--'))) throw new CliError(`${name} 缺少取值`);
      val = argv[++i];
    }
    if (val === '') throw new CliError(`${name} 的取值不能为空`);
    if (out[key] !== undefined) throw new CliError(`${name} 重复出现`);
    out[key] = val;
  }
  return out;
}
