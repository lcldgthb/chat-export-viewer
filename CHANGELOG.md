# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 风格；版本号使用语义化版本。

## 未发布

- 新增 [V2 开发说明](docs/V2_HANDOFF.md)，列出自定义 OpenAI 兼容服务的接入范围和验收要求（V2 实现见下方 2.0.0）。
- 中英文 README 暂时撤下虚构数据截图。后续仅展示经确认可公开的脱敏真实截图，测试数据与历史验证记录保留。

## 2.0.0 - 2026-12-21

第二版（V2）：完整保留 V1 两条离线路径（默认阅读器、`--analysis` 五项本地分析），新增独立的、需要用户自备 API Key 的 AI 深度分析（`analyze-ai.mjs`）。未发布到远程仓库。

### 新增

- 独立 CLI `analyze-ai.mjs`：`--list`、`--preview`（默认）、`--send`、`--resume <状态目录> --send`、`--help`；严格参数校验，未知选项、拼错、空值、冲突或无效范围拒绝，不自动放宽。
- 本地选区：`--conversation` / `--from` / `--to` / `--domain` / `--purpose` / `--exclude`（消息或片段）/ `--all`；复用 V1 校验档案、归一化去重、页名与锚点；本地编号 `U01…`、会话代号 `C1…`、相对时期 `D1…`。
- 数据最小化与脱敏：从 V1 清洗后的有效原文区间出发，剔除引用/代码/转录/长粘贴/附件/图片/URL/凭据/邮箱/电话/编号/路径；完全排除项与片段排除计数；非交互预览仅安全摘要，交互预览可查看最终待发文本、排除并重算。
- 自定义 OpenAI 兼容服务适配器：非流式 Chat Completions、HTTPS-only、严格 URL 规范化（保留端口/子路径，只追加一次 `/chat/completions`，不自动补 `/v1`，拒绝完整接口路径/用户信息/查询/片段/歧义路径/内嵌密钥）、`redirect:'error'`、超时与响应字节上限、拒绝截断/工具调用/拒答/无效结构、`usage` 解析、两种限额字段（`max_completion_tokens` 默认，`--limit-field max_tokens`）。
- Key 安全：确认发送后才读取 `LOCALCHAT_API_KEY`，要求 `LOCALCHAT_KEY_FOR` 精确匹配规范化服务根地址；不回退其他密钥变量、不读 `.env`、不接受命令行 Key；模型回显的密钥在状态与报告前清除。
- 冻结请求与两次确认：确认短语绑定完整地址、模型、限额、指纹、脱敏字节、提示词版本、上下文、批次与预算；任何变化需重新预览确认；综合轮内容生成后单独预览确认，取消则生成标明范围的局部报告；非交互/回车/其他输入/缺 Key/绑定不符/空选/校验失败均零请求。
- 批次、预算与费用：`--max-requests`、`--max-input-bytes`、`--max-output-tokens`、`--max-total-tokens` 正整数限额；超长消息按片段边界切分不静默截断；token 本地估算方法与误差说明；可选每百万输入/输出单价与币种估算费用，未提供时显示“费用未知”而非 0；`--max-cost` 缺单价禁止发送；每次请求前预扣、按可信用量对账、无用量保留预扣。
- 失败与恢复：401/403 立即停；429 有限退避最多重试一次且计入限额；超时/断线/5xx/中断标记待核对不静默重发；同级私有状态目录（原子写入、单进程 lock、无密钥/请求/原始响应）支持 `--resume` 重新校验与确认；已成功批次不重发、待核对批次不静默重发、额度不重置；拒绝并发、篡改、源/档案变化与已发布状态。
- 两轮分析与报告：第一轮分批分类与提取观察，第二轮仅用已核验候选与本地指标综合；严格校验 JSON 字段白名单、类型、枚举、长度、数量、编号覆盖、支持/反例不重叠；拒绝人格/心理诊断类断言与无据多日重复断言；短引 ≤80 字、逐字回查原消息与档案锚点；本地复算选区频率、规则与模型分类并排展示不一致、待定、失败与未处理；覆盖恒等式；无脚本、无远程资源、严格 CSP 的离线 HTML + Markdown + summary.json + coverage.json；按最终输出目录计算相对回链并逐段编码；临时目录自检后原子发布。
- 测试与工具：`test/ai-selection.test.mjs`、`test/ai-adapter.test.mjs`、`test/ai-pipeline.test.mjs`（覆盖交接 12 组验收）；`npm run test:ai` 独立端到端模拟脚本（假传输、假密钥、固定时钟，报告注明测试替身）；`npm run test:browser:ai` 离线真实浏览器回链检查；CI 增加 `test:ai` 步骤；`.gitignore` 与 `check-release` 覆盖任意层级 AI 报告与状态目录。
- 文档：中英文 README、PRIVACY、SECURITY、CHANGELOG、发布清单与 `docs/V2_VERIFICATION.md` 同步更新；真实运行截图等待维护者提供并脱敏后再展示。

### 说明

- V1 默认还原与 `--analysis` 行为、输出与 `schemaVersion: 1` 不变；`build-archive.mjs --ai` 继续拒绝；V1 入口不加载联网模块。
- 自动化测试只使用虚构数据、假密钥与模拟传输；真实 HTTPS 服务的兼容性、价格、留存政策与输出质量未联调。

## 1.0.0 - 2026-12-21

第一版（V1）：默认离线还原聊天记录，可选五项免 Key 本地分析。**不包含任何 AI 分析功能**（第二版仅规划，未实施）。

### 新增

