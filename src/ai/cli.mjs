// V2 AI analysis CLI (argument parsing + dispatch). Exported for tests with injected transport,
// terminal and clock; analyze-ai.mjs is the thin real entry point.

import { parseArgs, CliError } from '../args.mjs';
import { AiError, EXIT, redactSecrets } from './errors.mjs';
import { normalizeBaseUrl, validateLimitField } from './url.mjs';
import { createTerminalIO, sanitizeForTerminal } from './terminal.mjs';
import { runListMode, runPreviewMode, runSendMode, runResumeMode, previewDefaults } from './pipeline.mjs';
import { DEFAULT_LIMITS } from './plan.mjs';

export const HELP = `LocalChatArchive V3 · AI 深度分析与年度回信（自备 API Key、自定义 OpenAI 兼容服务）

三种用法（前两种完全离线、不读 Key；只有 --send / --resume --send 会联网）：
  1) 仅还原/本地分析：见 README 的 build-archive.mjs；--analysis 始终离线。
  2) 本地选区与预览（默认模式，不读 Key、不联网、不写含正文文件）：
     node analyze-ai.mjs --source <导出目录> --archive <已校验档案目录> --list
     node analyze-ai.mjs --source <导出目录> --archive <档案> --preview --conversation <code:C1或id:会话ID> --from YYYY-MM-DD --to YYYY-MM-DD --base-url https://gateway.example/v1 --model demo-model
  3) 明确发送（交互式终端输入当次确认短语后才请求）：
     node analyze-ai.mjs --source <导出目录> --archive <档案> --send --output <全新结果目录> --conversation <...> --base-url https://gateway.example/v1 --model demo-model

选区（不同条件取交集，同一维度逗号列表取并集；默认空选，只有显式 --all 才选全量）：
  --annual-year YYYY     从 --annual 档案选择一个年份，预览全年汇总和最多 12 条脱敏选摘，单轮生成 AI 年报。
                         可用 --exclude 排除选摘（不改变汇总），不与 --all、--list 或其他筛选混用。
  --conversation <列表>  显式写法 code:C1（本地编号）或 id:<会话ID>；无冲突时可简写为 C1 或真实 ID；
                         若本地编号与另一会话真实 ID 重名/大小写冲突，裸写会被拒绝并提示改用显式写法
  --from / --to <日期>   YYYY-MM-DD，按档案时区含首尾；带日期筛选时不包含无有效时间的消息
  --domain / --purpose   规则初分领域/目的（逗号列表）
  --exclude <列表>       排除具体消息或片段：U01、U01.2、code:C1#m0、id:<会话ID>#m0.2；排除优先
  --all                  无其他筛选时选择全部独立主线用户消息
  --list 会输出可直接复制的 code:/id: 选择写法；确认摘要显示实际选中会话的本地编号与日期范围

目标与限额：
  --base-url <URL>       完整 HTTPS 服务根地址（如 https://gateway.example/v1）；程序只追加一次 /chat/completions；不自动补 /v1；已填完整接口路径会报错
  --model <名称>         服务商模型名
  --limit-field <字段>   max_completion_tokens（默认）或 max_tokens，二者只发一个
  --max-requests <n>     全程最大请求数（默认 4，含重试与综合轮）
  --max-input-bytes <n>  每批完整请求体字节上限（默认 12000）
  --max-output-tokens <n> 每次输出上限（默认 2048）
  --max-total-tokens <n> 全程本地预算 tokens（默认 24000）
  --price-input / --price-output <每百万单价> --currency <币种>  可选；三者齐全才估算费用，否则显示“费用未知”
  --max-cost <金额>      可选金额上限；缺少单价/币种时禁止发送
  --timeout-ms <n>       单次请求超时（默认 60000）；初发、429 重试、综合轮与恢复使用同一已确认值，恢复时不可更改

Key 安全配置（只在确认发送后由本机进程读取；不要写进命令行或仓库）：
  LOCALCHAT_API_KEY   本服务专用 API Key
  LOCALCHAT_KEY_FOR   必须等于规范化后的服务根地址（含路径），例如 https://gateway.example/v1
  换服务必须重新配置这两个变量并重新确认；不会读取 OPENAI_API_KEY 等其他变量，也不读取 .env。

Bash 无密钥预览：
  node analyze-ai.mjs --source ./examples/demo-export --archive ./local-output/reader --preview --conversation demo-algo --from 2026-11-02 --to 2026-11-02 --base-url https://gateway.example/v1 --model demo-model
PowerShell 无密钥预览：
  node analyze-ai.mjs --source ./examples/demo-export --archive ./local-output/reader --preview --conversation demo-algo --from 2026-11-02 --to 2026-11-02 --base-url https://gateway.example/v1 --model demo-model
Bash 发送（先在交互式终端核对预览并输入确认短语）：
  export LOCALCHAT_API_KEY='你的服务专用Key'
  export LOCALCHAT_KEY_FOR='https://gateway.example/v1'
  node analyze-ai.mjs --source ./examples/demo-export --archive ./local-output/reader --send --output ./local-output/insights-ai/run-01 --conversation demo-algo --from 2026-11-02 --to 2026-11-02 --base-url https://gateway.example/v1 --model demo-model
PowerShell 发送：
  $env:LOCALCHAT_API_KEY='你的服务专用Key'
  $env:LOCALCHAT_KEY_FOR='https://gateway.example/v1'
  node analyze-ai.mjs --source ./examples/demo-export --archive ./local-output/reader --send --output ./local-output/insights-ai/run-01 --conversation demo-algo --from 2026-11-02 --to 2026-11-02 --base-url https://gateway.example/v1 --model demo-model
取消：在预览输入 q，或在确认提示直接回车 / 输入其他内容，均不会发送任何请求。
恢复（已成功批次不重发；待核对批次不静默重发；需重新确认）：
  node analyze-ai.mjs --resume ./local-output/insights-ai/.run-01.ai-state --send
  恢复模式不接受更改范围、排除、预算、费用、模型或超时的参数（例如 --exclude/--max-cost/--timeout-ms）；
  需要变更时请用新的输出目录重新发送。恢复确认前会再次显示规范化完整 URL、模型、选区、待发批次、
  已用/剩余额度、费用或“费用未知”、数据政策“政策未核实”，并可用 v B01 / v U01 查看待发内容；
  状态结构或逐次尝试账本自相矛盾、状态目录与输出不对应、旧版本状态都会被拒绝且零请求。
  预览与发送同样显示数据政策“政策未核实”。
交互预览命令：v <U01|B01> 查看最终待发内容；x <U01> 排除并重算；r 重算；q 结束。
退出码：0 成功；2 参数/配置错误；3 校验失败；4 取消/未确认/缺少或错误 Key（零请求）；5 部分完成或待核对。
`;

