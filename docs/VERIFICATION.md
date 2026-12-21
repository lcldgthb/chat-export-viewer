# 验证记录（V1.0.0，2026-12-21）

最新修复复验见 [独立验收修复记录](ACCEPTANCE-FIXES-2026-12-21.md)，新增 Node.js 24、49 项常规测试及 19 项独立验收。下方保留早期 Node.js 22 开发阶段的历史记录。

本文件只记录**实际执行过**的命令、退出状态和结果；未执行的项目单独列在“未测项”中，不标记为通过。

## 环境

| 项目 | 值 |
|---|---|
| 操作系统 | Windows 11（`Microsoft Windows [版本 10.0.26200.9711]`，`win32 x64`） |
| Node.js / npm | v22.23.4 / 10.9.9（开发机未安装 Node.js 24，未实测） |
| Git | 2.55.0.windows.3 |
| 浏览器 | Google Chrome 159.0.0.0（无头模式，`HeadlessChrome/159.0.0.0`），经 Playwright-core 1.66.1 驱动（Playwright 安装在仓库外的临时目录，不作为项目依赖提交） |
| Shell | Git Bash（POSIX sh）；`start-windows.cmd` 未在 `cmd.exe` 中双击实测 |
| 数据 | 仅 `examples/demo-export/` 虚构数据与测试内临时生成的虚构夹具；**没有读取任何真实导出、报告或私人聊天记录** |

## 命令与结果

| 命令 | 目录 | 退出码 | 结果 |
|---|---|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | 仓库根目录 | 0 | 安装 3 个依赖（acorn 8.19.2、highlight.js 11.13.0、marked 18.4.2），锁文件指向官方 registry |
| `npm test` | 仓库根目录（路径含中文字符） | 0 | **44 项测试全部通过**（`node --test test/*.test.mjs`）：交接验收 1、旧渲染/规则 14、变体 7、边界与篡改 5、阅读器安全 2、规则单测 6、启动器 2、演示 2、发布前审查回归 5 |
| `node build-archive.mjs --source ./examples/demo-export --output ./local-output/reader` | 仓库根目录 | 0 | 3 段对话 / 27 条主线消息；输出约 0.9 MB；无 `insights/`，`index.html` 无报告链接 |
| `node verify-archive.mjs --source ./examples/demo-export --output ./local-output/reader` | 仓库根目录 | 0 | `passed: true`，`errorCount: 0` |
| `node verify-archive.mjs --source ./examples/demo-export --output ./local-output/reader --require-analysis` | 仓库根目录 | 1 | 按预期失败：仅还原档案没有 `insights/` |
| `node build-archive.mjs --source ./examples/demo-export --output ./local-output/full --analysis --timezone Asia/Shanghai` | 仓库根目录 | 0 | 15 条独立用户发言，3 段对话，输出约 0.97 MB；`warnings`: 缺失附件 1、缺失 sandbox 链接 1、`renderErrors` 0、`truncatedBlocks` 0 |
| `node verify-archive.mjs --source ./examples/demo-export --output ./local-output/full --require-analysis` | 仓库根目录 | 0 | `passed: true`，`errorCount: 0`；报告文件与独立复算结果逐字节一致 |
| `npm run build:archive -- --source ./examples/demo-export --output ./local-output/npm-run` + `npm run verify:archive -- …` | 干净副本 | 0 / 0 | npm 脚本入口可用 |
| `node launcher.mjs`（管道输入：源目录、输出目录、空行） | 仓库根目录 / 干净副本 `start.sh` | 0 | 默认仅还原：生成 `index.html`，不生成 `insights/` |
| `node launcher.mjs`（第 3 问输入 `y`，先输入一个已存在目录） | 测试临时目录 | 0 | 已存在目录的哨兵文件保持不变；重新询问后生成 `insights/` |
| `LCA_PLAYWRIGHT=… node scripts/browser-check.mjs --reader ./local-output/reader --full ./local-output/full` | 仓库根目录与干净副本 | 0 | **38 项浏览器检查全部通过**；`networkRequests: []`、`consoleErrors: []`、`pageErrors: []` |
| `node scripts/check-release.mjs` | 仓库根目录 | 0 | `passed: true`；扫描已跟踪文件无密钥/私人标识/来源路径；无嵌套仓库；允许并报告正常远程（配置 `origin` 后仍通过，见回归测试），提交作者信息提示见“待用户决定” |
| `git archive HEAD \| tar -x -C <干净目录>` 后按 README 全流程执行 | 仓库外干净目录 | 0 | `npm ci` → `npm test`（39 通过）→ 两种方式构建与校验 → 浏览器检查全部通过，证明已跟踪文件自给自足 |

