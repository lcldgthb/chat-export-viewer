# V2 阶段 A 记录：本地选区、脱敏与预览

本文整理 LocalChatArchive 第二版（V2）阶段 A 的提交信息、交付内容与测试结果，便于阶段验收和后续追溯。完整的 V2 验证记录见 [V2_VERIFICATION.md](V2_VERIFICATION.md)。

## 提交信息

| 项目 | 内容 |
|---|---|
| 阶段 | A（本地选区、脱敏与预览） |
| 分支 | `main` |
| 提交哈希（完整） | `f6abece77b6717e0b432ef909dfce62e5d45d518` |
| 提交哈希（短） | `f6abece` |
| 提交标题 | `feat(ai): phase A local selection, redaction and preview CLI` |
| 提交时间 | 2026-12-21 14:45:35 +0800 |
| 前一基线 | `9781f60`（V1 最终基线：49 项常规测试 + 19 项独立验收通过） |
| 提交范围 | 12 个文件，新增 1506 行（仅本地提交，未推送远程） |

## 交付内容

### 新增文件

| 文件 | 作用 |
|---|---|
| `analyze-ai.mjs` | V2 AI 分析命令行入口（阶段 A 仅开放 `--list` / `--preview`；`--send` / `--resume` 为显式占位错误，无任何真实发送入口） |
| `src/ai/errors.mjs` | 退出码常量（0 成功、2 参数/配置、3 校验失败、4 取消/零请求、5 部分完成）与错误类、已知密钥遮盖 |
| `src/ai/url.mjs` | HTTPS 服务根地址规范化（保留端口/子路径、只追加一次 `/chat/completions`、不自动补 `/v1`、拒绝完整接口路径/用户信息/查询/片段/歧义路径/内嵌密钥）、限额字段校验、`LOCALCHAT_API_KEY` 与 `LOCALCHAT_KEY_FOR` 精确绑定读取 |
| `src/ai/redact.mjs` | 从 V1 清洗后的有效原文区间生成脱敏片段；剔除图片/链接/内联代码/URL/凭据/邮箱/电话/编号/路径；占位符与敏感片段检测；模型文本密钥清洗 |
| `src/ai/selection.mjs` | 校验档案、加载导出源、复用 V1 `normalize` 去重与页名/锚点；分配本地编号 `U01…` 与会话代号 `C1…`；筛选/排除解析与严格校验；`--list` 安全摘要输出 |
| `src/ai/plan.mjs` | 确定性批次计划：超长片段按边界切分不静默截断、每批完整请求体字节上限、token 本地估算（含系统提示与包装开销）、可选单价费用估算、请求/tokens/金额限额校验、综合轮预留、计划哈希与当次确认短语 |
| `src/ai/prompts.mjs` | 版本化提示词（`lc-ai-1.0`）：系统指令与用户数据分离，数据标记为不可信 JSON，禁止工具/文件/浏览，严格 JSON 输出约定 |
| `src/ai/terminal.mjs` | 终端 I/O：打印前清理控制字符与转义序列，非交互不读取输入，不处理 Key |
| `src/ai/pipeline.mjs` | 预览摘要与交互预览（`v`/`x`/`r`/`q`）、`--list`/`--preview` 流程；阶段 A 的 `--send`/`--resume` 占位 |
| `src/ai/cli.mjs` | 严格参数解析、模式分派、帮助文本（Bash/PowerShell 无密钥预览、Key 环境变量名、发送/取消/恢复用法，不含真实密钥）、退出码映射 |
| `test/ai-selection.test.mjs` | 阶段 A 回归测试（交接用例 1–3 与脱敏辅助函数） |
| `docs/V2_VERIFICATION.md` | V2 验证记录（阶段 A 章节首次写入） |

### 阶段 A 实现的能力

- `--list`：只在本机列出会话本地编号、真实 ID、日期范围、消息条数、本地编号范围与筛选匹配结果，不打印正文或标题。
- `--preview`（默认模式）：本地选区、脱敏、批次与预算估算；不读 Key、不联网、不写出含正文的请求文件。
- 筛选：`--conversation`、`--from`、`--to`、`--domain`、`--purpose`、`--exclude`（消息/片段/会话锚点）、`--all`；不同条件取交集，同维度逗号列表取并集；默认空选，只有显式 `--all` 才选择全量；未知或无效条件报错退出，不自动放宽。
- 脱敏：以 V1 有效片段为起点，剔除代码围栏、引用行、转录、长粘贴、附件/图片信息、URL、凭据、邮箱、电话、编号与路径；完全排除与片段排除计数；`--exclude` 支持 `U01`、`U01.2`、`C1#m0` 等。
- 预览：非交互终端只显示安全摘要；交互式终端支持 `v U01` / `v B01` 查看最终待发脱敏文本或完整请求体、`x U01` 排除并重算、`r` 重算、`q` 结束。
- 预算与费用：`--max-requests`、`--max-input-bytes`、`--max-output-tokens`、`--max-total-tokens`；`--price-input` / `--price-output` / `--currency` 齐全时给出费用估算上限（公式公开、非账单上限），否则显示“费用未知”（不当作 0）；`--max-cost` 缺单价时禁止发送。

