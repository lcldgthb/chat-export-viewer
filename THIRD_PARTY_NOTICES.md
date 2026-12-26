# Third-Party Notices

LocalChatArchive 的原创代码与文档以 MIT License 发布（见 `LICENSE`）。下列第三方组件随仓库或生成的离线档案一起分发，各自保留原许可证与版权声明。本项目与 OpenAI、ChatGPT、KaTeX、highlight.js、marked、Acorn、Intelligent UI 等项目的作者均无隶属或背书关系；产品名称仅用于说明数据来源与兼容性。

## V3 年鉴与 GPT 白龙娘

- 非官方 GPT 白龙娘的角色设计与原立绘署名 **ZipZipPipe**。原作见 [《AI娘化》第四张](https://www.pixiv.net/artworks/148186519)。[上游图录](https://github.com/shuaizenge/ai-girls/blob/main/catalog.json) 说明了图片来源，[AI Girls Atlas 素材清单](https://github.com/HABAI182/ai-girls-atlas/blob/main/THIRD_PARTY_NOTICES.md) 记录了文件和校验值。
- 使用的[原图存档](https://github.com/HABAI182/ai-girls-atlas/blob/main/assets/zipzippipe/gpt/normal-zipzippipe-pixiv-148186519-p03.jpg) 为 3072 × 5504 的 JPEG，SHA-256 为 `c47948cd25efcf7ad4a5179288c8452445d57d6dfc379fb27ab6e809a6970157`。`src/annual/original.webp` 和 `guide.webp` 只做了等比缩放和 WebP 编码，页面用 CSS 控制头像和构图。
- 上游将[作者说明](https://www.bilibili.com/video/BV1bARXBYEZz/)记为开放分享与再创作。未独立核实统一标准许可证或完整商用范围。角色与立绘保留原作者的使用条件，项目代码的 MIT 许可不涵盖这些素材。
- 「文字成书」「凌晨来信」「持续对话」中的小插画来自项目维护者提供的 `dragon-annual-assets/05-generated-overlays`，分别对应 `chibi-04-reading-book.png`、`chibi-07-sleeping-moon.png`、`chibi-09-conversation.png`。参考 ZipZipPipe 的角色和 ApprenTice 的 Q 版形象创作的 AI 辅助同人插画，仅转换为 WebP，沿用原素材的权利约定。
- 「白龙来信」的递信、观星和读书插画（`dragon.webp`、`atlas.webp`、`journal.webp`）由本项目使用图像生成工具参照角色设定制作，属非官方同人作品。放映厅、奇幻冒险、数据宇宙三套场景同样使用图像生成工具为本项目制作。没有引入其他项目的模型、代码、音乐或在线视频。

## 运行依赖（npm）

| 组件 | 版本 | 许可证 | 来源 | 用途 |
|---|---|---|---|---|
| [marked](https://github.com/markedjs/marked) | 18.4.2 | MIT | npm 包 | 把 Markdown 渲染为 HTML；构建时把 `marked.umd.js` 复制到输出目录的 `vendor/` |
| [highlight.js](https://github.com/highlightjs/highlight.js) | 11.13.0 | BSD-3-Clause | npm 包 | 代码块语法高亮；构建时使用其 `lib/common` 与 `styles/github.min.css` |
| [acorn](https://github.com/acornjs/acorn) | 8.19.2 | MIT | npm 包 | 解析导出交互组件中的受限 JavaScript 表达式（仅构建时使用，不随输出分发） |

三者均通过 `npm ci --ignore-scripts --no-audit --no-fund` 按 `package-lock.json` 安装，未修改源码。许可证全文见各自 npm 包内的 `LICENSE` 文件；构建生成的 `第三方许可.txt` 会同时收录这些文本。

## 随仓库分发的本地资源

### KaTeX（数学公式）

- 来源：<https://github.com/KaTeX/KaTeX>（`vendor/katex/`，包含 `katex.min.js`、`auto-render.min.js`、`katex.min.css`、`fonts/*.woff2` 与 `LICENSE`）。
- KaTeX 代码与样式：MIT License，Copyright (c) 2013-2020 Khan Academy and other contributors，全文见 `vendor/katex/LICENSE`。
- KaTeX 字体（`vendor/katex/fonts/*.woff2`，共 20 个文件）：**SIL Open Font License 1.1**，Copyright (c) 2009-2010 Design Science, Inc. 与 Copyright (c) 2014-2018 Khan Academy，保留字体名 `KaTeX_*`。原 npm 分发包未附带独立的字体许可文件，本项目按 KaTeX 上游 `src/fonts` 的声明补充了 `vendor/katex/fonts/OFL.txt`；字体文件本身未作修改。

### Intelligent UI parser / scanner（导出的交互组件解析）

- 来源：<https://github.com/Disdjj/intelligent-ui-demo>（`vendor/intelligent-ui/parser.cjs`、`scanner.cjs`、`LICENSE`）。
- 许可证：MIT License，Copyright (c) 2026 DJJ，全文见 `vendor/intelligent-ui/LICENSE`。
- 本地改动：旧项目把两个文件作为 ES 模块使用；公开版保留 `.cjs` 扩展名，`parser.cjs` 内部对 `scanner.cjs` 的引用相应改为 CommonJS `require`，其余解析逻辑未改。渲染器、求值器与安全白名单为本项目自有代码。

## 生成的离线档案

`build-archive.mjs` 会把 `marked.umd.js`、KaTeX（含字体与许可证）以及上述许可证文本复制到输出目录的 `vendor/` 与 `第三方许可.txt`，使离线档案可以脱离源码目录独立阅读。输出目录同时包含用户自己的聊天内容，不应提交到公开仓库。

## 仅作设计参考、未引入代码的项目

以下公开项目只在设计阶段参考了思路，没有复制代码或资源：

- <https://github.com/Gusarovv/chatgpt-export-viewer>（分片导出与离线浏览思路）
- <https://github.com/dodge1218/promptlens>（本地提问模式分析思路）
- <https://github.com/alsi-lawr/chatgpt-analysis>（确定性计算与证据分离思路）