## 交接文档第 7 节验证矩阵对应情况

| 场景 | 覆盖方式 | 结果 |
|---|---|---|
| 单 JSON、清单两片、无清单两片、无附件映射 | `test/variants.test.mjs` 对比单文件与三种分片/无附件映射产物逐字节一致；`test/handoff.test.mjs` | 通过 |
| 清单漏文件、冲突会话、损坏 JSON | `test/edge.test.mjs`（缺失分片、路径穿越分片名、同 ID 异文、坏 JSON 不回显正文） | 通过 |
| 只有助手、空集合、图片消息、无效时间 | `test/edge.test.mjs`（含无有效日期时 `meanAll: null`、不出现 NaN/1970） | 通过 |
| 两条不同 ID 的“继续”、同 ID 共享节点、同 ID 异文、分支 | `test/handoff.test.mjs`、`test/edge.test.mjs` | 通过 |
| 跨时区、跨月年、夏令时 | `test/variants.test.mjs`（Asia/Shanghai vs UTC；America/New_York 2026-03-08 与 2026-11-01；2025-12-31→2026-11-01 共 306 天无重复/漏日） | 通过 |
| 换主题、只引用他人、代码块含“考我”、助手说“请验证” | `test/insights.test.mjs`、`test/handoff.test.mjs` | 通过 |
| 否定、正反请求并存、仅同段或同一天 | `test/insights.test.mjs`（`无需验证`、`只给结论不要解释原理`、同日两对话/同对话两日不算多日） | 通过 |
| C++ 花括号、LaTeX、SVG、表格、图片、同名附件、缺失附件 | `test/reader.test.mjs`（另含 HTML 主动附件不复制不链接、路径穿越 sandbox、XSS 转义） | 通过 |
| 搜索、分支定位、证据跳转、手机窄屏 | `scripts/browser-check.mjs`（真实 Chrome：搜索高亮、分支展开、证据链接锚点高亮、390×844 无横向溢出、代码块独立滚动） | 通过 |
| 输入路径含中文和空格、目录冲突、路径逃逸、不可信文本 | `test/handoff.test.mjs`、`test/edge.test.mjs`、`test/reader.test.mjs` | 通过 |
| 全新安装、断网打开首页和报告 | 干净副本 + `browser-check`（浏览器上下文 `offline: true`，断言无非 `file:` 请求、无控制台错误、无缺失本地资源） | 通过 |
| 不启用分析、分析失败、两次不同输入 | `test/handoff.test.mjs`、`test/variants.test.mjs`、`test/edge.test.mjs`（篡改 `summary.json`/`report.md`/页面后 verify 失败） | 通过 |
| 无模型配置或存在假密钥 | `test/handoff.test.mjs`（子进程仅保留非凭据环境变量）、`test/demo.test.mjs`（注入假 `OPENAI_API_KEY`/`LOCALCHAT_API_KEY`，输出不回显且正常成功） | 通过 |
| 未支持的 `--ai`、启动器直接回车 | `test/handoff.test.mjs`、`test/edge.test.mjs`、`test/launcher.test.mjs` | 通过 |

## 数据一致性与隐私检查