### 阶段边界（当时有意保留）

- 阶段 A 结束时 `--send` 与 `--resume` 只返回明确的占位错误，**不存在真实发送入口**；真实适配器、Key 读取后的确认发送、预算预扣、恢复与报告分别在阶段 B（`679c8c2`）与阶段 C（`adca6d7`）完成。
- `build-archive.mjs --ai` 继续被拒绝；V1 入口不加载联网模块。

## 测试结果

### 环境

- 操作系统：Windows 11（10.0.26200，`win32 x64`）
- Node.js：v22.23.4；npm 10.9.9
- 数据：仅 `examples/demo-export/` 虚构演示数据与测试内临时生成的虚构夹具；未读取真实聊天记录、真实 Key 或调用外部接口。

### 阶段 A 提交时实际执行

| 命令 | 退出码 | 结果 |
|---|---|---|
| `node --test test/ai-selection.test.mjs` | 0 | 4 项通过，0 失败 |
| `npm test`（全量） | 0 | **53 项通过**（V1 原有 49 项 + 阶段 A 新增 4 项），0 失败 |
| 预览/列表 Key 隔离检查 | — | 测试用 `Proxy` 环境变量拦截 `LOCALCHAT_API_KEY` / `LOCALCHAT_KEY_FOR` 读取，`--list` 与 `--preview` 全程未触发读取 |
| 假传输调用计数 | — | 注入的假传输在列表/预览测试中调用次数为 0 |
| `node scripts/check-release.mjs`（提交前，已暂存文件） | 0 | `passed: true`，0 错误 |

### 阶段 A 4 项测试明细

| 测试 | 覆盖要点 | 结果 |
|---|---|---|
| `case 1: list and preview select 2 messages (demo-algo m0, m2) without key or network` | 全量 3 段对话 / 15 条独立主线用户消息；`--conversation demo-algo --from 2026-11-02 --to 2026-11-02` 选中 2 条，对应 V1 的 `demo-algo` `m0`、`m2`（本地编号 `U01`、`U02`）；排除 `U01` 余 1 条；排除 `U01,U02.1` 后无任何可发送文本；默认空选、`--all` 选中 15 条；`--list` 与非交互预览均不包含正文；预览目标 URL 为 `https://gateway.example/v1/chat/completions`，显示“费用未知” | 通过 |
| `case 2: unknown time, dedupe, fallback keys, mismatched/tampered archive and empty/sensitive selections stay local` | 共享节点去重与 V1 一致（4 条独立用户、1 条无有效时间且单列、计划中 `period: "unknown"`）；日期筛选排除无有效时间消息；无显式节点 ID 的同名备用键不跨会话合并；仅含敏感令牌的消息完全排除并计入 `sensitive_only`；跨源错配档案、页面被篡改档案均返回退出码 3 且零请求；仅设置其他环境变量 Key 时预览仍成功且不读取 Key 变量；无效会话/日期/领域/排除编号等被拒绝 | 通过 |
| `case 3: sentinels in excluded content, code, quotes, attachments and metadata never reach preview or request bodies` | 在排除会话、助手回答、分支消息、附件名、代码围栏、引用行、内联代码、URL、邮箱、令牌、路径、标题、消息 ID、会话 ID 中加入不同哨兵；逐字段检查计划请求体、条目文本、非交互预览输出、交互查看输出均无哨兵；脱敏文本含占位符且保留用户原问题；发送条目只含 `U01`、`C1`、`D1`，不含绝对日期 | 通过 |
| `redaction helpers: URLs, credentials, contacts, IDs, paths and inline code are removed` | 邮箱、手机号、URL、令牌、路径、UUID、内联代码被移除并产生占位符；仅占位符文本视为无有效内容 | 通过 |

### 当前 HEAD 复跑（仅阶段 A 测试文件）

在后续阶段（B/C/D）完成后的当前仓库上重新运行 `node --test test/ai-selection.test.mjs`：

- 退出码 0；**4 项通过，0 失败**（确认阶段 A 的选区、脱敏与预览行为未被后续阶段改动破坏）。

### 未验证 / 阶段 A 不适用项

- 阶段 A 不含真实发送，因此没有真实服务联调、费用账单、恢复流程或报告生成结果；这些在阶段 B/C 及 [V2_VERIFICATION.md](V2_VERIFICATION.md) 中记录。
- 真实 TTY 人工逐字输入未做人工操作验收；阶段 A 的交互预览由测试注入脚本化终端对象验证。
- Linux/macOS 真机、Node 20/24 本轮未实测（当时环境为 Windows 11 + Node 22.23.4）。

## 相关提交

| 阶段 | 提交 |
|---|---|
| 基线（V1） | `9781f60` |
| **A 本地选区/脱敏/预览** | **`f6abece`** |
| B 适配器/Key 绑定/响应校验 | `679c8c2` |
| C 预算/恢复/两轮/证据/报告 | `adca6d7` |
| D 文档/CI/发布清单 | `828d654` |
| V2 验证记录定稿 | `608e191` |
