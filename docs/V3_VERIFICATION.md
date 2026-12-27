# V3 年度故事验证记录

在 Windows、Node.js 24.15.0、npm 11.12.1 和本机 Chrome 159 无头模式下执行。浏览器通过 Playwright 驱动。仅使用项目的虚构数据和模拟传输。

| 检查 | 结果 |
|---|---|
| `npm test` | 88 项通过。覆盖原阅读器、本地分析、AI 处理，以及跨年和闰日、缺失时间、去重、回链、私密文本转义、篡改、取消、排除、恢复与错误响应等 |
| `npm run test:acceptance` | 19 项通过 |
| `npm run test:ai` | 16 项模拟传输检查通过 |
| 阅读器和常规 AI 报告浏览器检查 | 38 项和 10 项通过，未发现外部请求或页面错误 |
| `npm run demo:annual` 与 `--require-annual` | 7 段对话、857 条用户消息，2024 / 2025 / 2026 年分别为 205 / 306 / 346 条，核对 24 处证据。最近一年活跃 138 天，连续 16 天 |
| 年度浏览器检查 | 五个主题各跑 21 个章节，视口 1366 × 820、390 × 844、320 × 640。另在 1366 × 666 和 390 × 844 检查六个新增章节的浅色背景、原作立绘尺寸和面部遮挡。检查六维图与碎片点选、收藏柜、减少动态效果、导航、宽度、年份切换、猜题、目录、翻页、播放开关、原话回链、隐私切换、模拟回信载入和隐藏。未发现外部请求、控制台或页面错误 |
| 导出检查 | 五套海报均为 1080 × 1920。逐份打开独立网页、翻页，检查示例私密标记与链接未进入公开文件，并核对可选字段和角色署名 |
| 年度 AI | 预览从 346 条当年发言中选出 12 条。模拟服务完成一轮回信，验证引用、发送确认与单独输出。未调用真实 API |
| 较大输入 | 复制虚构数据并区分标识，105 段对话、25,710 条主线消息。生成与年度复核通过，零警告 |

## 复现年度检查

安装依赖后，在项目根目录运行以下命令。将 `annual-demo-XXXXXX` 换成终端显示的试玩目录。真实浏览器检查需要已安装的 `playwright-core` 与 Chrome 或 Chromium。可通过 `LCA_PLAYWRIGHT` 指向含 `node_modules/playwright-core` 的目录，`LCA_CHROMIUM` 指向浏览器可执行文件。

```bash
npm run demo:annual
node verify-archive.mjs --source ./local-output/annual-demo-XXXXXX/fiction --output ./local-output/annual-demo-XXXXXX/archive --require-annual
node analyze-ai.mjs --source ./local-output/annual-demo-XXXXXX/fiction --archive ./local-output/annual-demo-XXXXXX/archive --annual-year 2026 --preview
npm run test:browser:annual -- ./local-output/annual-demo-XXXXXX
```

浏览器脚本仅接受符合预期的虚构试玩数据，会在试玩目录的 `checks/` 下写出截图与分享示例。私人档案请只运行构建和校验命令。

## 2026-12-27 发布前复验

- 在 Node.js 24.15.0、npm 11.12.1、Chrome 159 与 Playwright-core 1.66.1 下重新运行：88 项测试、19 项独立验收和 16 项 AI 模拟检查全部通过。
- 重新生成三年虚构试玩，并以 `--require-annual` 从源数据复核：7 段对话、857 条用户消息、3 个年度、24 处年度证据，零错误、零警告。
- 年度浏览器脚本完整跑通五套主题、每套 21 章及桌面与两种窄屏，检查分享下载、隐私切换、证据回链和模拟回信；零外部请求、零页面或控制台错误。
- `check:release` 检查通过；另检查自两个远端共同基线以来的全部待推送文件版本，未发现禁止路径或扫描规则匹配。扫描不替代图片内容与素材授权的人工判断。
- 重新生成全部 16 张 V3 WebP 展示图，中英文 README 顶部使用最新 21 章封面。只提交源码、测试、虚构示例、文档与公开展示素材；依赖、个人导出、完整生成报告、AI 状态、密钥与测试临时产物保持忽略。

## 验证限制

没有使用真实聊天记录或付费服务，未验证真实模型回复质量、价格、提供商兼容性、实体手机触摸体验、Safari、Firefox、macOS 或 Linux。分类与分词依赖本地规则和运行环境，不能由徽章推断性格或学习成果。公开文件检查覆盖已列字段与虚构样例，实际分享前仍应自行查看内容。