function parseIntFlag(value, flag, { min = 1 } = {}) {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw new AiError(`${flag} 必须为不小于 ${min} 的整数`, 'USAGE');
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min) throw new AiError(`${flag} 必须为不小于 ${min} 的整数`, 'USAGE');
  return n;
}

function parseNonNegative(value, flag) {
  if (value === undefined) return undefined;
  if (!/^\d+(?:\.\d+)?$/.test(value)) throw new AiError(`${flag} 必须为非负数字`, 'USAGE');
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new AiError(`${flag} 必须为非负数字`, 'USAGE');
  return n;
}

export function parseCliOptions(args) {
  const url = args['base-url'] !== undefined
    ? normalizeBaseUrl(args['base-url'])
    : { root: '(未指定)', endpoint: '(未指定)', host: '', path: '/' };
  let model = '(未指定)';
  if (args.model !== undefined) {
    const m = String(args.model).trim();
    if (!m || m.length > 200 || /[\u0000-\u001f\u007f]/.test(m)) throw new AiError('--model 取值无效', 'USAGE');
    model = m;
  }
  const limitField = validateLimitField(args['limit-field']);
  const maxRequests = parseIntFlag(args['max-requests'], '--max-requests') ?? DEFAULT_LIMITS.maxRequests;
  const maxInputBytes = parseIntFlag(args['max-input-bytes'], '--max-input-bytes', { min: 256 }) ?? DEFAULT_LIMITS.maxInputBytes;
  const maxOutputTokens = parseIntFlag(args['max-output-tokens'], '--max-output-tokens') ?? DEFAULT_LIMITS.maxOutputTokens;
  const maxTotalTokens = parseIntFlag(args['max-total-tokens'], '--max-total-tokens') ?? DEFAULT_LIMITS.maxTotalTokens;
  const timeoutMs = parseIntFlag(args['timeout-ms'], '--timeout-ms', { min: 100 }) ?? 60000;
  const priceInput = parseNonNegative(args['price-input'], '--price-input');
  const priceOutput = parseNonNegative(args['price-output'], '--price-output');
  const currencyRaw = args.currency;
  let pricing = { known: false };
  if (priceInput !== undefined || priceOutput !== undefined || currencyRaw !== undefined) {
    if (priceInput === undefined || priceOutput === undefined || currencyRaw === undefined) {
      throw new AiError('费用估算需要同时提供 --price-input、--price-output 与 --currency；缺少时不会把费用当作 0', 'USAGE');
    }
    const currency = String(currencyRaw).trim().toUpperCase();
    if (!/^[A-Z0-9]{2,10}$/.test(currency)) throw new AiError('--currency 取值无效（例如 USD、CNY）', 'USAGE');
    pricing = { known: true, priceInput, priceOutput, currency };
  }
  const maxCost = parseNonNegative(args['max-cost'], '--max-cost') ?? null;
  return previewDefaults({
    url, model, limitField, maxRequests, maxInputBytes, maxOutputTokens, maxTotalTokens, timeoutMs, pricing, maxCost,
  });
}

