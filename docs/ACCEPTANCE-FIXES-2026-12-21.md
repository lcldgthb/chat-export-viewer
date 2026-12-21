# 三类问题修复与本地复验（2026-12-21）

本次在本地基线 `15a833f` 上修复独立验收发现的三类问题，保留历史失败记录和独立验收脚本，并把关键案例纳入常规测试。**本次修复通过下表所列的本地验收。** 没有创建远程仓库、配置远程或推送到 GitHub。

## 实现与回归

| 问题 | 修复 | 保留的验证 |
|---|---|---|
| 引用式链接、任务清单和 `cxx` 代码围栏导致正常构建失败 | 移除字母数字投影与 Markdown 原文字符比较。复用现有渲染器，从原始导出按相同时区只读生成预期页面，逐页完整比较，归一化 LF / CRLF 换行 | 用户与助手角色均覆盖引用式链接、任务列表、代码别名、行内代码、公式、表格、引用和字面占位符 |
| 运算符、比较符变化及助手追加内容被漏检 | 比较保留所有文字、符号、HTML 属性和附加内容，不再使用子序列近似。没有依赖档案内自报的正文摘要 | 主线、分支、代码运算符、比较符、追加文字、任务状态及链接目标变更均须被拒绝，源消息符号改变也能识别 |
| 远程 URL 中的凭据出现在结果 JSON | 形成结果对象之前统一处理 URL，移除用户信息、查询参数和片段。解析失败的地址使用遮盖回退，普通地址与 scp 风格 SSH 地址正常保留 | 检查完整 stdout 与 stderr，覆盖普通 HTTPS、SSH、用户信息、查询参数、片段和畸形 URL |

渲染器支持逐页回调，不需要在内存中保存第二份完整档案。附件解析器新增只读模式，校验时只确定资源身份、路径和内容校验值，不创建目录或复制文件。新增测试比对校验前后的文件清单、内容、大小和修改时间，确认源目录与输出目录均未被改写。

关键回归位于 [test/content-integrity.test.mjs](../test/content-integrity.test.mjs)，共 5 组。原有 [19 项独立验收](../scripts/acceptance-review.mjs) 保留，可通过 `npm run test:acceptance` 单独运行。CI 配置加入该命令和 Node.js 24 矩阵，尚未在线触发。

## 本地实测结果

使用本次拟提交文件在新目录安装锁定依赖，所有数据均为项目虚构示例或临时生成的虚构案例。

| 项目 | 结果 |
|---|---|
| 环境 | Windows、Node.js 24.15.0、Chrome 159 无头模式 |
| 干净安装 | `npm ci --ignore-scripts --no-audit --no-fund` 成功，无新增运行依赖 |
| 常规测试 | `npm test` 共 49 项，全部通过 |
| 独立验收 | `npm run test:acceptance` 共 19 项，全部通过，退出码 0 |
| 默认还原 | 新建输出目录构建及校验通过，不生成个人报告 |
| 可选本地分析 | 构建与 `--require-analysis` 校验通过 |
| 浏览器 | 38 项检查通过，外部请求、控制台错误和页面异常均为 0 |
| 页面保持 | 新旧两种模式共 6 个演示对话页逐字节一致 |
| 规模冒烟 | 600 段虚构对话、3600 条主线消息，附本地分析的构建与发布前自检通过 |
| 中文路径 | 从含中文的干净项目目录运行测试、构建与校验通过 |
| Windows CMD 入口 | 默认回车只还原，主动输入 `y` 生成分析报告，两种方式均成功 |
| 发布检查 | 当前仓库及普通远程测试通过，整份测试输出不含虚构凭据 |
| 原五项问题 | 回归测试继续通过，含可信节点去重、引文来源和模板字段检查 |

虚构演示的实际规模为 3 段对话、30 条主线消息、1 条分支消息、15 条独立用户发言。缺失附件与 sandbox 引用是样例专门设置的降级情形，均在原位显示占位并记录，渲染错误为 0。

## 运行和边界

在仓库根目录运行，两个输出目录均须尚不存在。

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run test:acceptance
node build-archive.mjs --source ./examples/demo-export --output ./local-output/check-reader
node verify-archive.mjs --source ./examples/demo-export --output ./local-output/check-reader
node build-archive.mjs --source ./examples/demo-export --output ./local-output/check-full --analysis --timezone Asia/Shanghai
node verify-archive.mjs --source ./examples/demo-export --output ./local-output/check-full --require-analysis
```

内容校验以当前兼容的渲染器、依赖、模板和原始附件为依据，只读重新渲染。它可以发现档案页面与本工具预期输出的差异，不能补回原导出缺失的资源，也不等于证明与官方界面逐像素相同。浏览器中已经运行的交互状态不属于静态源页面比对对象。更换工具版本或手工编辑生成页面后，校验可能报告差异，应保留原档案并在新目录重新生成。

本次没有读取真实私人导出，也没有在 Linux/macOS 真机、Firefox/Safari 或 GitHub Actions 上执行验收。Node.js 20/22 的在线 CI 结果仍待以后获得发布授权后确认。Windows CMD 使用管道输入验证，并非桌面双击自动化。仅完成本地提交，发布授权范围保持不变。
