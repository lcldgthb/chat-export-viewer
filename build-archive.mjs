#!/usr/bin/env node
// LocalChatArchive build entry point.
// Usage: node build-archive.mjs --source <导出目录> --output <全新输出目录> [--analysis] [--annual] [--timezone <IANA>]

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, CliError } from './src/args.mjs';
import { resolveDefaultTimezone, isValidTimezone } from './src/time.mjs';
import { loadExport } from './src/input.mjs';
import { resolveBuildPaths, createStaging, cleanupStaging, publishStaging, PathError } from './src/paths.mjs';
import { buildArchive } from './src/archive.mjs';
import { verifyArchive } from './src/verify.mjs';

const repoRoot = path.dirname(fileURLToPath(import.meta.url));

const HELP = `LocalChatArchive V3（离线阅读器、全量分析与年度报告）

用法：
  node build-archive.mjs --source <导出目录> --output <全新输出目录> [--analysis] [--annual] [--timezone <IANA 时区>]

必填：
  --source <dir>        已解压的导出目录（含 conversations.json 或 conversations-*.json / export_manifest.json）
  --output <dir>        输出目录，必须是尚不存在的新目录（不会覆盖、不会删除已有目录）

可选：
  --annual              附加全量分析和历年互动报告（离线、免 Key）
  --analysis            附加五项本地分析（离线规则，免 Key），在输出目录生成 insights/
  --timezone <tz>       IANA 时区名，例如 Asia/Shanghai、UTC；默认使用系统时区
  --help, -h            显示本帮助

说明：
  - 默认只还原聊天记录，不生成任何个人分析报告。
  - 不读取 API Key，不访问网络，不调用模型。
  - 生成结果会先在临时目录完成自检，通过后才发布到 --output。
`;

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2), { value: ['source', 'output', 'timezone'], boolean: ['analysis','annual'] });
  } catch (e) {
    if (e instanceof CliError) { console.error(`错误：${e.message}`); console.error('提示：运行 node build-archive.mjs --help 查看用法'); process.exitCode = 2; return; }
    throw e;
  }
  if (args.help) { console.log(HELP); return; }
  if (!args.source) throw new CliError('缺少 --source <导出目录>');
  if (!args.output) throw new CliError('缺少 --output <全新输出目录>');
  if (args.annual) args.analysis = true;
  let timezone = args.timezone;
  if (timezone === undefined) {
    timezone = resolveDefaultTimezone();
    if (!isValidTimezone(timezone)) timezone = 'UTC';
  } else if (!isValidTimezone(timezone)) {
    throw new CliError(`无效时区：${timezone}（请使用 IANA 时区名，例如 Asia/Shanghai 或 UTC）`);
  }

  const { source, output } = resolveBuildPaths(args.source, args.output);
  const loaded = loadExport(source);
  const staging = createStaging(output);
  try {
    const { stats, validation } = buildArchive({
      conversations: loaded.conversations,
      inputInfo: loaded.info,
      sourceDir: source,
      outputDir: staging,
      repoRoot,
      analysis: !!args.analysis, annual: !!args.annual,
      timezone,
    });
    const verification = verifyArchive({ source, output: staging, requireAnalysis: !!args.analysis, requireAnnual: !!args.annual });
    if (!verification.passed) {
      throw new Error('生成结果未通过发布前自检：\n - ' + verification.errors.slice(0, 10).join('\n - '));
    }
    publishStaging(staging, output);
    console.log(JSON.stringify({
      ok: true,
      output,
      mode: args.annual ? 'reader+insights+annual' : args.analysis ? 'reader+insights' : 'reader-only',
      timezone,
      conversations: stats.conversations,
      pages: stats.pages,
      mainMessages: stats.mainMessages,
      annual: args.annual ? 'annual/index.html' : undefined,
      insights: args.analysis ? 'insights/index.html' : null,
      warnings: {
        missingAttachments: validation.missingAttachments.length,
        missingSandboxLinks: validation.missingSandboxLinks.length,
        renderErrors: validation.renderErrors.length,
        truncatedBlocks: validation.truncatedBlocks.length,
      },
    }, null, 2));
  } catch (e) {
    cleanupStaging(staging);
    throw e;
  }
}

main().catch(e => {
  const msg = e instanceof CliError || e instanceof PathError ? e.message : (e && e.message ? e.message : String(e));
  console.error(`错误：${msg}`);
  process.exitCode = 1;
});
