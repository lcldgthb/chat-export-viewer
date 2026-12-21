# LocalChatArchive V2 验证记录

> **最新复验结论（V2_REVIEW_HANDOFF 修复）**　基线 `c8e7dd0` / 复验交接提交 `78484b6` 的独立检查为 17 项中 5 项通过、12 项失败；P0/P1 修复提交 `38b50b8` 后在干净副本复跑为 **17/17 通过**，`npm test` 78/78、`npm run test:acceptance` 19/19、`npm run test:ai` 16/16、V1/V2 浏览器 38/38 与 10/10 全部通过。详见文末“V2 独立复验修复（P0/P1）”。以下阶段 A–D 记录保留为历史结果。

本文件随阶段推进更新；只记录实际执行过的命令与结果，未联调项单列。所有测试数据均为 `examples/demo-export/` 虚构数据或测试内临时生成的虚构夹具；没有读取私人聊天、真实密钥或访问外部模型服务。

## 基线（开始 V2 前）

- 环境：Windows 11（10.0.26200）、Node.js 22.23.4、npm 10.9.9。
- HEAD：`9781f60`；工作区干净。
- `npm test`：49 项通过，0 失败。
- `npm run test:acceptance`：19 项通过，0 失败，退出码 0。

## 阶段 A：本地选区、脱敏与预览

- 新增：`analyze-ai.mjs`、`src/ai/errors.mjs`、`src/ai/url.mjs`、`src/ai/redact.mjs`、`src/ai/selection.mjs`、`src/ai/plan.mjs`、`src/ai/prompts.mjs`、`src/ai/terminal.mjs`、`src/ai/pipeline.mjs`、`src/ai/cli.mjs`；测试 `test/ai-selection.test.mjs`（覆盖交接第 6 节用例 1–3）。
- 实现：`--list`、`--preview`（默认）、筛选/排除、本地编号 `U01…`/会话代号 `C1…`、脱敏片段、批次与 token/费用估算、限额校验、交互式预览命令（`v`/`x`/`r`/`q`）；`--send`/`--resume` 此时仍为显式占位错误，没有任何真实发送入口。
- 测试：`node --test test/ai-selection.test.mjs` 4 项通过；`npm test` 53 项通过；预览/列表阶段用 Proxy 环境变量验证未读取 `LOCALCHAT_API_KEY`/`LOCALCHAT_KEY_FOR`，注入的假传输调用次数为 0。

（阶段 B、C、D 记录待后续追加。）

## 阶段 B：服务接入（适配器、密钥绑定、响应校验）

- 新增：`src/ai/adapter.mjs`（唯一网络模块：非流式 Chat Completions、HTTPS、`redirect:'error'`、超时、响应字节上限、拒绝截断/工具调用/拒答/无效结构、`usage` 解析）、`src/ai/validate.mjs`（批次与综合结果的字段白名单/枚举/引用覆盖/长度/禁用断言校验，只返回预定义原因码）。
- 测试：`test/ai-adapter.test.mjs` 6 项通过，覆盖交接用例 4、6 与用例 9 的响应校验部分：URL 规范化（端口/子路径/尾部斜杠/不自动补 `/v1`/拒绝完整接口路径/HTTP/用户信息/查询/片段/歧义路径/内嵌密钥）、`LOCALCHAT_KEY_FOR` 精确绑定与不回退其他密钥变量、两种限额字段只发一个、假传输捕获适配器构造的精确请求（URL、方法、头、体）、401/403/429/5xx/超时/网络错误/超大响应/截断/工具调用/拒答、假密钥不出现在错误与结果对象中。
- `npm test`：59 项通过（V1 49 + AI 10）。此时 `--send`/`--resume` 仍为占位错误；阶段 C 完成预算预扣、状态恢复与报告后开放发送入口。

## 阶段 C：预算、恢复、两轮分析、证据与离线报告

