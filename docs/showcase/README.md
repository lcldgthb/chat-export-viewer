# 展示素材来源与复现

## V3 年度报告（2026-12-27）

`v3-*.webp` 均由当前版本的 `npm run demo:annual` 虚构试玩生成，未读取私人导出或真实 AI 服务。试玩包含 2024—2026 三年、7 段对话和 857 条用户发言，默认年份为 2026，年报共 21 章。中英文 README 顶部使用当前封面，并展示最新六个互动数据章节。

先运行 `npm run demo:annual`，再按 [V3 验证记录](../V3_VERIFICATION.md)配置浏览器并运行 `npm run test:browser:annual -- ./local-output/annual-demo-XXXXXX`。浏览器在试玩目录的 `checks/` 中生成 PNG；公开截图仅转换为 WebP，保留页面原貌，不拼接、不改写页面统计。完整试玩、分享网页、模拟 AI 报告与浏览器产物继续保留在被忽略的 `local-output/` 中。

| 公开文件 | 浏览器截图 |
|---|---|
| `v3-cover.webp` / `v3-calendar.webp` | `original-1366-0.png` / `original-1366-3.png` |
| `v3-reading.webp` / `v3-depth.webp` | `stage-1366-15.png` / `stage-1366-16.png` |
| `v3-clock.webp` / `v3-fragments.webp` | `stage-1366-17.png` / `stage-1366-18.png` |
| `v3-radar.webp` / `v3-gallery.webp` | `stage-1366-19.png` / `stage-1366-20.png` |
| `v3-letter.webp` / `v3-stars.webp` | `dragon-1366-7.png` / `dragon-1366-8.png` |
| `v3-mobile.webp` / `v3-poster.webp` | `original-390-0.png` / `original.png`（1080 × 1920 分享海报） |
| `v3-cinema.webp` / `v3-quest.webp` / `v3-orbit.webp` | `cinema-1366-7.png` / `quest-1366-3.png` / `orbit-1366-8.png` |
| `v3-reply.webp` | `ai-letter.png`（模拟回信） |

插画署名、来源和使用范围见[第三方声明](../../THIRD_PARTY_NOTICES.md)。截图不证明真实模型联调或私人数据分析结果。

## V1 / V2 历史素材

V1 沿用 ../screenshots/ 下原有三张虚构数据截图。V2 在提供者的七份素材中选择首页、主题分布、使用目的、每日趋势、阶段主题和小时分布，共六张。日历已处理，留作备用，不在 README 展示。

## 本轮处理

- v2-report-overview.png 按提供者明确要求恢复为原始首页，保持文字、头像、日期及数值原貌。该图片获准公开。
- 六张数据图均直接编辑原 SVG 的节点，不使用生成式图片模型。保留尺寸、图表类型、坐标布局与配色。
- 重写类别名称、时间标签及全部数据分布，同步调整柱长、折线、数值、百分比和热力颜色。时间轴改为相对阶段。去除原 SVG 的隐藏提示文字。
- 图上明确标注“脱敏示例”。使用独立的展示数据，总量 2400，主题、用途、阶段、每日和时段之间保持计数关系。它们不表示提供者真实活动，与首页原始统计没有对应关系。
- PNG 为扁平化成品，不含文本或 EXIF 元数据。提供的源文件不作修改。
- 案例排版可能与当前公开版默认输出不同。图片不能证明某一家真实 API 已经联调通过。

V2 展示整理时，旧版本中保留真实分布的数据图未进入公开 Git 历史；当时仅处理尚未推送的展示提交，处理前已创建并验证本地 Git bundle 备份。V3 在现有历史上新增提交。