- 通用导出加载器：支持 `export_manifest.json`（`logical_files["conversations.json"].files` / `export_files[].path`）、无清单 `conversations-*.json` 分片、单文件 `conversations.json`；兼容 UTF-8 BOM、`id` 与 `conversation_id`；完全相同重复会话去重，冲突与损坏明确报错。
- 安全输出流程：拒绝覆盖已有目录、拒绝输入输出重叠与符号链接；同级独占临时目录生成 + 发布前自检 + 原子重命名；失败清理临时目录。
- 附件存储重写：元数据文件可选；只读目录顶层普通 `.dat`；独立复制 + SHA-256 校验；安全别名文件名；`sandbox:` 唯一匹配才解析；HTML/SVG 等主动内容不复制、不链接、不打开。
- 离线阅读器：对话列表、全文搜索与高亮、章节导航、主线与折叠分支、Markdown、代码高亮、KaTeX 公式与本地字体、表格、图片、附件、引用标记、SVG 放大、受支持的本地交互组件；缺失资源原位占位；严格 CSP。
- 五项本地分析（`--analysis`，离线规则，免 Key）：
  - 主线用户发言频率：每日补零、每周、每月、小时、星期、活跃日、最长连续活跃、两种均值、参与对话数、新建会话；
  - 每条独立用户消息的领域 / 目的两轴规则初分（规则版本 `lc-rules-1.0`），含未确定原因与规则 ID；
  - 思维观察：追问原理、要求验证、比较方案；
  - 学习习惯观察：索要练习、主动复习、自述尝试并请求反馈；
  - 同源报告：`insights/index.html`（静态 SVG 图表、证据回链、无脚本）、`report.md`、`summary.json`（`schemaVersion: 1`）、`daily.csv`、`labels.csv`（防公式注入）。
- 校验器 `verify-archive.mjs`：只读；从源文件独立复算结构、统计、分类、观察与证据，逐字节比对报告文件，检查离线资源与 CSP；`--require-analysis` 强制报告完整。
- 交互启动器 `launcher.mjs`、Windows 双击脚本 `start-windows.cmd`、Linux/macOS 脚本 `start.sh`：每次启动默认仅还原，显式输入 `y` 才附加分析；检查 Node 与依赖。
- 虚构演示导出 `examples/demo-export/` 与生成脚本 `scripts/generate-demo-export.mjs`：分片清单、图片与文本附件、代码、公式、SVG、交互组件、分支、缺失附件、跨多日记录与可回链报告。
- 测试：交接验收测试 `test/handoff.test.mjs` 原样纳入 `npm test`；新增变体、边界、渲染安全、规则单测、启动器与演示测试；可选真实浏览器检查 `scripts/browser-check.mjs`。
- 文档：`README.md`、`README_EN.md`、`PRIVACY.md`、`SECURITY.md`、`THIRD_PARTY_NOTICES.md`、`docs/VERIFICATION.md`、`docs/RELEASE_CHECKLIST.md`、虚构演示截图。
- CI 工作流 `.github/workflows/ci.yml`（本地可审查，最小只读权限，仅使用虚构数据）。

### 修复（发布前审查）

- `scripts/check-release.mjs`：允许正常远程（如 CI 检出的 `origin`），不再把配置远程视为失败；保留密钥、私人标识、禁止路径与嵌套仓库检查，并支持 `--root` 指向待检仓库。
- 校验器不再把用户正文中的 `[[TODO]]` 等文本误判为模板残留；改为结构化核对标题、页头、payload JSON、正文模板与首页占位是否已替换。
- 缺少可信节点 ID 时，备用映射键只在本会话内使用，不再跨会话去重或触发冲突；合成会话不参与跨会话去重，并计入 `syntheticIds`。
- 观察取证只在清理后保留的有效原文片段（`segments`）内匹配，不再从引用区、代码块、对话转录等被剔除内容中选取引文。
- `verify-archive.mjs` 新增逐消息正文一致性检查：普通用户消息精确比对内容字符，其余消息检查源内容字符按序完整出现，可发现删除、替换或追加可见正文。
- 修复 Windows 下项目路径含非 ASCII 字符时 `fs.cpSync` 复制 KaTeX 字体导致进程中止的问题，改为逐文件递归复制。

### 修复（独立验收复验）

- 以只读重新渲染并完整比对页面替代早期的字母数字投影检查，修复引用式链接、任务清单、语言别名代码块被误拒绝的问题。
- 保留运算符、比较符、代码内容、任务状态、链接目标及新增文字的核验，覆盖主线和分支。比较仅归一化 LF / CRLF。
- 附件解析支持只读模式，校验时不创建目录、复制附件或改写档案。
- 发布检查在形成报告前移除远程 URL 的用户信息、查询参数和片段，覆盖结果 JSON 与警告文本。
- 新增 5 组常规回归测试，保留 19 项独立验收，并提供 `npm run test:acceptance`。CI 增加独立验收步骤和 Node.js 24 矩阵，尚未在线触发。
- 最新验证范围和限制见 `docs/ACCEPTANCE-FIXES-2026-12-21.md`。

### 安全

- 聊天正文、标题、ID、附件名、组件表达式全部按不可信输入处理；原始 HTML 转义显示；DIL 组件使用 AST 受限解释器，不使用 `eval` / `new Function`。
- 错误信息不回显聊天正文；报告引文跳过疑似密钥、邮箱、手机号、私钥等敏感片段。
- 输入目录只读，附件复制而非硬链接。

### 说明

- 仅实现第一版；第二版 AI 分析（自备 API Key）不在本版本范围内。
- 未发布到任何远程仓库；GitHub 仓库名、归属、许可证署名与可见性由仓库所有者确认后再发布。