- 新增：`src/ai/paths.mjs`（输出与状态目录不重叠、符号链接拒绝）、`src/ai/state.mjs`（原子状态写入、单进程 lock、预扣/对账账本、状态结构校验）、`src/ai/evidence.mjs`（获批脱敏文本短引 ≤80 字、逐字回查、相对路径编码与档案锚点校验、多日断言约束）、`src/ai/report.mjs`（选区指标本地复算、覆盖率恒等式、规则与模型并排、离线 HTML/Markdown/JSON 报告、自检与原子发布）；`pipeline.mjs` 接入完整 `--send` 与 `--resume`；新增 `scripts/ai-e2e.mjs`（`npm run test:ai`）与 `scripts/browser-check-ai.mjs`（`npm run test:browser:ai`）。
- 测试：`test/ai-pipeline.test.mjs` 6 项通过，覆盖交接用例 5、7、8、9（流程/证据/注入部分）、10、12：端到端假传输两轮请求与回链、预算与请求/令牌上限、缺价/超金额、429 只重试一次且计入限额、401/403 立即停、超时待核对、恢复不重发已成功/待核对批次、额度延续、并发锁、状态篡改拒绝、取消综合轮生成局部报告、无效结果拒收、多日无据拒判、脚本/远程链接转义、假密钥回显清除、中文空格路径、已存在输出与发布竞争失败不留伪成功入口、真实 CLI 非交互零请求、`--ai` 仍被 V1 拒绝。
- 独立脚本：`npm run test:ai` 16 项检查通过（模拟传输，生成 `local-output/ai-e2e-*/`，报告带“模拟传输测试报告”标记）；真实 Chrome 159 无头离线浏览器检查 10 项通过（AI 报告 → 证据回链 → 原消息高亮，0 外部请求、0 控制台错误、0 页面异常）。
- `npm test`：65 项通过（V1 49 + AI 16）；`npm run test:acceptance`：19 项通过。

## 阶段 D：回归交付、文档、CI 与发布检查

- 更新：`README.md`、`README_EN.md`（三种使用方式、V2 最短操作、Key 配置、确认/取消/恢复、限额与费用、脱敏边界、兼容边界与已知限制）、`PRIVACY.md`、`SECURITY.md`、`CHANGELOG.md`（2.0.0）、`docs/RELEASE_CHECKLIST.md`、`.gitignore`（任意层级 `insights-ai/`、`.ai-state/`、`.*.ai-state/`）、`scripts/check-release.mjs`（禁止跟踪 AI 报告/状态目录，仍允许正常远程）、`.github/workflows/ci.yml`（增加 `npm run test:ai`）、`package.json`（`test:ai`、`test:browser:ai`）。
- 截图：未生成任何模拟展示图；README 暂不展示图片，等待维护者后续提供脱敏后的真实运行截图。V1 既有虚构回归资源保留。

## 本地复验结果（2026-12-21）

环境：Windows 11（10.0.26200）、Node.js 22.23.4、npm 10.9.9、Chrome 159.0.0.0 无头模式（Playwright-core 1.66.1 安装在仓库外临时目录，通过 `LCA_PLAYWRIGHT` 指定）；Git 2.55.0.windows.3。仅使用虚构演示数据、假密钥与注入式模拟传输；未读取私人聊天、真实 Key 或调用任何外部/付费接口。