- `verify-archive.mjs` 从源 JSON 独立复算 `summary.json` 并逐字节比对 `insights/index.html`、`report.md`、`daily.csv`、`labels.csv`；演示产物校验 `passed: true`。
- 审查修复后已在本机含中文字符的仓库路径下重跑：`npm test` 44 项通过、仅还原与分析两种模式 `verify-archive.mjs` 均 `passed: true`、浏览器检查 38 项通过。
- 演示报告数值：独立用户发言 15；领域 `code 5 / math 5 / study 2 / writing 1 / life 1 / unknown 1`；目的 `explain 4 / debug 2 / practice 2 / verify 2 / make 1 / plan 2 / unknown 2`；窗口 2026-11-02~2026-11-14 共 13 天、活跃 10 天、最长连续活跃 5 天；`ask_principle`/`ask_check`/`compare_options` 满足多对话多日期，`ask_practice` 为 2 段对话但同一日期（不称多日），`request_review`/`attempt_feedback` 各 1 次。
- 截图仅来自虚构演示：`docs/screenshots/reader-desktop.png`（1440×900）、`insights-report.png`（1440×900）、`reader-mobile.png`（390×844）；PNG 块仅 `IHDR,IDAT,IEND`，无 `tEXt/zTXt/iTXt/eXIf/tIME` 元数据。
- 输出目录 `第三方许可.txt` 包含 6 段许可：Intelligent UI（MIT）、Marked（MIT）、Acorn（MIT）、highlight.js（BSD-3-Clause）、KaTeX（MIT）、KaTeX 字体（SIL OFL 1.1）。
- 原项目目录仅作为白名单源码只读来源：其父仓库仍为 `main @ d1572db`，该目录下 `git status` 无任何变更；没有在原目录安装、构建或运行任何脚本。

## 发布前审查修复复核（同日）

| 审查问题 | 修复 | 回归测试（`test/review-fixes.test.mjs`） |
|---|---|---|
| 配置 `origin` 后 CI 的 `check-release` 失败 | 远程改为允许并报告；保留密钥、私人标识、禁止路径与嵌套仓库检查；新增 `--root` 便于在临时仓库验证 | `check-release: allows origin remote (CI checkout) while still blocking secrets and private files`（有 `origin` 通过；跟踪密钥文件与强制跟踪的 `local-output/` 仍失败） |
| 用户正文中的 `[[TODO]]` 被误判为模板残留导致整批失败 | 校验器不再全局禁用 `[[...]]`；改为结构化检查标题、页头、payload JSON、正文模板与首页占位是否已替换 | `template placeholders: user text like [[TODO]] builds and verifies, real unreplaced shell fields still fail`（`[[TODO]]`/`[[TITLE]]`/`[[PAYLOAD]]`/`[[STATS]]` 正常构建校验；真实未替换的标题、payload、首页占位仍被拦截） |
| 缺少节点 ID 时映射键被用于跨会话去重/冲突判断 | 只有“非合成会话 ID + 显式 `node.id`”才视为可信全局 ID；备用键仅在各自会话内使用，并计入 `syntheticIds` | `missing node IDs: fallback mapping keys never merge or conflict across conversations`（同键 `n` 异文/同文、与显式 `n` 并存、合成会话均不合并、不误报冲突） |
| 观察引文可能取自引用区/代码块等被剔除文本 | `cleanUserText` 返回保留原文偏移的有效片段 `segments`；取证只在有效片段内匹配并保证引文逐字来自原文 | `evidence quotes come only from valid cleaned segments, never from quotes, code fences or transcripts`（含 CRLF、引用行、代码围栏、对话转录） |
| 校验器未逐消息核对正文，替换正文仍通过 | 校验器按源消息投影逐条核对可见正文：普通用户消息做精确内容字符比对，其余消息检查源内容字符按序完整出现；并检查标题/payload/模板占位 | `verify detects deleted, replaced or appended visible message bodies`（替换/删除用户正文、追加文字、替换/删除助手段落均失败；未篡改仍通过） |

另修复一个只在项目路径含中文时暴露的兼容问题：Windows + Node 22.23.4 下 `fs.cpSync` 复制 KaTeX 字体时会直接中止进程（退出码 3221226505）；已改为逐文件递归复制，并在含中文目录名的仓库路径下重新完成全部测试、两种模式构建校验与 38 项浏览器检查。

## 未测项（不标记为通过）

- Node.js 24（交接基线）与 Node.js 20：开发机只有 22.23.4；CI 矩阵已配置 20/22，但**尚未推送，未在 GitHub 上实际运行**。
- Linux / macOS 真机：`start.sh` 只在 Windows Git Bash 下用管道输入验证过；未在真实 Linux/macOS 桌面环境运行。
- Firefox、Safari、移动端真机浏览器：只测了桌面 Chrome 159 无头模式与 390×844 视口模拟。
- 真实个人导出包：按交接要求**没有读取或运行**，因此不宣称与任何特定真实导出版本“全部兼容”。
- `start-windows.cmd` 在 `cmd.exe` 中双击：未实际双击验证（脚本仅做 `where node` 检查后调用 `node launcher.mjs`）。
- GitHub Actions 在线执行、Release、Pages、远程推送：均未执行。