export async function runAiCli(argv, deps = {}) {
  const env = deps.env || process.env;
  const io = deps.io || createTerminalIO();
  const collectedSecrets = deps.collectedSecrets || [];
  try {
    let args;
    try { args = parseArgs(argv, {
      value: ['annual-year', 'source', 'archive', 'output', 'conversation', 'from', 'to', 'domain', 'purpose', 'exclude',
        'base-url', 'model', 'limit-field', 'max-requests', 'max-input-bytes', 'max-output-tokens', 'max-total-tokens',
        'price-input', 'price-output', 'currency', 'max-cost', 'timeout-ms', 'resume'],
      boolean: ['list', 'preview', 'send', 'all'],
    }); } catch (e) {
      if (e instanceof CliError) throw new AiError(e.message, 'USAGE');
      throw e;
    }
    if (args.help) { io.write(HELP); return EXIT.OK; }
    const options = parseCliOptions(args);

    if (args.resume !== undefined) {
      if (!args.send) throw new AiError('--resume 必须与 --send 一起使用', 'USAGE');
      if (args.list || args.preview || args.output !== undefined) throw new AiError('--resume 不能与 --list / --preview / --output 同时使用', 'USAGE');
      return await runResumeMode({ stateDir: args.resume, args, options, io, env, deps, collectedSecrets });
    }
    if (!args.source || !args.archive) throw new AiError('缺少 --source <导出目录> 或 --archive <已校验档案目录>', 'USAGE');
    if (args.list) {
      if (args.send || args.preview || args.output !== undefined) throw new AiError('--list 不能与 --send / --preview / --output 同时使用', 'USAGE');
      return await runListMode({ source: args.source, archive: args.archive, args, io });
    }
    if (args.send) {
      if (args.preview) throw new AiError('--send 不能与 --preview 同时使用', 'USAGE');
      if (args.output === undefined) throw new AiError('--send 需要 --output <全新结果目录>', 'USAGE');
      if (args['base-url'] === undefined || args.model === undefined) throw new AiError('--send 需要 --base-url 与 --model', 'USAGE');
      return await runSendMode({ source: args.source, archive: args.archive, args, options, output: args.output, io, env, deps, collectedSecrets });
    }
    if (args.output !== undefined) throw new AiError('--output 只能与 --send 一起使用（预览不会写出结果目录）', 'USAGE');
    return await runPreviewMode({ source: args.source, archive: args.archive, args, options, io });
  } catch (e) {
    const message = e instanceof AiError ? e.message : (e && e.message ? e.message : String(e));
    io.writeErr('错误：' + redactSecrets(message, collectedSecrets) + '\n');
    return e instanceof AiError ? e.exitCode : 1;
  } finally {
    if (!deps.io && io.close) io.close();
  }
}

export { sanitizeForTerminal };