| 命令（干净副本，提交 `828d654`） | 退出码 | 结果 |
|---|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | 0 | 安装 3 个锁定依赖 |
| `npm test` | 0 | **65 项全部通过**：V1 49 项（交接验收、变体、边界、渲染、规则、启动器、演示、正文一致性、审查回归）+ V2 16 项（选区 4、适配器与校验 6、流程/恢复/证据/报告 6） |
| `npm run test:acceptance` | 0 | **19 项全部通过** |
| `node scripts/ai-e2e.mjs`（`npm run test:ai`） | 0 | **16 项检查通过**；假传输两轮请求、预算/覆盖率/回链、模拟传输标记、无密钥泄漏、V1 档案未变 |
| `npm run test:browser -- --reader … --full …`（V1） | 0 | **38 项通过**；0 外部请求、0 控制台错误、0 页面异常 |
| `npm run test:browser:ai -- --report … --archive …`（V2） | 0 | **10 项通过**；AI 报告离线打开 → 点击证据回链 → 档案页原消息高亮；0 外部请求、0 控制台错误、0 页面异常 |
| `node build-archive.mjs … --output ./local-output/reader --timezone Asia/Shanghai` + `verify-archive.mjs` | 0 / 0 | V1 仅还原构建与校验 `passed: true` |
| `node build-archive.mjs … --output ./local-output/full --analysis --timezone Asia/Shanghai` + `verify-archive.mjs --require-analysis` | 0 / 0 | V1 本地分析构建与校验 `passed: true` |
| `node scripts/check-release.mjs`（仓库工作树，含用户已配置的 `origin`） | 0 | `passed: true`，0 错误；仅作者邮箱提醒；无 AI 报告/状态目录或密钥被跟踪 |
| `git diff --check` / `git diff --cached --check` | 0 | 无空白问题 |

## 阶段提交

| 阶段 | 提交 | 内容 |
|---|---|---|
| 基线 | `9781f60` | V2 开发前 V1 基线（49 常规 + 19 验收通过） |
| A | `f6abece` | 本地选区、脱敏、批次/预算估算、`--list`/`--preview`、`test/ai-selection.test.mjs`（用例 1–3） |
| B | `679c8c2` | 真实 HTTPS 适配器、URL/Key 绑定、响应校验、`test/ai-adapter.test.mjs`（用例 4、6 与响应校验） |
| C | `adca6d7` | 预算预扣/对账、私有状态与恢复、两轮分析、证据核验、离线报告与自检发布、`test/ai-pipeline.test.mjs`、`scripts/ai-e2e.mjs`、`scripts/browser-check-ai.mjs`（用例 5、7–10、12） |
| D | `828d654` | 中英文 README、隐私/安全/变更/发布清单、CI、忽略与发布检查规则（用例 11 文档与 CI 配置） |

## 交接第 6 节 12 组验收对照

