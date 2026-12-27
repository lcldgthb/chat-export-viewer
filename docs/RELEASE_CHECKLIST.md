# 发布前清单

项目展示名为 **LocalChatArchive**，仓库为 [GitHub](https://github.com/lcldgthb/chat-export-viewer) 与 [Gitee](https://gitee.com/wealthy-forest-li/chat-export-viewer)，本地分别配置 `origin` 与 `gitee`。维护者接受现有提交邮箱公开，保留提交历史。推送与发布须由维护者执行或明确授权。

## v3.0.1 补丁发布范围（2026-12-27）

- 审查 `v3.0.0` 之后的横版海报、可选分享字段和阅读控制改动，连同样式、隐私说明与浏览器回归一起发布；保留 `v3.0.0` 的提交与标签。
- `package.json`、锁文件、更新日志和标签统一为 `3.0.1` / `v3.0.1`。升级须使用原始导出生成到新输出目录。
- 只发布标签对应源码包，不上传本地报告、测试截图、AI 状态、密钥或其他本地附件。当前树及待推送历史须通过发布检查。
- 审查和实测结果见 [v3.0.1 验证记录](V3_0_1_VERIFICATION.md)。两个远端的 `main` 与 `v3.0.1` 应指向同一提交，Release 为正式版。

## V3 首次发布范围（2026-12-27）

- 首次发布版本号为 `3.0.0`，历史版本标签为 `v3.0.0`。
- 包含年度功能源码、测试、虚构示例、使用和验证文档、第三方许可，以及从虚构年报重新生成的 16 张 V3 展示图。中英文 README 以最新年度报告封面开场，保留 V1/V2 历史展示。
- 排除 `node_modules/`、`local-output/`、私人聊天导出、生成档案与完整年度报告、AI 私有状态、密钥、日志及临时文件。检查当前树和待推送历史；`.gitignore` 不会移除已跟踪文件。
- 本次实际复验结果见 [V3 验证记录](V3_VERIFICATION.md#2026-12-27-发布前复验)。真实 API 服务仍未联调。

## 本次发布前核对

- [ ] 核对仓库可见性、描述、topics、版本号和 [MIT 许可证](../LICENSE)署名。
- [ ] 对照实际代码检查中英文 README。未实现功能标为规划，模拟接口验收和真实服务联调分别记录。
- [ ] 只将当前实际完成的验证计入本次结果。下面的 V1 记录可作回归基线。

## 首页截图与真实案例

1. V1 沿用原有虚构数据截图。V2 选首页加五张数据图，首页按提供者要求保留原貌，六张数据图均改写名称、时间标签和分布，日历图仅保留备用。注明数据图为脱敏示例，不能宣称其数值为真实个人统计。报告排版与公开版可能不同。
2. 按提供者指定范围处理隐私。数据图直接编辑原 SVG 的文本、数值和对应图形，保留布局与配色，避免只改数字而保留真实分布。不得把改写数值当成真实结果，不调用生成式图片工具。
3. 导出扁平化 PNG，清除 EXIF、文本、缩略图等附加信息，使用中性文件名。重新打开最终文件，放大复核，必要时在本机 OCR 辅助检查。`check:release` 不检查图片像素，不能替代人工复核。
4. 仅将提供者授权展示的成品放进 `docs/showcase/`。V1 首屏沿用阅读器全景，V2 图库限六张。两份 README 写明首页与脱敏示例的数据差异，并核对说明与实际图片。
5. `docs/screenshots/` 继续用于 V1 展示与历史验证，`examples/demo-export/` 用于测试与复现。V2 成品和处理记录放在 `docs/showcase/`，自动化截图不得覆盖。复查暂存文件、相对链接及桌面和窄屏效果。

## V1 已完成的本地验证

- [x] 原项目目录只读、未被改写：父仓库 `main @ d1572db`，`codex/chat-export-tools` 无变更。
- [x] 新仓库独立初始化：无父仓库、无嵌套 `.git`、无来源仓库历史。`check-release.mjs` 已允许正常远程（如 CI 检出的 `origin`），仅作报告并提示疑似凭据。
- [x] 白名单源码逐项审查：无私人路径、真实对话 ID、真实导出、旧报告或密钥。
- [x] 仅提交虚构示例 `examples/demo-export/`；真实输出目录 `local-output/` 在 `.gitignore` 中且未被跟踪。
- [x] `npm test`：49 项全部通过，含新增的 5 组正文一致性、只读校验和远程凭据脱敏回归；`npm run test:acceptance` 独立验收 19 项通过。
- [x] 从 `git archive HEAD` 导出的干净目录按 README 安装、测试、两种模式构建与校验全部通过。
- [x] 真实浏览器检查（Chrome 159 无头，离线上下文）：38 项通过，0 外部请求、0 控制台错误、0 未捕获异常。
- [x] `node scripts/check-release.mjs`：`passed: true`（无密钥/私人标识/来源路径/禁止路径/嵌套仓库；允许并报告正常远程，已用临时仓库验证带 `origin` 仍通过）。
- [x] 历史浏览器测试截图仅来自虚构数据，PNG 无文本/EXIF 元数据。
- [x] 第三方许可证与字体声明随仓库与输出分发（含补充的 KaTeX 字体 OFL 1.1）。
- [x] 本地 CI 工作流 `.github/workflows/ci.yml`：只读权限、仅虚构数据、不需要仓库密钥，包含独立验收与 Node.js 20/22/24 矩阵。实际运行结果按提交单独核对。

## 推送前人工复核（每次提交/推送前）

```bash
git status --short
git ls-files
git diff --cached
git log --stat
node scripts/check-release.mjs
npm test
npm run test:acceptance
```

- [ ] 确认 `git ls-files` 中没有 `local-output/`、`node_modules/`、真实 `conversations*.json`、`*.dat`（`examples/demo-export/` 除外）、`insights/`、AI 运行状态、未脱敏图片或其他私人文件。
- [ ] 确认 `.gitignore` 不能保护已经提交的文件：如曾误提交，先处理提交历史再推送（不要只删文件后继续推送）。
- [ ] 确认 README 中的仓库地址/作者信息（如有）与实际仓库一致。
- [ ] 确认 GitHub 仓库已启用私密漏洞报告（Security → Private vulnerability reporting），并按 `SECURITY.md` 处理反馈。
- [ ] 维护者推送后，在 [GitHub Actions](https://github.com/lcldgthb/chat-export-viewer/actions) 核对对应提交的 Node 20/22/24 结果并记录。

## V2 额外检查

- [x] 按 [V2 开发说明](V2_HANDOFF.md)本地验证默认零请求、地址与密钥绑定、发送确认、预算、恢复和离线证据回链：`npm test` 65 项、`npm run test:ai` 16 项、V2 离线浏览器回链 10 项、`npm run check:release` 通过；记录见 [V2 验证记录](V2_VERIFICATION.md)。
- [ ] 如进行真实服务联调，记录授权范围、费用限制和实际结果，隐藏地址中的私人标识、密钥和请求正文。未联调时明确标注。
