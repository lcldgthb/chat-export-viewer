const payload = JSON.parse(document.getElementById('chat-payload').textContent || '{}');
const mainRoot = document.getElementById('page-main');
const noticeEl = document.getElementById('notice');
let noticeTimer = 0;
function notify(text) {
  noticeEl.textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { noticeEl.textContent = ''; }, 3500);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const input = document.createElement('textarea');
    input.value = text;
    document.body.append(input);
    input.select();
    const copied = document.execCommand('copy');
    input.remove();
    if (!copied) { notify('浏览器未允许复制，请手动选择文字'); return; }
  }
  notify('已复制');
}

const mathConfig = {
  delimiters: [
    { left: '\\[', right: '\\]', display: true },
    { left: '\\(', right: '\\)', display: false },
  ],
  ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'svg', 'option'],
  throwOnError: false,
  strict: false,
  errorColor: '#6c6c6c',
};
function typeset(root) {
  if (!window.renderMathInElement) return;
  try { window.renderMathInElement(root, mathConfig); }
  catch (e) { console.warn('公式排版失败', e); }
}
function enhance(root) {
  root.querySelectorAll('svg.original-diagram').forEach(svg => {
    svg.tabIndex = 0;
    svg.setAttribute('aria-label', '放大原始聊天图示');
  });
}

const figureDialog = document.getElementById('figure-dialog');
const figureHost = document.getElementById('figure-host');
const figureTitle = document.getElementById('figure-title');
function openFigure(node, label) {
  figureHost.replaceChildren(node.cloneNode(true));
  if (figureTitle) figureTitle.textContent = label;
  figureDialog.showModal();
}

const instances = new Map();
function bindMessageEvents(inst) {
  const root = inst.root;
  const reportError = message => { notify('本地交互未完成：' + message); console.error(message); };
  root.addEventListener('click', event => {
    const button = event.target.closest('[data-click]');
    if (button && root.contains(button) && !button.disabled) {
      try { inst.renderer.dispatch(Number(button.dataset.click)); }
      catch (e) { reportError(e.message); }
    }
  });
  root.addEventListener('input', event => {
    const target = event.target;
    if (!target.matches || !target.matches('textarea[data-change], input[data-change]')) return;
    if (target.type === 'checkbox' || target.type === 'radio') return;
    const value = target.type === 'range' ? Number(target.value) : target.value;
    try { inst.renderer.dispatch(Number(target.dataset.change), value); }
    catch (e) { reportError(e.message); }
  });
  root.addEventListener('change', event => {
    const target = event.target;
    if (!target.matches || !target.matches('input[data-change]')) return;
    if (target.type !== 'checkbox' && target.type !== 'radio') return;
    try { inst.renderer.dispatch(Number(target.dataset.change), target.checked); }
    catch (e) { reportError(e.message); }
  });
  root.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target.closest('form[data-submit]');
    if (!form) return;
    try { inst.renderer.dispatch(Number(form.dataset.submit)); }
    catch (e) { reportError(e.message); }
  });
  root.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target;
    if (target.matches('[role="button"].ui-pressable')) {
      event.preventDefault();
      target.click();
    }
  });
}

function redrawInstance(inst) {
  inst.redrawQueued = false;
  const active = document.activeElement;
  const inside = active && inst.root.contains(active);
  const attribute = active?.hasAttribute('data-change') ? 'data-change' : active?.hasAttribute('data-click') ? 'data-click' : null;
  const focusKey = attribute && inside ? active.getAttribute(attribute) : null;
  const textEntry = inside && active && (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && ['text', 'search', 'number', 'email', 'url', 'password', 'tel'].includes(active.type)));
  const selection = textEntry ? [active.selectionStart, active.selectionEnd] : null;
  try {
    inst.root.innerHTML = inst.renderer.render().html;
    enhance(inst.root);
    typeset(inst.root);
    if (focusKey) {
      const next = inst.root.querySelector(`[${attribute}="${focusKey}"]`);
      if (next) {
        next.focus({ preventScroll: true });
        if (selection && typeof next.setSelectionRange === 'function' && (next.tagName === 'TEXTAREA' || (next.tagName === 'INPUT' && ['text', 'search', 'number', 'email', 'url', 'password', 'tel'].includes(next.type)))) {
          const length = String(next.value || '').length;
          next.setSelectionRange(Math.min(selection[0], length), Math.min(selection[1], length));
        }
      }
    }
  } catch (e) {
    notify('图示更新失败：' + e.message);
    console.error(e);
  }
}