| 编号 | 覆盖位置 | 结果 |
|---|---|---|
| 1 | `test/ai-selection.test.mjs` case 1：demo 全量 3 对话/15 独立用户/1 分支；`demo-algo` + `2026-11-02` 选中 2 条（m0、m2），排除一条余 1 条 | 通过 |
| 2 | `ai-selection.test.mjs` case 2（未知时间单列、共享节点去重、备用键不混淆、错配/篡改档案、空选、仅敏感内容、无效筛选拒绝）；预览/仅设 Key 用 Proxy 环境变量证明未读取 Key | 通过 |
| 3 | `ai-selection.test.mjs` case 3：排除会话、助手、分支、附件名、代码围栏、引用、附件、标题、消息 ID、会话 ID 等哨兵均不出现在请求体、交互查看与非交互预览；后续 e2e 真实发送请求体复核 | 通过 |
| 4 | `ai-adapter.test.mjs`：端口/子路径/尾部斜杠、两种限额字段唯一、错误 URL、重定向拒绝（默认传输与适配器错误分类）、换地址/换模型/绑定不匹配零请求 | 通过 |
| 5 | `ai-pipeline.test.mjs` case 12/5：修改文本（重新生成选区/计划）、选区排除、预算/模型/额度变化使确认短语改变，旧短语或非交互均零请求；取消综合轮无综合请求并生成局部报告 | 通过 |
| 6 | `ai-adapter.test.mjs` 与 `ai-pipeline.test.mjs` case 9：假密钥不出现在异常、适配器返回对象、stdout/stderr、预览、状态、HTML/Markdown/JSON；模型回显的密钥被替换为 `[已隐藏]` | 通过 |
| 7 | `ai-pipeline.test.mjs` case 7：两次批次限额/综合轮第三次不发出、超请求/超 tokens 前置拒绝、缺价与超金额、429 一次重试计入限额、二次 429 失败、401/403 立即停不重试且释放预扣 | 通过 |
| 8 | `ai-pipeline.test.mjs` case 8：批 1 完成批 2 超时待核对；恢复仅发综合轮，批 1/批 2 均不重发；预扣额度延续；并发 lock、篡改状态/结果/账本/计划哈希、已发布状态拒绝；中断只发批 1，恢复只发剩余批次与综合轮；局部报告标出失败/待核对 | 通过 |
| 9 | `ai-adapter.test.mjs` 校验用例 + `ai-pipeline.test.mjs` case 9：未授权编号、重复/漏项、空支持、支持与反例重叠、越界枚举、超长、人格/抑郁断言、截断响应、超大响应均拒收；无 tools/response_format 字段；短引逐字回查；多日无据拒判；脚本/远程链接/图片全部转义；假密钥回显清除 | 通过 |
| 10 | `ai-pipeline.test.mjs` case 10：V1 仅还原与 `--analysis` 两种档案、中文/空格目录与编码回链、已存在输出保留哨兵、重叠路径拒绝、发布竞争失败不留伪成功入口并清理 staging；`scripts/browser-check-ai.mjs` 真实浏览器离线打开报告并点击回链高亮（10 项） | 通过 |
| 11 | 干净副本从 `git archive HEAD` 安装并重跑 V1/V2/浏览器/发布检查（上表）；`build-archive.mjs --ai` 仍拒绝，无 Key 仍可离线使用；CI 配置只使用虚构数据与只读权限 | 通过（CI 在线未触发） |
| 12 | `scripts/ai-e2e.mjs`（16 项）+ `ai-pipeline.test.mjs` case 12：假传输端到端选区→确认→两轮→报告，探测请求顺序/上限/覆盖率/全部证据链接；报告标注“模拟传输测试报告”，未当作真实模型效果 | 通过 |

## 未验证 / 跳过项

- **真实 OpenAI 兼容服务在线联调**：未配置真实 Key、未访问任何真实接口，未验证具体服务商的参数支持（`max_completion_tokens`/`max_tokens`、`usage` 返回）、价格、留存政策、限流行为与真实输出质量；需用户另行确定服务、模型、材料与额度并授权后实测。
- **人工真实 TTY 交互**：交互预览/确认/恢复通过注入式终端对象与真实进程非交互路径验证；未由人工在真实桌面终端逐字输入验收（确认逻辑与显示内容已由测试覆盖）。
- **Node.js 20 / 24 真机、Linux / macOS 真机、Firefox / Safari / 移动端真机**：本轮只在 Windows 11 + Node.js 22.23.4 + Chrome 159 无头模式实测；V1 历史 Node 24 记录见 `ACCEPTANCE-FIXES-2026-12-21.md`。CI 未在线触发。
- **真实个人导出**：按授权要求未读取、未运行。
- **真实截图展示**：未生成模拟展示图片；等待维护者提供脱敏真实截图后再更新 README。

## 仍存在的限制与后续

- V2 只支持非流式 Chat Completions 与固定 JSON 结果结构；不支持流式输出、工具调用、服务端文件/浏览或助手摘要上下文。
- token 与费用均为本地估算，不是账单上限；实际计费以服务商为准。
- 脱敏为规则/正则实现，无法保证匿名；人格/诊断断言、无据多日断言会被拒收，但模型仍可能输出其他错误判断，报告已标注为 AI 解读并保留局限与反例范围。
- 失败或待核对的批次不会自动重试；需使用新输出目录重新发起或由用户核对账单后手动处理。
- 后续需补充：真实服务联调记录、维护者脱敏截图、CI 在线结果（Node 20/22/24）。

