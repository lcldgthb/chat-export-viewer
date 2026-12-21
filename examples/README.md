# 虚构演示导出（examples/demo-export）

本目录中的所有对话、标题、附件、数字和时间都是为演示 LocalChatArchive 而**虚构**的，不来自任何真实用户或真实聊天记录。可运行 `npm run demo:generate` 重新生成（`scripts/generate-demo-export.mjs`，确定性输出）。

## 目录内容

| 文件 | 说明 |
|---|---|
| `export_manifest.json` | 清单，声明 `conversations.json` 由两个分片组成 |
| `conversations-000.json` | 分片 0：`demo-math`（极限、导数与概率） |
| `conversations-001.json` | 分片 1：`demo-algo`（C++ 互斥锁与线程同步）、`demo-life`（英语学习、写作与生活安排） |
| `conversation_asset_file_names.json` | `.dat` 文件 ID 到原始文件名的映射 |
| `library_files.json` | 附件归属会话与消息的元数据（用于 `sandbox:` 链接匹配） |
| `file-demo-diagram.dat` | 96×64 渐变 PNG（由脚本生成，无元数据块），原文件名 `demo-diagram.png` |
| `file-demo-notes.dat` | 虚构线程笔记 Markdown，原文件名 `thread-notes.md` |
| `file-demo-draft.dat` | 虚构求职邮件草稿 Markdown，原文件名 `draft.md` |

演示还故意包含：一条不在导出中的元数据附件（`file-demo-missing`）、一个缺失的 sandbox 图片、一个远程图片引用、一个在线 `AsyncImage` 组件、一个静态 `LearningQuiz`、一个可本地操作的 DIL 卡片、一个折叠分支消息、一个“只要结论、不要解释原理”的相反请求，以及跨 13 天、10 个活跃日的 15 条独立用户发言。

## 预期结果（`--timezone Asia/Shanghai`）

- 3 段对话，15 条独立用户发言，15 条助手主线消息，1 条分支用户发言；无跨会话副本；无无效时间。
- 观察窗口 2026-11-02 ~ 2026-11-14：13 天，活跃 10 天，最长连续活跃 5 天。
- 领域：编程与工程 5、数学 5、其他课程 2、写作 1、生活事务 1、未确定 1；目的：理解原理 4、排错 2、练习 2、核验 2、制作 1、规划 2、未确定 2。
- 观察：追问原理 / 要求验证 / 比较方案满足“多段对话 + 多个日期”；索要练习 2 次但集中在同一天，按规则不称为多日出现；主动复习与自述尝试各 1 次（证据不足）。
