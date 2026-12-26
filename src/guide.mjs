import fs from 'node:fs';

// Keep the illustration self-contained. No remote requests or inline style attributes.
const art = fs.readFileSync(new URL('./annual/guide.webp', import.meta.url), 'base64');
export const guide = `<span class="guide" title="非官方 GPT 白龙娘 · 立绘 ZipZipPipe"><img src="data:image/webp;base64,${art}" alt="GPT 白龙娘 · ZipZipPipe"></span>`;
export const guideCss = `
.guide{display:block;float:left;flex:none;width:58px;height:58px;margin:2px 14px 0 0;border-radius:50%;overflow:hidden;background:#f2efff;box-shadow:0 0 0 1px #8d78b24a}
.guide img{display:block;width:240%;max-width:none;height:auto;margin:-11% 0 0 -66%;mix-blend-mode:multiply}
.brand .guide{width:36px;height:36px;margin:0}
@media(max-width:540px){.guide{width:44px;height:44px}.brand small{display:none}}
`;
export const artNotice = `非官方 GPT 白龙娘 · 立绘及角色设计 ZipZipPipe《AI娘化》
https://www.pixiv.net/artworks/148186519
https://www.bilibili.com/video/BV1bARXBYEZz/
转存来源 https://github.com/HABAI182/ai-girls-atlas/blob/main/THIRD_PARTY_NOTICES.md
立绘等比缩放并转码。白龙来信为 AI 辅助同人插画。角色与立绘保留原作者的使用条件，不适用项目代码许可证。`;