---

## V2 独立复验修复（P0/P1，2026-12-21）

### 基线与复现

- 复验基线：`c8e7dd0`（复验交接文档提交 `78484b6`，其中包含 `docs/V2_REVIEW_HANDOFF.md` 与文末独立检查脚本）。
- 复现环境：Windows 11（10.0.26200）、Node.js 22.23.4、npm 10.9.9；仅使用虚构数据、假密钥与内存传输，未访问任何外部或付费接口。
- 复现命令：按 `docs/V2_REVIEW_HANDOFF.md` 文末说明提取最后一段 JavaScript，经 `node --input-type=module -` 运行（脚本在 `local-output/review-*` 新建独立虚构样本）。
- 修复前实际输出：**17 项中 5 项通过、12 项失败**，退出码 1。失败项：`alias`、`redaction`、`timeout`、`metrics`、`evidence before synthesis`、`policy in preview`、`resume scope`、`resume cost`、`per-batch quote`、`ledger`、`stop after 429`、`refusal null`。
- 修复后同一脚本：**17 项全部通过**，退出码 0（仓库工作树与干净副本各运行一次，结果一致）。

### P0 修复与回归测试

| 问题 | 修复内容 | 回归测试（`test/ai-review-fixes.test.mjs`） |
|---|---|---|
| P0-1 会话编号歧义（`alias`） | `resolveConversationToken` 支持显式 `code:C1` 与 `id:<ID>`；本地编号与真实 ID 重名或大小写冲突时裸写拒绝并提示显式写法；`--conversation` 与 `--exclude` 共用同一解析；`--list` 输出可复制的 `--conversation code:C1` / `id:<ID>`；预览/发送/恢复确认摘要只显示本地编号与日期范围，不显示真实 ID；冲突在读取 Key 前停止（零请求） | `P0-1 alias: ...`：`C1`/`c1` 裸写拒绝、`code:`/`id:`、多会话并集、锚点排除 `code:C1#m0`/`id:C1#m0`、列表复制写法、确认摘要、歧义发送在 Proxy 环境下零 Key 读取零请求 |
| P0-2 脱敏残留（`redaction`） | 先整体移除 Markdown 图片/链接（嵌套括号、引用式链接与定义行、HTML 资源标签）；本地附件链接与附件名替换为占位；带引号/空格/中文的 Windows/UNC/POSIX 路径、短文件名、跨行凭据（关键字行与下一行值）被移除或整段排除并计数；只有敏感内容的消息完全排除、零发送 | `P0-2 redaction: ...`（图片说明、嵌套括号、引用式链接、带引号/空格/中文路径、短文件名、跨行凭据、仅敏感消息）与 `P0-2 end-to-end: ...`（预览/交互查看/两轮请求/报告均无哨兵；仅敏感消息零请求） |
| P0-3 恢复范围/费用（`resume scope`、`resume cost`）与展示（`policy in preview`） | `--resume` 明确白名单：拒绝任何范围、排除、预算、单价/币种/金额上限、超时、模型或服务地址变更（零请求、不读 Key、不改旧状态/账本）；校验状态目录与记录输出目录对应、输出与源/档案/状态目录互不重叠、旧版本状态拒绝；恢复确认显示规范化完整 URL、模型、选区本地编号与日期范围、待发批次与 `v B01`/`v U01` 查看方式、已用/剩余请求与 tokens、费用或“费用未知”、数据政策“政策未核实”，支持查看与取消；预览、发送与综合轮预览同样显示政策提示 | `P0-3 resume: ...`：12 种变更参数全部非零退出且零请求/状态不变/无锁残留；非交互与取消零请求；外部进程 lock 被拒绝且不被删除；合法恢复显示 URL/模型/选区/待发批次/查看/预算/政策并成功完成；状态目录移动、输出目录错位/重叠、旧 schema 版本拒绝 |
| P0-4 账本一致性（`ledger`） | 状态格式升级为 `schemaVersion: 2`，为每次尝试记录预扣 token、实际 token、估算金额（6 位小数）与结果；恢复前按逐次记录复核请求数、实际/预扣 token、估算金额、重试计数与状态转换；计费未知的预扣保留；任何自相矛盾状态在确认前拒绝 | `P0-4 ledger: ...`：篡改 tokensActual/tokensOutstanding/requestsUsed/costReserved/单次 actual/outcome/retryUsed/status/schemaVersion 共 9 类均退出码 3 且零请求；合法恢复不重发已成功批次并完成剩余批次与综合轮 |

