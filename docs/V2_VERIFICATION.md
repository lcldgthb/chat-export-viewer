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

## 阶段 B：服务接入（适配器、密钥绑定、响应校验）

- 新增：`src/ai/adapter.mjs`（唯一网络模块：非流式 Chat Completions、HTTPS、`redirect:'error'`、超时、响应字节上限、拒绝截断/工具调用/拒答/无效结构、`usage` 解析）、`src/ai/validate.mjs`（批次与综合结果的字段白名单/枚举/引用覆盖/长度/禁用断言校验，只返回预定义原因码）。
- 测试：`test/ai-adapter.test.mjs` 6 项通过，覆盖交接用例 4、6 与用例 9 的响应校验部分：URL 规范化（端口/子路径/尾部斜杠/不自动补 `/v1`/拒绝完整接口路径/HTTP/用户信息/查询/片段/歧义路径/内嵌密钥）、`LOCALCHAT_KEY_FOR` 精确绑定与不回退其他密钥变量、两种限额字段只发一个、假传输捕获适配器构造的精确请求（URL、方法、头、体）、401/403/429/5xx/超时/网络错误/超大响应/截断/工具调用/拒答、假密钥不出现在错误与结果对象中。
- `npm test`：59 项通过（V1 49 + AI 10）。此时 `--send`/`--resume` 仍为占位错误；阶段 C 完成预算预扣、状态恢复与报告后开放发送入口。
