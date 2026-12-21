用户最新确认：仓库为 https://github.com/lcldgthb/chat-export-viewer ，已配置 origin，接受现有提交邮箱公开。保留历史，首次推送由用户手动执行。下方尚未更新的早期准备状态以本条确认为准。

# 发布前清单（尚未发布）

当前状态：**仅本地 Git 仓库**（分支 `main`），没有配置任何远程、没有推送、没有 Release 或 Pages。以下各项中，已完成的打勾并附证据；需要仓库所有者决定的事项单独列出。

## 需要你决定的事项

- [ ] **仓库名**：暂定 `LocalChatArchive`（`package.json` 名称 `local-chat-archive`）。
- [ ] **归属**：使用个人账号还是组织；仓库描述与 topics。
- [ ] **许可证与署名**：`LICENSE` 暂为 MIT，版权人写作 `LocalChatArchive contributors`；是否改为你的名字 / ID。
- [ ] **提交作者信息**：当前本地提交作者为仓库所有者本机 Git 配置中的姓名与个人邮箱（`git log --format="%an <%ae>"` 可查看）。若不想公开该邮箱，请在首次推送前决定处理方式（例如新建仓库后以 GitHub noreply 身份重新提交，或自行重写历史）。按交接要求，本次没有改写既有提交历史。
- [ ] **可见性**：Public / Private。
- [ ] **是否授权推送**：本次未创建远程仓库、未推送；需要你明确授权后再执行 `git remote add origin … && git push -u origin main`。

## 已完成并验证

- [x] 原项目目录只读、未被改写：父仓库 `main @ d1572db`，`codex/chat-export-tools` 无变更。
- [x] 新仓库独立初始化：无父仓库、无嵌套 `.git`、无来源仓库历史；当前未配置远程。`check-release.mjs` 已允许正常远程（如 CI 检出的 `origin`），仅作报告并提示疑似凭据。
- [x] 白名单源码逐项审查：无私人路径、真实对话 ID、真实导出、旧报告或密钥。
- [x] 仅提交虚构示例 `examples/demo-export/`；真实输出目录 `local-output/` 在 `.gitignore` 中且未被跟踪。
- [x] `npm test`：49 项全部通过，含新增的 5 组正文一致性、只读校验和远程凭据脱敏回归；`npm run test:acceptance` 独立验收 19 项通过。
- [x] 从 `git archive HEAD` 导出的干净目录按 README 安装、测试、两种模式构建与校验全部通过。
- [x] 真实浏览器检查（Chrome 159 无头，离线上下文）：38 项通过，0 外部请求、0 控制台错误、0 未捕获异常。
- [x] `node scripts/check-release.mjs`：`passed: true`（无密钥/私人标识/来源路径/禁止路径/嵌套仓库；允许并报告正常远程，已用临时仓库验证带 `origin` 仍通过）。
- [x] 截图仅来自虚构演示，PNG 无文本/EXIF 元数据。
- [x] 第三方许可证与字体声明随仓库与输出分发（含补充的 KaTeX 字体 OFL 1.1）。
- [x] 本地 CI 工作流 `.github/workflows/ci.yml`：只读权限、仅虚构数据、不需要仓库密钥，包含独立验收与 Node.js 20/22/24 矩阵，尚未在线执行。

## 推送前人工复核（每次提交/推送前）

```bash
git status --short
git ls-files
git diff --cached
git log --stat
node scripts/check-release.mjs
npm test
```

- [ ] 确认 `git ls-files` 中没有 `local-output/`、`node_modules/`、真实 `conversations*.json`、`*.dat`（`examples/demo-export/` 除外）、`insights/`、截图以外的个人文件。
- [ ] 确认 `.gitignore` 不能保护已经提交的文件：如曾误提交，先处理提交历史再推送（不要只删文件后继续推送）。
- [ ] 确认 README 中的仓库地址/作者信息（如有）与实际仓库一致。
- [ ] 确认 GitHub 仓库已启用私密漏洞报告（Security → Private vulnerability reporting），并按 `SECURITY.md` 处理反馈。
- [ ] 获得推送授权后观察 GitHub Actions 结果（Node 20/22/24 矩阵），把实际结果补充到 `docs/VERIFICATION.md`。

## 明确未做

- 没有创建 GitHub 远程仓库、没有推送、没有 Release、没有 GitHub Pages、没有在线触发 CI。
- 没有实施第二版（V2）任何内容：没有 AI 接口、模型 SDK、密钥表单、费用估算或外发逻辑。