### P1 修复与回归测试

| 问题 | 修复内容 | 回归测试 |
|---|---|---|
| `refusal null` | 适配器兼容 `refusal: undefined/null/空串` 与 `tool_calls: null/[]`、`function_call: null`；继续拒绝真实拒答、截断与实际工具调用 | `P1 refusal: ...`（适配器单测 + 两轮完整流程携带 `refusal:null` 成功） |
| `timeout` | `--timeout-ms` 进入计划对象与计划哈希/确认绑定；初发、429 重试、综合轮与恢复统一使用同一已确认值；恢复时不可修改 | `P1 timeout: ...`（3 次调用含重试与综合均为 1234；恢复保持 1234；修改超时改变确认短语；P0-3 中 `--timeout-ms` 变更被拒绝） |
| `metrics` | 新增 `buildSynthesisMetrics`：只发送经预览的最少选区统计（纳入条数、会话数、相对时期 D1… 与稀疏规则计数；不含绝对日期、真实 ID、标题或逐日补零日历）；综合轮预览与初始预览显示该统计；无法生成综合请求时明确输出原因并生成局部报告 | `P1 metrics: ...`（单条选区统计与本机复算一致、无绝对日期/真实 ID；跨 2020–2026 的稀疏长选区仅 2 个相对时期、综合轮正常完成） |
| `evidence before synthesis` | 综合轮候选先按批次可见文本与本地证据/多日门槛过滤，只把核验通过的观察发送给综合轮；报告仍记录被拒收原因 | `P1 evidence before synthesis: ...`（无据多日观察不在第二轮请求体，报告中 `multi_day_unsupported=1`） |
| `per-batch quote` | `pickQuote`/`buildEvidence`/`verifyObservations` 支持逐批可见文本：批次观察的支持与反例只能引用该批次实际发送的片段（逐字回查原文）；无法定位弃判；跨批标签冲突记 `pending split_conflict`，任一分片失败记 `failed`，不伪装完整分类 | `P1 per-batch quote: ...`（拆批观察引文均在各自批次 item 文本内；冲突标签 pending；分片失败后恢复为 failed） |
| `stop after 429` / 中断 | 每次重试、退避等待、综合轮确认与发送前均检查中断；`shouldStop` 后不再派发；CLI 入口 `analyze-ai.mjs` 安装 SIGINT 处理（`src/ai/signals.mjs`），首次中断优雅停止、保存可恢复状态、仅释放本进程持有的锁 | `P1 stop after 429: ...`（429 后中断：1 次调用、退出码 5、预扣保留）；两个子进程测试：调度中 SIGINT 优雅停止/释放锁/恢复成功；确认提示处 SIGINT 取消、零请求、无状态/输出/锁残留 |

### 文档、版本与兼容性

