# LocalChatArchive

![V3 年度报告最新封面：白龙年鉴，21 个互动章节；截图来自虚构数据](docs/showcase/v3-cover.webp)

把已解压的 ChatGPT 聊天记录变成**可全文搜索的离线网页**。打开 `index.html`，就能从关键词跳回原对话，查看代码、公式、图片和分支。导出包里缺失的资源会在原位置标明。

**V3 新增「我的年度故事」**。用 `npm run demo:annual` 试玩三年的虚构记录，或在启动器第三问输入 `a`，为自己的档案生成离线年鉴和全量分析。[使用指南](#生成年度报告) · [V3 验证记录](docs/V3_VERIFICATION.md)

**v3.0.1 补丁**：分享支持横竖海报，徽章等可选信息每次默认关闭，并改进下载重试、目录与播放控制。升级后请用原始导出生成到一个新的输出目录；旧离线网页不会自动更新。[更新内容](CHANGELOG.md) · [补丁审查与验证](docs/V3_0_1_VERIFICATION.md)

默认只生成阅读器。想回顾自己的提问和学习习惯，可以加 `--analysis` 生成本地报告，点击证据回到原消息。**这两种用法都无需 API Key、完全离线。**

第二版（V2）新增**可选的 AI 深度分析**：由你自行配置 OpenAI 兼容的 HTTPS 服务地址、模型名称和服务专用 API Key；先在终端本地预览选区、脱敏文本、批次与费用估算，只有输入当次确认短语后才会把明确选中的脱敏片段发给你指定的服务，生成可离线阅读的 AI 报告，并能点回原话。V2 不改变前两种离线用法。

> **非官方项目**：本项目与 OpenAI / ChatGPT 没有任何隶属、赞助或背书关系。“ChatGPT”仅用于说明可读取的导出数据来源。请勿将本工具用于冒充官方产品。

[English README](README_EN.md) · [隐私说明](PRIVACY.md) · [安全说明](SECURITY.md) · [第三方声明](THIRD_PARTY_NOTICES.md) · [更新日志](CHANGELOG.md) · [V1 验证记录](docs/VERIFICATION.md) · [V2 验证记录](docs/V2_VERIFICATION.md)

## 效果展示

### V3 我的年度故事

顶部封面与以下截图均从当前 V3 的三年虚构年报重新生成，包含 **21 个互动章节**。非官方 GPT 白龙娘原立绘由 ZipZipPipe 创作，原作与同人插画的来源见[素材说明](THIRD_PARTY_NOTICES.md)；截图来源与复现方法见[展示素材说明](docs/showcase/README.md)。

| 文字成书 · 一年的输入量 | 持续对话 · 聊到多深 |
|---|---|
| ![文字成书](docs/showcase/v3-reading.webp) | ![持续对话](docs/showcase/v3-depth.webp) |
| 凌晨来信 · 24 小时发言钟 | 兴趣碎片 · 看一年的起止日期 |
| ![发言钟](docs/showcase/v3-clock.webp) | ![兴趣碎片](docs/showcase/v3-fragments.webp) |
| 提问六维图 · 点选提问方式 | 年度收藏柜 · 六项个人纪录 |
| ![六维雷达](docs/showcase/v3-radar.webp) | ![收藏柜](docs/showcase/v3-gallery.webp) |

上一次问完「为什么」，你隔了多久又回来？示例中的两条提问相隔 **1,042 天**。点开其中任意一条，就能回到那次聊天。

| 白龙来信 · 久别重聊 | 白龙来信 · 年度兴趣 |
|---|---|
| ![阅读年鉴](docs/showcase/v3-letter.webp) | ![观星与兴趣分布](docs/showcase/v3-stars.webp) |

| 手机开场 | 活跃日历 | 竖版纪念海报 |
|---|---|---|
| ![白龙年鉴手机开场](docs/showcase/v3-mobile.webp) | ![白龙年鉴活跃日历](docs/showcase/v3-calendar.webp) | ![分享海报示例](docs/showcase/v3-poster.webp) |

<details><summary>放映厅、奇幻冒险、数据宇宙与模拟 AI 回信</summary>

| 聊天记录放映厅 | 二次元奇幻冒险 |
|---|---|
| ![放映厅](docs/showcase/v3-cinema.webp) | ![奇幻冒险](docs/showcase/v3-quest.webp) |
| 未来感数据宇宙 | 模拟 AI 回信 |
| ![宇宙](docs/showcase/v3-orbit.webp) | ![模拟回信](docs/showcase/v3-reply.webp) |

</details>

### V2 个人分析展示

展示六张图片。首页按提供者要求保留原貌；其余五张数据图直接编辑提供的 SVG，改写主题名称、时间标签和数据分布，保留原有版式、配色及图表类型。数据图标明“脱敏示例”，不代表个人真实统计，也不与首页中的数值对应。报告排版与当前公开版默认输出可能有所不同。

![个人复盘报告首页，按提供者要求保留原貌](docs/showcase/v2-report-overview.png)

| 主题分布（脱敏示例） | 使用目的（脱敏示例） |
|---|---|
| ![已改写类别和分布的主题图](docs/showcase/v2-domain.png) | ![已改写名称和分布的用途图](docs/showcase/v2-aim.png) |

| 每日趋势（脱敏示例） | 阶段主题（脱敏示例） |
|---|---|
| ![已改写时间和频率的每日趋势](docs/showcase/v2-daily.png) | ![已改写阶段、主题和占比的热力图](docs/showcase/v2-monthly.png) |

![已改写数值分布的星期与小时活动图，脱敏示例](docs/showcase/v2-hours.png)

这些图片通过本地编辑原素材完成，未调用生成式图片模型。

### V1 离线还原与本地分析

沿用原有截图，内容来自仓库的虚构测试数据。

![V1 离线阅读器，使用原有虚构演示数据](docs/screenshots/reader-desktop.png)

| 本地分析报告 | 手机端阅读 |
|---|---|
| ![V1 五项免 Key 本地分析报告](docs/screenshots/insights-report.png) | <img src="docs/screenshots/reader-mobile.png" alt="V1 手机端阅读器" width="260"> |

## 功能一览

| 用法 | 如何开启 | 是否需要 Key | 产物 |
|---|---|---|---|
| **默认：仅还原聊天记录** | 直接构建，或启动器直接回车 | 不需要，不联网 | `index.html`、`pages/`、`assets/`、`vendor/`、`catalog.js`、`search-text.js`、`validation.json`、`第三方许可.txt` |
| **可选：附加五项本地分析** | 构建时加 `--analysis`，或启动器第 3 问输入 `y` | 不需要，不联网 | 额外生成 `insights/index.html`、`report.md`、`summary.json`、`daily.csv`、`labels.csv` |
| **年度故事（V3）** | 构建时加 `--annual`，或启动器第 3 问输入 `a` | 离线免 Key，AI 回信另行选择 | 包括阅读器、全量分析和 `annual/` 下的互动网页、Markdown 与 JSON |
| **可选：AI 深度分析（V2）** | 独立命令 `analyze-ai.mjs`：先 `--list` / `--preview` 本地预览，再 `--send` 在交互式终端输入确认短语 | 需要你自己的服务专用 Key（`LOCALCHAT_API_KEY` + `LOCALCHAT_KEY_FOR`）；仅发送到用户指定的 HTTPS 地址 | 独立结果目录 `index.html`、`report.md`、`summary.json`、`coverage.json`，同级私有状态目录 `.ai-state` |

- **默认阅读器**：对话列表、全文搜索与定位高亮、章节导航、主线与折叠分支、Markdown、代码高亮、KaTeX 公式、表格、图片、附件、引用标记、SVG 图示和已支持的本地交互组件；缺失资源原位显示占位。
- **五项本地分析**（全部由本机规则计算，**不调用模型、不读取 API Key**）：
  1. 聊天频率：主线用户发言按日 / 周 / 月 / 小时 / 星期统计，补零、活跃日、最长连续活跃天数与两种均值；
  2. 聊天内容分类：每条独立用户消息分别判定“领域”和“目的”两轴，公布规则编号与未确定率；
  3. 思维方式观察：追问原理、要求验证、比较方案三类有明确措辞的信号；
  4. 学习习惯观察：索要练习、主动复习、自述尝试并请求反馈三类信号；
  5. 个人分析报告：本地 HTML + Obsidian 友好的 Markdown + JSON + CSV，包含数字、原文短引、可点击回链、限制与可验证建议。
- **V2 AI 深度分析（可选、默认关闭）**：独立的 `analyze-ai.mjs`，支持自定义 OpenAI 兼容 HTTPS 服务根地址、模型名与专用 Key；本地选区、脱敏、批次/预算/费用估算与预览，交互式终端显式确认后才发送；第一轮分批分类与提取观察，第二轮仅用已核验候选与本地指标综合（需单独确认）；断点恢复不重发已成功批次，不静默重发待核对批次；生成无脚本、无远程资源的离线 HTML/Markdown/JSON 报告，每条观察带本地核验的短引与回链。详见[方式三](#方式三ai-深度分析v2自备-key)。
- **隐私**：V1 两种模式（默认还原与 `--analysis`）完全离线：没有模型接口、没有网络请求、不读取 Key。V2 在确认发送前同样不读 Key、不联网；只有 `--send` / `--resume --send` 在交互式终端确认后才读取 `LOCALCHAT_API_KEY` 与 `LOCALCHAT_KEY_FOR`，只向该服务发送明确选中、经本地脱敏的片段。所有生成结果先在同级临时目录完成自检，通过后才原子发布到全新输出目录，不覆盖已有目录。

## 环境要求

- **Node.js 20 或更高版本**（依赖 `marked` 18 与 `highlight.js` 11 要求 Node ≥ 20）。
- 已实测环境：Windows 11（10.0.26200）+ Node.js 22.23.4 + npm 10.9.9；浏览器验证使用 Chrome 159（无头模式，经 Playwright-core 1.66.1 驱动）。
- 已补充 Windows + Node.js 24.15.0 的独立验收，详见[修复复验记录](docs/ACCEPTANCE-FIXES-2026-12-21.md)。Linux / macOS 启动脚本尚未在真机实测，其他版本、系统与浏览器的支持以实际验证记录为准。
- 安装依赖需要联网一次（`npm ci`）；**生成档案和阅读档案都可以完全断网进行**。V2 的列表、预览、脱敏、预算估算与报告阅读也完全离线；只有 AI 发送步骤会访问你指定的 HTTPS 服务。
- V2 的真实 HTTPS 服务**尚未做在线联调**：自动化测试只使用虚构数据、假密钥与注入式模拟传输（报告会标明“模拟传输测试报告”）。不同兼容服务的参数差异、价格、留存政策与输出质量需要你自行核实。

## 快速开始

**第一次使用**　解压 ChatGPT 导出包，安装下方列出的 Node.js 环境。Windows 用户可双击 `start-windows.cmd`，选择解压目录和一个尚不存在的输出目录，最后直接回车。只想离线还原或做本地规则分析时不需要任何 API Key；AI 深度分析需要你另外配置自己的 Key，见[方式三](#方式三ai-深度分析v2自备-key)。

在仓库根目录运行以下命令。第一次试用可以使用[虚构测试数据](examples/README.md)。处理自己的记录时，请把构建和校验命令中的 `./examples/demo-export` 都换成同一个解压目录，并选择新的私人输出目录。

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

### 方式一：默认只还原聊天记录（推荐先试这个）

```bash
node build-archive.mjs --source ./examples/demo-export --output ./local-output/reader
node verify-archive.mjs --source ./examples/demo-export --output ./local-output/reader
```

用浏览器打开 `./local-output/reader/index.html` 即可离线阅读。此模式**不会**生成 `insights/`，首页也没有报告链接。

### 方式二：主动附加五项本地分析（离线、免 Key）

```bash
node build-archive.mjs --source ./examples/demo-export --output ./local-output/full --analysis --timezone Asia/Shanghai
node verify-archive.mjs --source ./examples/demo-export --output ./local-output/full --require-analysis
```

打开 `./local-output/full/index.html` 阅读，侧栏底部会出现“本地分析报告”；也可以直接打开 `./local-output/full/insights/index.html`。

> 输出目录**必须尚不存在**。本工具不会覆盖、清空或删除任何已有目录；重复生成请换一个新目录名。`--source` 与 `--output` 必填，拼写错误、未知开关（包括 `--ai`）、空值和无效时区都会被拒绝并返回非零退出码。

也可以用 npm 脚本（参数与上面完全一致）：

```bash
npm run build:archive -- --source ./examples/demo-export --output ./local-output/reader
npm run verify:archive -- --source ./examples/demo-export --output ./local-output/reader
```

### 生成年度报告

安装依赖后运行 `npm run demo:annual`。终端会显示两个新网页的路径，分别是离线年报和带模拟 AI 回信的年报。每次试玩都会新建目录，使用 2024 至 2026 年的 857 条虚构用户发言，不读取个人档案。

**使用自己的记录**时，把 `./export` 换成解压后的导出目录，并给输出指定一个尚不存在的目录。时区可换成所在地，省略时使用系统时区。

```bash
node build-archive.mjs --source ./export --output ./local-output/my-year --annual --timezone Asia/Shanghai
node verify-archive.mjs --source ./export --output ./local-output/my-year --require-annual
```

用浏览器打开 `local-output/my-year/annual/index.html`。也可从阅读器侧栏或本地分析顶部进入。

- 右上角切换年份。左右方向键、横向轻扫或底部按钮翻页。Home 回到开头，End 直达纪念海报。底部缩略图可切换五套主题，目录标出当前章节。切到其他标签页会暂停自动播放。
- 最多 21 个章节。可以猜发言高峰和最常聊的领域，查看活跃日历、最长对话、跨年重聊、口头禅、季度变化、历年对照与徽章依据。数据不足时会省略部分章节。统计按档案时区和去重主线用户消息计算，无日期消息单列。最近一年按最后一条记录的月日对照上一年同期。
- **互动章节在本机生成**。离线和 AI 回信版共用同一套图表，支持系统的「减少动态效果」。六个数据章节沿用当前主题。白龙年鉴保留浅色星环和原作立绘，搭配读书、入睡、聊天三幅 Q 版插画。点击提问六维图的各个角，可查看匹配的发言数和天数。半径按次数的平方根缩放，同一条发言可匹配多项。点选兴趣碎片，可看到相应领域的起止日期和活跃天数。无法分类的发言单独计数。
- 文字成书按每页 500 个字符折算，包含代码、粘贴内容和空白。持续对话按每段对话当年首条用户消息之后的发言计数。凌晨来信统计 0 点到 5 点前的消息和日期。年度收藏柜可点开查看各项统计依据。导出包无法提供可靠的使用时长和全站排名。
- 「白龙年鉴」采用 [ZipZipPipe《AI娘化》](https://www.pixiv.net/artworks/148186519) 中的非官方 GPT 白龙娘立绘。「白龙来信」采用三幅同人插画。V3 阅读器、本地分析与 AI 分析也在标题区展示原立绘头像。
- **分享前先预览**。「隐私展示」只影响当前画面。从「分享」选择竖版（1080 × 1920）或横版（1920 × 1080），可保存 PNG 或独立网页。网页也能按所选比例另存海报。年度徽章、常聊大类、高峰时段默认关闭，每次重新打开分享面板都会重置。不要直接发送私人年报或文件夹。

**可选的 AI 年度回信**可先在本机预览。将年份改成档案中实际存在的年份。

```bash
node analyze-ai.mjs --source ./export --archive ./local-output/my-year --annual-year 2026 --preview
```

仅在希望联网生成回信时，按下方方式三配置自己的服务和专用 Key。把上例中的 `--preview` 换成 `--send --base-url https://gateway.example/v1 --model your-model --output ./local-output/my-letter`，替换示例地址与模型名，使用与档案同一磁盘的独立新目录。先检查汇总、选摘、服务地址和费用估算，再按终端提示确认。

年度模式只做一轮解读，发送该年的发言数、对话数、活跃天数、最长连续天数、领域及用途分布，以及最多 12 条脱敏选摘，每条最多 80 个字符。排除某条选摘不会改变全年汇总。请保留原档案目录。可以打开新目录的 `index.html`，或在原年报「说明」中载入 `annual-ai.json`，在「年度身份」里看回信和引用。失败或取消不影响离线年报。

### 方式三：AI 深度分析（V2，自备 Key）

V2 的命令是 `analyze-ai.mjs`，与 V1 完全分离：V1 入口不会加载联网模块，`build-archive.mjs --ai` 仍会被拒绝；`--analysis` 始终离线。

**第 1 步：本地选区与预览（不读 Key、不联网、不写含正文文件）**

```bash
node analyze-ai.mjs --source ./examples/demo-export --archive ./local-output/reader --list
node analyze-ai.mjs --source ./examples/demo-export --archive ./local-output/reader --preview --conversation demo-algo --from 2026-11-02 --to 2026-11-02 --base-url https://gateway.example/v1 --model demo-model
```

- `--list` 只列出会话本地编号（C1…）、真实 ID、日期范围、条数、本地消息编号（U01…）与可直接复制的选择写法（`--conversation code:C1` 或 `--conversation id:<会话ID>`），不打印正文；可用 `--conversation`、`--from`、`--to`、`--domain`、`--purpose`、`--exclude` 筛选。
- 会话写法：`code:C1` 明确指本地编号，`id:<会话ID>` 明确指真实 ID；无冲突时可简写为 `C1` 或真实 ID。当本地编号与另一段会话的真实 ID 重名（含大小写冲突）时，裸写会被拒绝并提示改用显式写法，避免选错会话；`--exclude` 的 `code:C1#m0` / `id:<会话ID>#m0` 使用同一解析规则。
- 不同条件取交集，同一维度逗号列表取并集；默认空选，只有显式 `--all` 才选择全量；带日期筛选时不包含无有效时间的消息；`--exclude U01`、`--exclude U01.2`、`--exclude code:C1#m0` 优先排除。拼错、空值、无效日期、未知会话/编号/片段、未解决的编号歧义都会报错，不会自动放宽。
- `--preview` 是默认模式。非交互终端只显示安全摘要（计数、排除原因、实际选中会话的本地编号与日期范围、批次、token/费用估算、综合轮将附带的最少选区统计、数据政策“政策未核实”、确认短语），不显示正文或真实会话 ID。交互式终端可输入 `v U01` / `v B01` 查看最终待发脱敏文本或完整请求体、`x U01` 排除并重算、`r` 重算、`q` 结束。没有 Key 也能完整预览。

**第 2 步：配置你自己的服务专用 Key（只在确认发送后才读取）**

Bash：

```bash
export LOCALCHAT_API_KEY='你的服务专用Key'
export LOCALCHAT_KEY_FOR='https://gateway.example/v1'   # 必须与规范化后的服务根地址（含路径）完全一致
```

PowerShell：

```powershell
$env:LOCALCHAT_API_KEY='你的服务专用Key'
$env:LOCALCHAT_KEY_FOR='https://gateway.example/v1'
```

- `--base-url` 是完整的 HTTPS 服务根路径；程序去掉末尾斜杠后只追加一次 `/chat/completions`，保留端口、代理子路径与版本号，**不会自动补 `/v1`**。如果已填写完整接口路径会报错并提示只填根路径。
- 只接受 HTTPS；拒绝内嵌账号密码、查询参数、片段、反斜杠、控制字符、歧义路径与疑似内嵌密钥的地址。保留 TLS 校验，拒绝所有重定向。
- 不会读取 `OPENAI_API_KEY` 等其他变量，不自动读取 `.env`，不接受命令行传 Key。`LOCALCHAT_KEY_FOR` 不匹配时零请求。换服务需要重新配置这两个变量并重新确认。
- 只支持非流式 Chat Completions：请求体只包含 `model`、`messages`、`stream:false` 与一个输出上限字段（默认 `max_completion_tokens`，可用 `--limit-field max_tokens` 按服务文档显式切换，二者不同时发送）。不假设服务支持 `response_format`、工具或特定 SDK。

**第 3 步：发送（必须在交互式终端输入当次确认短语）**

```bash
node analyze-ai.mjs --source ./examples/demo-export --archive ./local-output/reader --send --output ./local-output/insights-ai/run-01 --conversation demo-algo --from 2026-11-02 --to 2026-11-02 --base-url https://gateway.example/v1 --model demo-model
```

- `--send` 会在同一进程重新预览，显示完整目标 URL、模型、数据范围、排除与未处理数量、批次、最大请求数、token 估算方法、费用或“费用未知”、限额、确认短语，并可用 `v <U01|B01>` 查阅每批确切内容。
- 只有显式输入当次确认短语才会读取 Key 并发送；直接回车、输入其他内容、非交互输入（管道/重定向）、取消、缺 Key、绑定不匹配、档案校验失败或范围为空均为 **0 次请求**。没有 `--yes` 或自动试连。
- 确认只对冻结的实际请求有效：完整地址、模型、输出上限字段与值、来源/档案指纹、脱敏字节、提示词版本、上下文、批次、预算任一项变化都会改变确认短语，必须重新预览确认。
- 第一轮按已确认的固定计划顺序发送；第二轮综合请求内容在收到第一轮结果后才生成，必须**单独预览并确认**。综合轮只附带经预览的最少选区统计（纳入条数、会话数、相对时期与稀疏规则计数，不含绝对日期、真实 ID 或逐日补零日历）和已通过本地证据/多日门槛核验的候选观察；被拒收的观察不会进入第二轮请求体。取消综合轮会生成明确标注“局部报告”的结果。
- 限额（均为正整数，可在预览前调整）：`--max-requests 4`（全程请求数，含重试与综合轮）、`--max-input-bytes 12000`（每批完整请求体字节上限）、`--max-output-tokens 2048`（每次输出上限）、`--max-total-tokens 24000`（全程本地预算）。批次预留超出请求或 tokens 限额会在发送前拒绝；综合轮预算不足时会跳过并生成局部报告。每次请求前先在状态中预扣额度，收到可信用量后对账；没有用量时保留预扣；401/403 立即停止不重试；429 最多重试一次且计入请求与预算；超时、断线、5xx 或中断导致计费不明时标记“待核对”，**不会静默重发**。
- 单次请求超时：`--timeout-ms`（默认 60000）；初发、429 重试、综合轮与恢复使用同一已确认值，并纳入确认绑定，恢复时不可更改。
- 费用估算：提供经核实的每百万输入/输出单价与币种（`--price-input`、`--price-output`、`--currency`）时按 `(输入估算 × 输入单价 + 最大输出 × 输出单价) / 1000000` 逐批求和并显示币种；未提供时显示“费用未知”，不当作 0、不承诺账单上限。设置 `--max-cost` 但缺少单价/币种时禁止发送。token 数使用本地估算（CJK 每字 1 token、其余每 4 字符 1 token 加包装开销），无匹配分词器，实际可能有 ±30% 以上误差。
- 输出是必须尚不存在的新目录，与导出源、档案互不包含；先写同级临时目录并通过自检后原子发布 `index.html`、`report.md`、`summary.json`、`coverage.json`。同级私有状态目录 `.run-01.ai-state/` 只保存计划摘要、哈希、账本与已核验的结构化结果，不保存密钥、认证头、完整请求或原始响应。

**取消与恢复**

- 取消：预览输入 `q`；确认提示直接回车或输入其他内容；Ctrl+C 会停止派发后续批次。
- 恢复：`node analyze-ai.mjs --resume ./local-output/insights-ai/.run-01.ai-state --send`。恢复会重新校验源、档案指纹、计划哈希、批次内容哈希、状态目录与输出目录对应关系、路径不重叠、逐次尝试账本与状态结构，显示**规范化完整 URL、模型、选区本地编号与日期范围、待发批次及 `v B01`/`v U01` 查看方式、已用/剩余请求与 tokens、费用或“费用未知”、数据政策“政策未核实”**，并**重新要求确认短语**；确认前可输入 `v` 查看或取消。
- 恢复模式使用明确白名单：不接受更改范围、排除、预算、费用、单价/币种/金额上限、超时、模型或服务地址的参数（如 `--exclude`、`--max-cost`、`--timeout-ms` 等），出现即拒绝、零请求、不读 Key、不改旧状态与账本；需要变更请用新的输出目录重新发送。
- 已成功批次不重发，待核对批次不静默重发且预扣额度不重置，待发送批次继续；状态被篡改、账本与逐次尝试记录不一致、源/档案变化、输出目录已存在、状态目录与记录不对应、旧版本状态或另一个进程持有锁时拒绝恢复且零请求；失败时只释放本进程持有的锁，不删除其他进程的锁。
- 状态格式为 `schemaVersion: 2`：每次尝试记录预扣 token、实际 token、估算金额与结果，恢复前按逐次记录复核请求数、实际/预扣 token、估算金额（6 位小数精度）、重试计数与状态转换，保留计费未知的预扣。旧版本状态会安全拒绝并提示重新发送。
- 清理：直接删除 AI 结果目录及其同级 `.ai-state` 目录即可；原始导出与 V1 档案不受影响。

**发送的数据与脱敏边界**

- 只发送选中、去重后的主线用户消息片段；以 V1 清洗后的有效原文区间为起点，剔除代码围栏、引用行、转录、长粘贴、图片/附件信息、URL、凭据、邮箱、电话、编号与路径，无法可靠处理的片段会被完全排除并计数。图片说明（含嵌套括号、引用式链接与定义行、HTML 图片/资源标签）、附件链接/附件名、带引号或空格/中文的 Windows/UNC/POSIX 路径、短文件名、跨行凭据（关键字行与下一行值）都会被整体移除或排除；只有敏感内容的消息完全排除、零发送。发送对象由允许字段重新构造：本轮短编号 `U01…`、本轮会话代号 `C1…`、相对时期 `D1…`（无有效时间为 `unknown`）与脱敏文本；默认不发送标题、绝对时间、真实会话/节点/消息 ID、原文件、系统/工具/隐藏推理、分支和助手回答，也不支持助手摘要作为上下文。
- 脱敏基于规则与正则，不能保证匿名；发送前请在交互式预览用 `v U01` / `v B01` 核对最终文本，必要时用 `x` 或 `--exclude` 缩小选区。模型输出与用户原文都只作为数据，不执行其中指令；请求不携带工具、文件访问或浏览能力。
- 报告中的短引最多 80 字，取自本次获批的脱敏片段并逐字回查原消息与档案锚点；对不上即丢弃该观察；支持证据无法核验、未授权编号、伪造编号、重复/漏项、越界枚举、人格/心理诊断类断言都会被拒收。只有至少 2 段独立对话且 2 个已知日期都有支持证据时才允许描述为多日重复行为。报告会标明 AI 解读、反例范围、局限与数据范围，不能替代事实或诊断。

### 双击启动器

- Windows：双击 `start-windows.cmd`；
- Linux / macOS：运行 `./start.sh`。

启动器先询问已解压导出目录和全新输出目录，第三问直接回车仅还原，输入 `y` 加本地分析，输入 `a` 加本地分析和年度故事。第一问输入 `demo` 可直接试玩虚构年报。每次启动都默认“仅还原”，不会记住上次的选择；不会修改系统配置、不会常驻后台、不会下载模型。若缺少 npm 依赖，会先说明需要联网并询问是否运行 `npm ci`。

## 输入格式

`--source` 指向**已解压**的导出目录（本工具不直接读取 ZIP）：

1. 有 `export_manifest.json` 时，优先按 `logical_files["conversations.json"].files` 列出的顺序读取分片；缺少该条目时尝试 `export_files[].path` 中形如 `conversations*.json` 的条目；清单指定的分片缺失、名字含路径或越界会直接报错。
2. 没有清单时，读取目录顶层的 `conversations.json`，或按编号顺序读取全部 `conversations-*.json`。两者同时存在视为来源不明确并拒绝。
3. 兼容 UTF-8 BOM、`id` 与 `conversation_id`；缺少可信 ID 时只生成会话内稳定键并在质量统计中报告。
4. 完全相同的重复会话只处理一次；同一会话 ID 内容不同、JSON 损坏会明确报错（错误信息不回显聊天正文）。
5. 附件（可选）：读取目录顶层的 `*.dat` 普通文件，结合 `conversation_asset_file_names.json`、`library_files.json`、附件 ID 与文件头识别类型；缺少这些元数据文件时按纯文本导出处理。`sandbox:` 引用只有在导出元数据能唯一匹配时才改为本地链接，否则原位显示占位。
6. 不会自动登录下载、不会全盘搜索附件、不会读取导出目录以外的文件（符号链接、路径穿越都会被拒绝）。

## 输出目录结构

```text
<输出目录>/
  index.html                 离线阅读入口；仅当启用分析且成功时侧栏才出现报告链接
  pages/<页面>.html          每段对话一页，主线锚点 m0,m1,…，分支锚点 b0,b1,…
  assets/  vendor/           仅本地脚本、样式、媒体、公式字体与第三方脚本
  catalog.js  search-text.js 对话索引与搜索正文（属于私人数据）
  validation.json            生成数量、缺失资源、降级与错误清单
  第三方许可.txt             随输出分发的第三方许可证全文
  annual/                    仅启用 --annual 时存在
    index.html               互动年度故事，含私人数据与离线插画
    report.md                年度摘要与原话链接
    summary.json             逐年统计与证据，含短引
  insights/                  启用 --analysis 或 --annual 时存在
    index.html               离线报告：SVG 图表、说明、原文证据与回链（无脚本）
    report.md                同源 Markdown 报告，适合 Obsidian
    summary.json             版本、时区、统计、质量、分类、观察与证据（schemaVersion: 1）
    daily.csv                每日独立用户发言频率
    labels.csv               每条独立用户消息的分类与规则编号（不含正文）
```

V2 AI 分析输出（例如 `local-output/insights-ai/run-01/`，必须为全新目录）：

```text
<AI 输出目录>/
  index.html                 AI 报告（无脚本、CSP connect-src 'none'、无远程资源；测试替身会显示“模拟传输测试报告”）
  report.md                  同源 Markdown（模型文本经转义；证据链接为本机生成的相对路径）
  summary.json               范围、覆盖、本地指标、规则与模型分类、观察、证据、用量与限制
  coverage.json              逐消息状态与覆盖恒等式（选中 = 完全排除 + 有效分类 + 待定 + 失败 + 未处理）
同级 .<输出目录名>.ai-state/  私有状态：计划哈希、批次状态、已核验结果、预扣/对账账本（无密钥/请求/原始响应）
```

页面文件名通常为 `<会话 ID>.html`；若 ID 含路径字符或其他不安全内容，会改用 `conv-<sha256 前 16 位>.html`。对话页与报告页都带严格 CSP，`connect-src 'none'`，不加载任何远程资源。

## 统计与分类口径（五项本地分析）

- **分析对象**：主线（从 `current_node` 沿 `parent` 回溯后反转）上角色为 `user`、内容类型为 `text` / `multimodal_text` 且未被隐藏的消息。系统、工具、助手回答、其他分支、思考与推理摘要不进入用户分母；分支消息仍可在阅读器展开阅读，并单独计数 `branchUsers`。
- **去重**：完全相同会话只处理一次；多个会话共享同一节点 ID 且消息 ID、角色、时间、内容和附件身份一致时只统计一次，证据归属按会话 ID 排序的第一个页面；同一节点 ID 内容不一致时**停止分析并报错**。不同 ID 的相同文字不会合并。
- **时间**：使用消息自身的 `create_time`（Unix 秒）按选定 IANA 时区拆分本地年月日与小时；`null`、空串、非数字或 0 视为无有效时间，计入独立发言与分类，单列 `unknownTime`，不进日期图、不被当作 1970 年。周一为一周起点，窗口含首尾自然日；跨月、跨年与夏令时切换均按本地日历处理。
- **必须成立的关系**（`verify-archive.mjs` 会从源文件复算校验）：
  - `grossUsers = uniqueUsers + duplicateUsers`
  - `sum(daily[].count) + unknownTime = uniqueUsers`
  - 领域各类合计 = 目的各类合计 = `uniqueUsers`
  - 同一消息对同一信号最多计一次，可同时命中不同信号
  - 每条引文都能在该次构建的主线用户原文中逐字找到，页面锚点可达且 `data-node-id` 对应
- **两轴分类**：领域 `code / math / study / career / writing / life / unknown`；目的 `explain / debug / practice / verify / make / plan / unknown`。使用中英文词组表加权（规则版本 `lc-rules-1.0`，见 `src/insights/classify.mjs`）；分类前剔除代码围栏、引用行、转述、对话转录与长篇粘贴材料；单字符 `C` 不会判为编程；同强度冲突、仅有图片、只有“继续”等指代时记 `unknown`，不默认归入技术或学习。**这是本地规则初分，可能有误**，逐条结果见 `labels.csv`。
- **观察信号**：
  - 思维：`ask_principle`（追问原理）、`ask_check`（要求验证 / 找反例 / 边界）、`compare_options`（比较方案）；
  - 学习：`ask_practice`（索要练习）、`request_review`（主动复习）、`attempt_feedback`（自述尝试并请求反馈）。
  - “在多个日期出现”要求至少 **2 段独立归属对话** 且至少 **2 个已知日期** 都有命中；否则只展示为一次性事实或“证据不足”。这一定义是保守展示规则，不构成统计显著性或稳定人格判断。
  - 引文取自原文连续短片段（≤ 80 字符），跳过疑似密钥、邮箱、手机号、私钥等敏感片段；`ask_principle` 会单独列出“只要结论、不要解释原理”等相反请求作为情境差异；未检测到反例时不声称没有反例。
- **不做的判断**：不称用户“天生理性”“已经学会”“拖延”“焦虑”，不做心理诊断、能力评分或课程进度修改；聊天记录更容易留下求助场景，存在选择偏差。

## 支持与降级范围

| 内容 | 首版处理 | 边界 |
|---|---|---|
| 文本 / Markdown / 代码 / 表格 / 公式 | 本地渲染，KaTeX 字体随输出分发 | 原始 HTML 标签作为文本转义显示，不执行 |
| SVG 图示与交互组件（DIL） | 支持安全白名单内的组件、SVG 放大、受限表达式求值与本地状态切换 | 只还原导出中保存的状态；解析失败时降级为普通 Markdown 并计入 `renderErrors` |
| 图片与附件 | 按导出元数据复制到 `assets/media/`，校验 SHA-256 | 缺失、远程或同名歧义时原位显示占位并计入警告；HTML/SVG 等主动内容**不复制、不链接、不自动打开** |
| 在线组件（AsyncImage、LearningQuiz、LearningViz、Chart、MapWidgetV2、DisplayAutomation 等） | 静态占位或静态数据表 | 依赖在线服务，无法离线完整还原，见 `validation.json` 的 `unrecoveredComponents` |
| 引用标记（cite / filecite / memcite / map / entity） | 上标提示或简化展示 | 不展开来源卡片 |
| 分支消息 | 按原始时间排在页面底部折叠区，锚点 `b0,b1,…` | 不混入主线，不影响用户统计 |
| 会话标题 | 仅用于列表展示 | 不用于给整段对话统一贴分类标签 |

**不承诺 100% 复原**任何导出或第三方组件。所有实际降级都会记录在输出目录的 `validation.json` 中。

## 隐私与数据安全

- 输入目录**只读**：不会修改、移动、删除原始导出或附件；附件采用独立复制 + 完整性校验，而非硬链接。
- V2 AI 分析在确认发送前不读取 Key、不联网；确认后只读取 `LOCALCHAT_API_KEY` 与 `LOCALCHAT_KEY_FOR`，仅向指定 HTTPS 目标发送 `Authorization: Bearer …`；错误信息与状态不记录密钥、认证头、完整请求或原始响应。模型回显的密钥会在写入状态与报告前被清除。
- 输出目录必须不存在：先在同级独占临时目录生成并完成自检，通过后再原子重命名发布；失败时清理临时目录，不留下“伪成功”入口，也不触碰已有目录。
- 拒绝输入输出相等、互相包含、符号链接 / 目录联接、磁盘根目录等危险路径；`--output` 路径含中文和空格可正常工作。
- 生成的整个输出目录都是**私人数据**：`pages/`、`catalog.js`、`search-text.js`、`validation.json`、`insights/`、AI 报告与状态目录都包含聊天内容、统计或脱敏片段。`.gitignore` 已忽略 `local-output/`、`insights-ai/`、`.ai-state/`、`.*.ai-state/`、`conversations*.json`、`*.dat`、`insights/` 等，但**`.gitignore` 不能保护已经被提交的文件**——提交前请用 `git status` 与 `git ls-files` 复核。
- 仓库只包含 `examples/demo-export/` 这一份明确标注为虚构的示例数据。
- 详见 [PRIVACY.md](PRIVACY.md) 与 [SECURITY.md](SECURITY.md)。

## 磁盘空间与移除个人输出

- 输出体积 ≈ 原导出中附件大小 + 每段对话约几 KB～几十 KB 的 HTML + 本地 KaTeX 字体（约 0.3 MB）+ 搜索索引；虚构演示（3 段对话）仅还原约 0.9 MB，附加分析约 0.97 MB。大型导出请预留与原始附件相当的额外空间。
- 移除个人输出：直接删除你指定的**输出目录**即可（例如 `local-output/reader`、`local-output/full`），原始导出不会被改动。本工具不会自动清理，也不会在输出目录之外写入缓存或日志。

## 故障排查

| 现象 | 原因与处理 |
|---|---|
| `输出目录已存在，已拒绝覆盖` | 换一个尚不存在的 `--output` 路径；已有目录不会被删除 |
| `未找到 conversations.json 或 conversations-*.json` | 确认 `--source` 指向已解压的导出目录，而不是 ZIP 文件或它的上级目录 |
| `清单指定的分片不存在` / `来源不明确` | 导出不完整或同时存在单文件与分片；补齐分片或只保留一种来源 |
| `会话 ID 冲突` / `节点 ID 冲突` | 导出中存在同 ID 异文；节点冲突只影响 `--analysis`，可先仅还原阅读 |
| `无效时区` | 使用 IANA 时区名，例如 `Asia/Shanghai`、`UTC`、`America/New_York`；不要用 `+08:00` |
| `不支持的选项：--ai` | V1 构建入口保持离线；AI 分析请使用独立命令 `analyze-ai.mjs`（见方式三） |
| V2：`只接受 HTTPS 服务地址` / 地址歧义 | 填写完整 HTTPS 服务根路径（如 `https://host/v1`），不要填完整 `/chat/completions`、不要带查询参数或账号密码 |
| V2：`LOCALCHAT_KEY_FOR 与本次目标服务根地址不一致` | 把 `LOCALCHAT_KEY_FOR` 改成与 `--base-url` 规范化后完全一致（含端口和子路径），重新确认 |
| V2：非交互输入 / 取消 / 缺 Key | 退出码 4，零请求；请在真正的交互式终端运行 `--send` 并输入确认短语 |
| V2：费用显示“费用未知” | 未提供 `--price-input`、`--price-output` 与 `--currency`；设置 `--max-cost` 时必须同时提供三项 |
| V2：批次 `needs_reconciliation` | 计费状态待核对，不会自动重发；使用 `--resume <状态目录> --send` 继续剩余批次并生成标注范围的局部报告 |
| V2：`--conversation C1 的取值同时匹配本地会话编号与另一段会话的真实 ID` | 用 `--list` 查看可直接复制的写法：`code:C1` 选本地编号，`id:<会话ID>` 选真实 ID |
| V2：恢复时提示不接受更改范围/预算/模型/超时参数 | 恢复只能按已确认计划继续；如需修改选区、排除、费用或限额，请用新的输出目录重新发送 |
| V2：`状态文件版本不兼容` / 账本不一致 | 旧版本或自相矛盾的状态会被安全拒绝；请保留原状态目录并从新的输出目录重新发送 |
| V2：`综合轮无法生成综合请求（max_input_bytes_exceeded）` | 选区或已核验候选超过 `--max-input-bytes`；报告会明确标注未进行综合轮的局部范围，可缩小选区或调大限额后重新发送 |
| `缺少 insights/ 目录` | 对仅还原档案使用了 `--require-analysis`；先加 `--analysis` 重新生成，或去掉该参数 |
| 页面打开空白 / 公式不显示 | 请用现代浏览器打开 `index.html`；确认整个输出目录完整复制，不要只拷贝单个 HTML 文件 |
| 附件显示占位 | 导出包未包含对应 `.dat`、名称存在歧义或属于主动内容；详见 `validation.json` |
| `npm ci` 失败 | 需要能访问 npm registry 的网络；安装完成后生成与阅读均可断网 |

## 测试与验证

```bash
npm test                  # V1 至 V3 单元与集成回归
npm run demo:annual       # 生成虚构试玩档案和模拟回信
npm run test:browser:annual -- ./local-output/annual-demo-XXXXXX  # 换成试玩目录
npm run test:acceptance   # V1 独立验收 19 项
npm run test:ai           # V2 独立端到端模拟（假传输，生成带“模拟传输测试报告”标记的报告）
npm run test:browser -- --reader ./local-output/reader --full ./local-output/full   # 可选的真实浏览器检查（V1）
npm run test:browser:ai -- --report <AI 报告目录> --archive <V1 档案目录>             # 可选的真实浏览器回链检查（V2）
npm run check:release     # 发布卫生检查（含 AI 报告/状态目录忽略规则）
```

- V2 测试只使用虚构数据、假密钥与注入式模拟传输；**没有调用任何真实或付费接口**。真实服务的兼容性、价格与输出质量未联调，详见 [docs/V2_VERIFICATION.md](docs/V2_VERIFICATION.md)。独立复验（P0/P1 共 12 项失败场景）的修复与回归见 [V2_REVIEW_HANDOFF.md](docs/V2_REVIEW_HANDOFF.md) 与 V2 验证记录。
- V2 报告浏览器检查需要 `playwright-core` 与 Chrome/Chromium/Edge，环境变量同上（`LCA_PLAYWRIGHT`、`LCA_CHROMIUM`）；未安装时退出码 2 记为跳过。

- [V1 契约测试](test/handoff.test.mjs) 已纳入 `npm test`，覆盖默认还原和本地分析。
- 真实浏览器检查需要本机可用的 `playwright-core` 与 Chrome/Chromium/Edge；本仓库**不把它列为运行依赖**。通过环境变量 `LCA_PLAYWRIGHT` 指向包含 `node_modules/playwright-core` 的目录（可选 `LCA_CHROMIUM` 指定浏览器可执行文件）。未安装时会以退出码 2 明确跳过，不会伪装通过。
- 本次实际执行的命令、退出状态、浏览器与系统版本、截图和未测项记录在 [docs/VERIFICATION.md](docs/VERIFICATION.md)。

正文校验会使用当前版本的渲染器，从原始导出只读重新生成预期页面并比对，允许 LF / CRLF 换行差异。代码、公式符号、任务状态、链接和新增文字都参与检查。请使用与生成档案兼容的工具、依赖、模板和原始导出。它验证本工具的转换结果，无法补回导出包中缺失的内容。

## 仓库结构与维护

```text
build-archive.mjs / verify-archive.mjs   V1 命令行入口（离线，不加载联网模块）
analyze-ai.mjs                           V2 AI 分析命令行入口（列表/预览/发送/恢复）
launcher.mjs / start-windows.cmd / start.sh   交互启动器
attachments.mjs  citation.mjs  dil-*.mjs  markdown-adapter.mjs   渲染与附件模块
archive-app.js  archive-client.js  *-shell.html  style-*.css    阅读界面
src/                                      输入加载、路径安全、模型、时间与 insights 纯函数
src/ai/                                   V2：选区与脱敏、URL/Key 绑定、适配器、校验、状态、证据、报告、流程
test/                                     Node 测试（含交接验收测试）
examples/demo-export/                     虚构演示导出（可用 npm run demo:generate 重新生成）
scripts/                                  演示生成、浏览器检查（V1/V2）、AI 端到端模拟、发布前检查
docs/                                     验证记录、发布清单、测试截图与 V2 开发说明
vendor/                                   本地第三方资源（KaTeX、Intelligent UI parser/scanner）及许可证
```

- **一个项目一个独立仓库**：本目录自身就是 Git 仓库根目录，不要把它放进一个更大的“项目集合”仓库，也不要在其中嵌套其他 `.git`。
- 真实导出、原图、报告和密钥都要留在仓库外。首页只展示经提供者确认可公开的真实界面截图，发布前须脱敏并按[发布清单](docs/RELEASE_CHECKLIST.md)复核。测试和问题复现继续使用虚构数据。
- 修改代码后：`npm test` → `npm run test:acceptance` → `npm run test:ai` → 按 README 命令重建演示 → `npm run test:browser` / `npm run test:browser:ai`（如可用）→ `npm run check:release` → 再提交。
- 版本状态：`package.json`、`package-lock.json` 与 `CHANGELOG.md` 统一为 `2.0.0`，当前标记为未正式发布；V1 报告格式与行为保持兼容。

## 已知限制

- 只面向 ChatGPT 风格导出（`conversations.json` / 分片 + 可选 `.dat` 附件），不支持 ZIP 直读，也不支持其他平台导出格式。
- 在线组件、地图、在线图片、部分交互图表无法离线完整还原；缺失或歧义附件只显示占位。
- 分类与观察完全基于中英文关键词规则，不是语义理解；长文本、反讽、其他语言和省略句容易落入“未确定”。
- 文件未做端到端加密；档案安全依赖你的本机磁盘与访问控制。
- V1 不含任何 AI 分析能力；V2 的 AI 分析是可选独立命令，需要用户自备兼容服务与 Key，未做真实服务在线联调。
- V2 只支持非流式 Chat Completions 与指定 JSON 结构；不兼容真实工具调用、流式输出、非文本内容或拒绝返回 JSON 的服务（成功响应中的 `refusal: null`、`tool_calls: null` 等空字段兼容）。token 与费用为本地估算，不是账单上限；模型输出可能出错，报告已标注为 AI 解读并保留局限与反例范围。
- 脱敏基于规则与正则，无法保证匿名；共享或敏感内容请先缩小选区或不发送。

## 许可证

本项目自有代码与文档以 [MIT License](LICENSE) 发布（版权人暂记为 `LocalChatArchive contributors`，发布前可由仓库所有者确认或调整）。随仓库与输出分发的第三方组件保留各自许可证，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与输出目录中的 `第三方许可.txt`。
