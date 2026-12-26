#!/usr/bin/env node
// LocalChatArchive verification entry point. Read-only: never writes into the archive or source.
// Usage: node verify-archive.mjs --source <导出目录> --output <档案目录> [--require-analysis] [--require-annual]

import { parseArgs, CliError } from './src/args.mjs';
import { resolveExistingOutput, PathError } from './src/paths.mjs';
import { verifyArchive } from './src/verify.mjs';

const HELP = `LocalChatArchive V3 校验工具（只读，不修改档案或原始导出）

用法：
  node verify-archive.mjs --source <导出目录> --output <档案目录> [--require-analysis] [--require-annual]

必填：
  --source <dir>        与生成时相同的已解压导出目录
  --output <dir>        已生成的档案目录（build-archive.mjs 的输出）

可选：
  --require-annual      要求全量分析及年度报告存在，复算并比对所有年度文件
  --require-analysis    要求 insights/ 报告完整存在；仅还原的档案加此项会失败
  --help, -h            显示本帮助

校验内容：从源文件独立复算主线、消息数、附件、搜索索引、锚点；如存在 insights/，重新计算并逐字节比对
summary.json / report.md / index.html / daily.csv / labels.csv，核对每条证据引文与链接；检查离线资源与 CSP。
正文页由当前版本渲染器从原始导出只读重新生成并比对，仅忽略换行格式差异。请使用兼容的工具、依赖和模板。
`;

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2), { value: ['source', 'output'], boolean: ['require-analysis','require-annual'] });
  } catch (e) {
    if (e instanceof CliError) { console.error(`错误：${e.message}`); console.error('提示：运行 node verify-archive.mjs --help 查看用法'); process.exitCode = 2; return; }
    throw e;
  }
  if (args.help) { console.log(HELP); return; }
  if (!args.source) throw new CliError('缺少 --source <导出目录>');
  if (!args.output) throw new CliError('缺少 --output <档案目录>');
  const output = resolveExistingOutput(args.output);
  const result = verifyArchive({ source: args.source, output, requireAnalysis: !!args['require-analysis'], requireAnnual: !!args['require-annual'] });
  console.log(JSON.stringify({ ...result, output }, null, 2));
  process.exitCode = result.passed ? 0 : 1;
}

try {
  main();
} catch (e) {
  const msg = e instanceof CliError || e instanceof PathError ? e.message : (e && e.message ? e.message : String(e));
  console.error(`错误：${msg}`);
  process.exitCode = 1;
}