- `package.json`、`package-lock.json` 根版本统一为 `2.0.0`；`CHANGELOG.md` 将 2.0.0 标为“未发布（2026-12-21）”，合并原“未发布”条目并新增 P0/P1 修复列表。
- 同步更新 `README.md`、`README_EN.md`、`PRIVACY.md`、`SECURITY.md`、`docs/RELEASE_CHECKLIST.md` 与 `analyze-ai.mjs --help`：显式 `code:`/`id:` 写法与歧义拒绝、脱敏边界、恢复白名单与展示、状态 schema v2 与账本复核、超时、政策提示、最小相对时期统计、逐批证据与中断行为。提示词版本由 `lc-ai-1.0` 更新为 `lc-ai-1.1`。
- V1 默认还原与 `--analysis` 行为、输出与 `schemaVersion: 1` 报告格式保持不变；`build-archive.mjs --ai` 继续拒绝；V1 全部回归（含 49 项常规与 19 项独立验收）通过。

### 全量复验（干净副本，提交 `38b50b8`）

从 `git archive 38b50b8` 导出干净副本到新目录，环境同上（Windows 11、Node 22.23.4、npm 10.9.9、Chrome 159 无头）：

| 命令 | 退出码 | 实际结果 |
|---|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | 0 | 安装 3 个锁定依赖 |
| `npm test` | 0 | **78/78 通过**（V1 49 项 + 原 V2 16 项 + 新增 `test/ai-review-fixes.test.mjs` 13 项） |
| `npm run test:acceptance` | 0 | **19/19 通过** |
| `node scripts/ai-e2e.mjs`（`npm run test:ai`） | 0 | **16/16 项检查通过**（模拟传输，报告标注“模拟传输测试报告”） |
| `docs/V2_REVIEW_HANDOFF.md` 文末独立检查 | 0 | **17/17 通过**（修复前同脚本 5/17、退出码 1） |
| `node build-archive.mjs … reader` + `verify-archive.mjs` | 0 / 0 | V1 仅还原构建与校验 `passed: true` |
| `node build-archive.mjs … full --analysis --timezone Asia/Shanghai` + `verify-archive.mjs --require-analysis` | 0 / 0 | V1 本地分析构建与校验 `passed: true` |
| `node scripts/browser-check.mjs …`（V1） | 0 | **38/38 通过**；0 外部请求、0 控制台错误、0 页面异常 |
| `node scripts/browser-check-ai.mjs …`（V2 报告回链） | 0 | **10/10 通过**；0 外部请求、0 控制台错误、0 页面异常 |
| `node scripts/check-release.mjs`（修复提交暂存后） | 0 | `passed: true`，0 错误（130 个已跟踪文件；无密钥/私人路径/AI 产物） |
| `git diff --check` / `git diff --cached --check` | 0 | 无空白问题 |

### 本地提交

| 提交 | 内容 |
|---|---|
| `78484b6` | 复验交接文档与独立检查脚本（本次修复基线） |
| `38b50b8` | P0/P1 修复、`test/ai-review-fixes.test.mjs`、帮助/文档/版本统一（2.0.0 未发布） |
| 本次验证记录更新 | 见 `git log -1 -- docs/V2_VERIFICATION.md`（仅文档） |

### 未验证 / 限制（不标记为通过）

- **真实服务联调**：未访问真实或付费接口，兼容性、价格、留存政策与输出质量仍待授权后实测。
- **真实终端 Ctrl+C 人工操作**：本机 Windows 无法通过 `child.kill('SIGINT')` 向子进程投递 POSIX 信号；已用独立子进程通过安装的 SIGINT 处理（`process.emit('SIGINT')`）验证调度中断、锁释放、恢复与确认取消，并用真实非交互 CLI 验证零请求路径；未做人工在真实终端中按 Ctrl+C 的验收，也未在 POSIX 真机重测信号投递。
- **Node 20/24 与 Linux/macOS 真机、Firefox/Safari/移动真机、GitHub Actions 在线执行**：本轮仅在 Windows 11 + Node 22.23.4 + Chrome 159 无头实测；CI 未在线触发。
- **真实个人导出与真实截图**：未读取私人聊天记录；未生成模拟展示图，README 仍等待维护者提供脱敏真实截图。
