(function () {
  const catalog = window.CHAT_CATALOG || { stats: {}, conversations: [] };
  const conversations = catalog.conversations || [];
  const byId = new Map(conversations.map(c => [c.id, c]));
  const searchInput = document.getElementById('search-input');
  const sidebarContent = document.getElementById('sidebar-content');
  const searchMeta = document.getElementById('search-meta');
  const tocPanel = document.getElementById('toc-panel');
  const tocNav = document.getElementById('toc');
  const frame = document.getElementById('chat-frame');
  const mobileMenu = document.getElementById('mobile-menu');
  let selectedId = null;
  let currentQuery = '';
  let searchData = null;
  let searchLoading = null;
  let currentHits = [];
  let debounceTimer = 0;

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }
  function escapeRegExp(value) { return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function formatDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function roleLabel(role) { return role === 'user' ? '提问' : role === 'assistant' ? '回答' : '其他分支'; }
  function shortId(id) { return String(id).slice(0, 8); }

  function loadSearchIndex() {
    if (searchData) return Promise.resolve(searchData);
    if (searchLoading) return searchLoading;
    searchLoading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'search-text.js';
      script.onload = () => {
        searchData = window.CHAT_SEARCH || [];
        searchMeta.textContent = `全文索引 ${searchData.length.toLocaleString()} 条消息`;
        resolve(searchData);
      };
      script.onerror = () => { searchMeta.textContent = '全文索引加载失败'; reject(new Error('load failed')); };
      document.head.appendChild(script);
    });
    return searchLoading;
  }

  function chatItemHTML(conv) {
    const active = conv.id === selectedId ? ' active' : '';
    const date = formatDate(conv.updated);
    const badges = `${conv.messages} 条${conv.branches ? ` · 分支 ${conv.branches}` : ''}`;
    return `<button type="button" class="chat-item${active}" data-chat="${escapeHTML(conv.id)}"${conv.id === selectedId ? ' aria-current="true"' : ''}>
      <span class="chat-title">${escapeHTML(conv.title || '未命名对话')}</span>
      <span class="chat-meta">${escapeHTML(date)} · ${escapeHTML(badges)} · ID ${escapeHTML(shortId(conv.id))}</span>
    </button>`;
  }

  function renderChatList() {
    searchMeta.textContent = `${conversations.length} 段对话`;
    sidebarContent.innerHTML = `<div class="section-label">全部对话（按更新时间排序）</div>` + conversations.map(chatItemHTML).join('');
  }

  function renderToc(conv) {
    if (!conv || !conv.headings || !conv.headings.length || currentQuery) {
      tocPanel.hidden = true;
      tocNav.innerHTML = '';
      return;
    }
    tocPanel.hidden = false;
    tocPanel.open = true;
    tocNav.innerHTML = conv.headings.map(h =>
      `<a href="#" data-toc="${escapeHTML(h.id)}" class="toc-link depth-${h.depth}">${escapeHTML(h.title)}</a>`
    ).join('');
  }

  function updateActiveChatItem() {
    sidebarContent.querySelectorAll('.chat-item').forEach(el => {
      const on = el.dataset.chat === selectedId;
      el.classList.toggle('active', on);
      if (on) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current');
    });
  }

  function pageUrl(conv, opts) {
    const params = new URLSearchParams();
    if (opts && opts.goto) params.set('goto', opts.goto);
    if (opts && opts.query) params.set('q', opts.query);
    const qs = params.toString();
    const page = conv.page || `pages/${encodeURIComponent(conv.id)}.html`;
    return page + (qs ? '?' + qs : '') + (opts && opts.goto ? '#' + encodeURIComponent(opts.goto) : '');
  }

  function selectConversation(conv, opts = {}) {
    if (!conv) return;
    const changed = selectedId !== conv.id;
    selectedId = conv.id;
    if (changed) {
      frame.src = pageUrl(conv, opts);
      renderToc(conv);
      updateActiveChatItem();
    } else if (opts.goto) {
      if (frame.contentWindow) frame.contentWindow.postMessage({ type: 'archive:goto', target: opts.goto, query: opts.query || '' }, '*');
    } else if (changed === false && frame.src === 'about:blank') {
      frame.src = pageUrl(conv, opts);
    }
    document.body.classList.remove('sidebar-open');
    if (mobileMenu) mobileMenu.setAttribute('aria-expanded', 'false');
  }

  function snippetHTML(text, terms) {
    const lower = text.toLowerCase();
    let first = -1;
    for (const term of terms) {
      const at = lower.indexOf(term);
      if (at >= 0 && (first < 0 || at < first)) first = at;
    }
    if (first < 0) first = 0;
    const start = Math.max(0, first - 42);
    const end = Math.min(text.length, first + 118);
    const slice = text.slice(start, end);
    const regex = new RegExp('(' + terms.map(escapeRegExp).join('|') + ')', 'gi');
    let out = '', last = 0, match;
    while ((match = regex.exec(slice))) {
      if (!match[0]) { regex.lastIndex++; continue; }
      if (match.index > last) out += escapeHTML(slice.slice(last, match.index));
      out += `<mark>${escapeHTML(match[0])}</mark>`;
      last = match.index + match[0].length;
    }
    if (last < slice.length) out += escapeHTML(slice.slice(last));
    return (start > 0 ? '…' : '') + out + (end < text.length ? '…' : '');
  }

  function bindSidebarActions() {
    sidebarContent.querySelectorAll('[data-chat]').forEach(el => {
      el.addEventListener('click', () => {
        const conv = byId.get(el.dataset.chat);
        if (!conv) return;
        if (el.dataset.goto) selectConversation(conv, { goto: el.dataset.goto, query: el.dataset.query || '' });
        else selectConversation(conv, {});
      });
    });
  }

  function runSearch() {
    const raw = searchInput.value;
    const query = raw.trim();
    currentQuery = query;
    if (!query) { renderChatList(); bindSidebarActions(); renderToc(byId.get(selectedId)); return; }
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const titleHits = conversations.filter(c => {
      const title = String(c.title || '').toLowerCase();
      return terms.every(t => title.includes(t));
    });
    let html = `<div class="section-label">标题匹配（${titleHits.length}）</div>`;
    html += titleHits.length ? titleHits.slice(0, 60).map(chatItemHTML).join('') : '<p class="empty-hint">没有标题匹配的对话。</p>';
    if (!searchData) {
      html += `<div class="section-label">全文搜索</div><p class="empty-hint">正在加载全文索引…</p>`;
      sidebarContent.innerHTML = html;
      bindSidebarActions();
      renderToc(null);
      searchMeta.textContent = '正在加载全文索引…';
      loadSearchIndex().then(() => { if (currentQuery === query) runSearch(); }).catch(() => {});
      return;
    }
    const hits = [];
    let total = 0;
    for (const entry of searchData) {
      const text = entry.t.toLowerCase();
      let ok = true;
      for (const t of terms) { if (!text.includes(t)) { ok = false; break; } }
      if (!ok) continue;
      total++;
      if (hits.length < 150) hits.push(entry);
    }
    currentHits = hits;
    searchMeta.textContent = `全文匹配 ${total} 条消息` + (total > hits.length ? `（显示前 ${hits.length} 条）` : '');
    html += `<div class="section-label">正文匹配（${total} 条消息${total > hits.length ? `，显示前 ${hits.length} 条` : ''}）</div>`;
    if (!hits.length) html += '<p class="empty-hint">正文中没有找到匹配内容。可换用更短的关键词，或检查空格分词。</p>';
    html += hits.map(entry => {
      const conv = conversations[entry.c];
      if (!conv) return '';
      return `<button type="button" class="search-result" data-chat="${escapeHTML(conv.id)}" data-goto="${escapeHTML(entry.m)}" data-query="${escapeHTML(query)}">
        <span class="result-head"><span class="result-title">${escapeHTML(conv.title)}</span><span class="result-role role-${escapeHTML(entry.r)}">${escapeHTML(roleLabel(entry.r))}</span></span>
        <span class="result-meta">${escapeHTML(formatDate(conv.updated))} · ID ${escapeHTML(shortId(conv.id))}</span>
        <span class="result-snippet">${snippetHTML(entry.t, terms)}</span>
      </button>`;
    }).join('');
    sidebarContent.innerHTML = html;
    bindSidebarActions();
    renderToc(null);
  }

  searchInput.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => { runSearch(); }, searchData ? 90 : 0);
  });
  searchInput.addEventListener('focus', () => { if (!searchData && !searchLoading) loadSearchIndex().catch(() => {}); });
  searchInput.addEventListener('keydown', event => { if (event.key === 'Escape') { searchInput.value = ''; runSearch(); } });
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault(); searchInput.focus(); searchInput.select();
    }
  });

  tocNav.addEventListener('click', event => {
    const link = event.target.closest('[data-toc]');
    if (!link) return;
    event.preventDefault();
    const conv = byId.get(selectedId);
    if (conv) {
      if (frame.contentWindow) frame.contentWindow.postMessage({ type: 'archive:goto', target: link.dataset.toc, query: '' }, '*');
    }
  });

  if (mobileMenu) {
    mobileMenu.addEventListener('click', () => {
      const open = document.body.classList.toggle('sidebar-open');
      mobileMenu.setAttribute('aria-expanded', String(open));
    });
  }
  document.addEventListener('click', event => {
    if (document.body.classList.contains('sidebar-open') && !event.target.closest('#sidebar') && !event.target.closest('#mobile-menu')) {
      document.body.classList.remove('sidebar-open');
      if (mobileMenu) mobileMenu.setAttribute('aria-expanded', 'false');
    }
  });

  const foot = document.getElementById('sidebar-foot');
  if (foot && catalog.stats) {
    const s = catalog.stats;
    foot.textContent = `${s.conversations || conversations.length} 段对话 · ${(s.mainMessages && s.mainMessages.total ? s.mainMessages.total : '')} 条主线消息 · 完全离线`;
  }

  // Initial state: allow ?chat=<id>&goto=<msg>&q=<kw>; otherwise open the most recently updated conversation.
  const params = new URLSearchParams(location.search);
  const requested = params.get('chat');
  const first = (requested && byId.get(requested)) || conversations[0];
  if (first) {
    selectedId = first.id;
    frame.src = pageUrl(first, { goto: params.get('goto') || '', query: params.get('q') || '' });
    renderToc(first);
  }
  renderChatList();
  bindSidebarActions();
})();