function createInstance(entry) {
  const root = document.getElementById(entry.container);
  if (!root) return null;
  const imageMap = entry.resolveMap?.images || {};
  const linkMap = entry.resolveMap?.links || {};
  const markdownEngine = createMarkdown(window.marked, {
    codeCache: entry.codeCache || {},
    headingPrefix: entry.headingPrefix || '',
    highlight: text => escapeHTML(text),
    resolveImage(href, alt) {
      const src = imageMap[href];
      if (!src) return null;
      return `<img class="chat-image" src="${escapeHTML(src)}" alt="${escapeHTML(alt || '')}" loading="lazy">`;
    },
    resolveLink(href, bodyHTML) {
      const src = linkMap[href];
      if (!src) return null;
      return `<a class="ui-link" href="${escapeHTML(src)}" target="_blank" rel="noopener noreferrer">${bodyHTML}</a>`;
    },
  });
  const inst = { root, redrawQueued: false, renderer: null };
  inst.renderer = createDILRenderer(entry.compiled, {
    snapshot: entry.snapshot || {},
    markdown: markdownEngine.render,
    onStateChange() {
      if (!inst.redrawQueued) {
        inst.redrawQueued = true;
        queueMicrotask(() => redrawInstance(inst));
      }
    },
    onPrompt(text) {
      const output = document.getElementById('answer-export');
      if (output) output.value = text;
      document.getElementById('answers-dialog')?.showModal();
    },
  });
  bindMessageEvents(inst);
  // Populate handler ids in the same deterministic order as the server-rendered HTML.
  try { inst.renderer.render(); }
  catch (e) { console.warn('初始化交互上下文失败', e); }
  return inst;
}

for (const entry of payload.messages || []) {
  const inst = createInstance(entry);
  if (inst) instances.set(entry.container, inst);
}
// Static messages (plain Markdown without DIL state) are rendered server-side only;
// delegate code copying and media zoom on the whole page so they work everywhere.
mainRoot.addEventListener('click', event => {
  const copy = event.target.closest('[data-copy-code]');
  if (copy) {
    const code = copy.closest('.code-block')?.querySelector('code');
    if (code) copyText(code.textContent);
    return;
  }
  const svg = event.target.closest('svg.original-diagram');
  if (svg) { openFigure(svg, '原始图示'); return; }
  const img = event.target.closest('img.chat-image');
  if (img) openFigure(img, '图片');
});
mainRoot.addEventListener('keydown', event => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const target = event.target;
  if (target.matches('svg.original-diagram')) {
    event.preventDefault();
    target.click();
  }
});
enhance(mainRoot);

document.getElementById('restore').onclick = () => {
  for (const inst of instances.values()) inst.renderer.restore();
  notify('已恢复为导出时的状态');
};
document.getElementById('print').onclick = () => window.print();
document.querySelectorAll('[data-close]').forEach(button => {
  button.onclick = () => button.closest('dialog').close();
});
document.querySelectorAll('dialog').forEach(dialog => {
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
});
const copyAnswers = document.getElementById('copy-answers');
if (copyAnswers) copyAnswers.onclick = () => copyText(document.getElementById('answer-export').value);

function clearHighlights(root) {
  root.querySelectorAll('mark.search-hit').forEach(mark => {
    const parent = mark.parentNode;
    parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
    parent.normalize();
  });
}
function highlightQuery(root, query) {
  const terms = String(query || '').trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return 0;
  const escaped = terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(escaped.join('|'), 'gi');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('script,style,noscript,textarea,.katex,mark.search-hit')) return NodeFilter.FILTER_REJECT;
      return node.nodeValue && node.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  let count = 0;
  for (const node of nodes) {
    const text = node.nodeValue;
    regex.lastIndex = 0;
    if (!regex.test(text)) continue;
    regex.lastIndex = 0;
    const fragment = document.createDocumentFragment();
    let last = 0, match;
    while ((match = regex.exec(text))) {
      if (!match[0]) { regex.lastIndex++; continue; }
      if (match.index > last) fragment.appendChild(document.createTextNode(text.slice(last, match.index)));
      const mark = document.createElement('mark');
      mark.className = 'search-hit';
      mark.textContent = match[0];
      fragment.appendChild(mark);
      last = match.index + match[0].length;
      count++;
    }
    if (last < text.length) fragment.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(fragment, node);
  }
  return count;
}

function gotoMessage(targetId, query) {
  if (!targetId) return;
  clearHighlights(mainRoot);
  mainRoot.querySelectorAll('.search-focus').forEach(el => el.classList.remove('search-focus'));
  let target = document.getElementById(targetId);
  if (!target) return;
  // Heading ids sit inside a message section; focus that section for context.
  const section = target.closest('.assistant-message, .user-message, .branch-message');
  target.classList.add('search-focus');
  if (section && section !== target) section.classList.add('search-focus');
  if (query) highlightQuery(section || target, query);
  const firstHit = target.matches?.('mark.search-hit') ? target : target.querySelector?.('mark.search-hit');
  if (firstHit) firstHit.scrollIntoView({ block: 'center' });
  else target.scrollIntoView({ block: 'start' });
}

const params = new URLSearchParams(location.search);
const initialTarget = params.get('goto') || (location.hash ? decodeURIComponent(location.hash.slice(1)) : '');
const initialQuery = params.get('q') || '';

function boot() {
  typeset(mainRoot);
  if (initialTarget) {
    const run = () => gotoMessage(initialTarget, initialQuery);
    requestAnimationFrame(() => setTimeout(run, 30));
    if (document.fonts?.ready) document.fonts.ready.then(() => setTimeout(run, 10));
  }
}
boot();

window.addEventListener('message', event => {
  const data = event.data;
  if (!data || typeof data !== 'object' || data.type !== 'archive:goto') return;
  gotoMessage(String(data.target || ''), String(data.query || ''));
});
window.addEventListener('hashchange', () => {
  if (location.hash) gotoMessage(decodeURIComponent(location.hash.slice(1)), '');
});
