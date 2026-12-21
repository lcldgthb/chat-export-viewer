import { escapeHTML } from './dil-render.mjs';

export const headingID = text => 'section-' + String(text).normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

const LANG_ALIASES = {
  'c++': 'cpp', cxx: 'cpp', cc: 'cpp', 'c#': 'csharp', cs: 'csharp', sh: 'bash', shell: 'bash', zsh: 'bash',
  js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', md: 'markdown', html: 'xml',
  htm: 'xml', txt: 'text', plaintext: 'text', yml: 'yaml', jsonc: 'json', make: 'makefile', cmake: 'cmake', ps1: 'powershell',
};

export function createMarkdown(markedLibrary, options = {}) {
  const cache = options.codeCache || Object.create(null);
  const renderer = new markedLibrary.Renderer();
  renderer.html = ({ text }) => escapeHTML(text);
  renderer.code = ({ text, lang }) => {
    const rawLang = (lang || 'text').split(/\s/)[0].toLowerCase();
    const language = LANG_ALIASES[rawLang] || rawLang || 'text';
    const key = 'code:' + language + ':' + text;
    if (!Object.hasOwn(cache, key)) {
      const body = options.highlight ? options.highlight(text, language) : escapeHTML(text);
      cache[key] = `<div class="code-block"><div class="code-bar"><span>${escapeHTML(language)}</span><button type="button" data-copy-code>复制代码</button></div><pre><code class="hljs language-${escapeHTML(language)}">${body}</code></pre></div>`;
    }
    return cache[key];
  };
  renderer.heading = function ({ tokens, depth, text }) {
    const id = (options.headingPrefix || '') + headingID(text);
    return `<h${depth} id="${escapeHTML(id)}">${this.parser.parseInline(tokens)}</h${depth}>`;
  };
  renderer.link = function ({ href, tokens }) {
    const body = this.parser.parseInline(tokens);
    if (options.resolveLink) {
      const resolved = options.resolveLink(href, body);
      if (resolved != null) return resolved;
    }
    return /^(?:https?:|mailto:|#)/i.test(href) ? `<a href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">${body}</a>` : body;
  };
  renderer.image = ({ href, text, title }) => {
    if (options.resolveImage) {
      const resolved = options.resolveImage(href, text, title);
      if (resolved != null) return resolved;
    }
    const localImage = options.images?.[href];
    if (localImage && /^data:image\/(?:png|jpeg|webp|gif);base64,/.test(localImage)) return `<img class="chat-image" src="${localImage}" alt="${escapeHTML(text)}" loading="lazy">`;
    return `<span class="missing-media">图片未包含在本地导出中：${escapeHTML(text || href)}</span>`;
  };
  const engine = new markedLibrary.Marked({ renderer, gfm: true, breaks: false, async: false });
  return { cache, render: (s, inline = false) => inline ? engine.parseInline(s) : engine.parse(s) };
}
