# LocalChatArchive V2 验证记录（进行中）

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
