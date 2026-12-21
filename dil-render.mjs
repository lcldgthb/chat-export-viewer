import { createEvaluator } from './dil-evaluator.mjs';

export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const svgTags = new Set(['svg', 'g', 'rect', 'line', 'path', 'text', 'tspan', 'circle', 'ellipse', 'polygon', 'polyline', 'defs', 'marker', 'use', 'title']);
const svgKeepCamel = new Set(['viewBox', 'markerWidth', 'markerHeight', 'refX', 'refY', 'preserveAspectRatio', 'patternUnits', 'gradientUnits', 'markerUnits']);
const svgAttrs = new Set([
  'viewBox', 'width', 'height', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'rx', 'ry', 'd', 'fill', 'stroke', 'color', 'opacity',
  'fill-opacity', 'stroke-opacity', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin',
  'font-size', 'font-weight', 'font-family', 'font-style', 'text-anchor', 'dominant-baseline', 'letter-spacing', 'text-decoration',
  'cx', 'cy', 'r', 'points', 'transform', 'id', 'xmlns', 'markerWidth', 'markerHeight', 'refX', 'refY', 'orient', 'marker-end',
  'marker-start', 'clip-path', 'clip-rule', 'fill-rule', 'preserve-whitespace', 'vector-effect', 'style',
]);
const palette = {
  default: 'var(--ink)', secondary: 'var(--muted)', success: '#15803d', warning: '#b45309', danger: '#dc2626',
  error: '#dc2626', info: '#2563eb', subtle: 'var(--line)', surface: '#ffffff', 'surface-secondary': '#f4f5f7',
  'surface-tertiary': '#edf0f4', white: '#ffffff',
};
const color = value => {
  if (value == null || value === '') return 'var(--ink)';
  const s = String(value);
  if (palette[s]) return palette[s];
  if (/^#[\da-f]{3,8}$/i.test(s) || /^rgba?\([\d.,\s%]+\)$/i.test(s) || /^var\(--[\w-]+\)$/.test(s)) return s;
  return 'var(--ink)';
};
const length = value => {
  if (typeof value === 'number' && Number.isFinite(value)) return `${Math.max(0, Math.min(2000, value))}px`;
  if (typeof value === 'string' && /^[\d.]+(?:px|%|em|rem|vw|vh)$/.test(value.trim())) return value.trim();
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim())) return `${value.trim()}px`;
  return null;
};
const unit = value => `${Math.max(0, Math.min(20, Number(value) || 0)) * 4}px`;
const radiusValue = value => ({ xs: 4, sm: 6, md: 8, lg: 12, xl: 16, '2xl': 20, full: 999 })[value] ?? length(value) ?? (Number.isFinite(Number(value)) ? `${Math.max(0, Number(value))}px` : '8px');
const alignValue = v => ({ start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', baseline: 'baseline', between: 'space-between', around: 'space-around' })[v] || (typeof v === 'string' && /^[\w -]+$/.test(v) ? v : null);
const attrVal = v => Array.isArray(v) ? v.join(' ') : v == null || v === false ? null : typeof v === 'object' ? JSON.stringify(v) : v;

const icons = {
  'arrow-down': 'M12 4v16m-6-6 6 6 6-6', 'arrow-up': 'M12 20V4m-6 6 6-6 6 6', 'arrow-right': 'M4 12h16m-6-6 6 6-6 6', 'arrow-left': 'M20 12H4m6-6-6 6 6 6',
  'chevron-right': 'm9 5 7 7-7 7', 'chevron-left': 'm15 5-7 7 7 7', 'chevron-down': 'm5 9 7 7 7-7', 'chevron-up': 'm5 15 7-7 7 7',
  'chevrons-up-down': 'm7 9 5-5 5 5m-10 6 5 5 5-5', 'arrow-down-up': 'm7 4 0 16m-4-4 4 4 4-4m6-12 4 4-4 4',
  'arrow-up-down': 'm8 4 4 4m-4-4v16m-4-4 4 4 4-4m6-12v16m-4-4 4 4 4-4m-4-16-4 4',
  'arrow-left-right': 'M4 12h16m-4-4 4 4-4 4M8 8l-4 4 4 4', 'rotate-ccw': 'M3 10a9 9 0 1 1 1 8M3 4v6h6',
  'refresh-cw': 'M3 12a9 9 0 0 1 15-6l3 3m0-6v6h-6M21 12a9 9 0 0 1-15 6l-3-3m0 6v-6h6',
  'external-link': 'M14 4h6v6m0-6-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  'lock': 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z', 'lock-open': 'M7 11V7a5 5 0 0 1 9-3M5 11h14v10H5z', 'key': 'M14 7a5 5 0 1 0-4 8l-7 7m4-4 3 3m0-6 3 3', 'key-round': 'M15 7a5 5 0 1 0-4.6 7L4 20.4V22h3v-2h2v-2h2l1-1',
  'cpu': 'M6 6h12v12H6zM9 9h6v6H9zM9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4',
  'check': 'm5 12 5 5L20 7', 'check-circle': 'M21 11.1V12a9 9 0 1 1-5.3-8.2M9 11l3 3L22 4', 'check-circle-filled': 'M21 11.1V12a9 9 0 1 1-5.3-8.2M9 11l3 3L22 4',
  'circle-check': 'M22 11.1V12a10 10 0 1 1-5.9-9.1M9 11l3 3L22 4', 'x-circle': 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM15 9l-6 6m0-6 6 6',
  'circle-x': 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM15 9l-6 6m0-6 6 6',
  'alert-circle': 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 8v5m0 3h.01', 'circle-alert': 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 8v5m0 3h.01',
  'alert-triangle': 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4m0 4h.01',
  'folder': 'M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7l-2-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z', 'folder-open': 'M6 14l1.5-5h13L19 14M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7l-2-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z',
  'file': 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6', 'file-text': 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8m-8 4h8m-8-8h2',
  'file-code': 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6m-9 4-2 2 2 2m5-4 2 2-2 2', 'file-pdf': 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 15h6m-6 3h4',
  'file-check': 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6m-9 7 2 2 4-4',
  'monitor': 'M3 4h18v12H3zM8 21h8m-4-5v5', 'laptop': 'M4 5h16v11H4zM2 19h20', 'server': 'M3 4h18v6H3zM3 14h18v6H3zM7 7h.01M7 17h.01',
  'copy': 'M9 9h11v11H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1', 'terminal': 'm4 17 6-6-6-6m8 14h8',
  'calendar-check': 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm4 11 2 2 4-4',
  'book-open': 'M2 4h7a3 3 0 0 1 3 3v14a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v14a2 2 0 0 1 2-2h8z', 'book-marked': 'M10 2H4a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h6m4-22h6a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2h-6V2zm4 0v7l2-1 2 1',
  'github': 'M9 19c-5 1.5-5-2.5-7-3m14 6v-3.9a3.4 3.4 0 0 0-1-2.6c3-.3 6.2-1.5 6.2-6.7A5.2 5.2 0 0 0 19.8 5a4.9 4.9 0 0 0-.1-3.6s-1.1-.3-3.6 1.4a12.4 12.4 0 0 0-6.4 0C7.2 1.1 6.1 1.4 6.1 1.4A4.9 4.9 0 0 0 6 5a5.2 5.2 0 0 0-1.4 3.6c0 5.2 3.2 6.4 6.2 6.7a3.4 3.4 0 0 0-1 2.6V22',
  'code': 'm16 18 6-6-6-6M8 6l-6 6 6 6', 'clock': 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  'circle': 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'search': 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3', 'plus': 'M12 5v14M5 12h14', 'minus': 'M5 12h14',
  'globe': 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z',
  'database': 'M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  'user': 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  'users': 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  'layers': 'm12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5', 'network': 'M9 2h6v6H9zM2 16h6v6H2zM16 16h6v6h-6zM12 8v4m0 0H5v4m7-4h7v4',
  'settings': 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  'shield-check': 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4', 'zap': 'm13 2-9 12h7l-1 8 9-12h-7z',
  'cloud': 'M18 10a5 5 0 0 0-10-1A4 4 0 0 0 6 17h12a4 4 0 0 0 0-8z', 'image': 'M3 5h18v14H3zM8.5 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 19',
  'images': 'M14 4h7v7M3 10V4h7M21 14v6h-7M10 20H3v-6M14 10l7-7M3 21l7-7',
  'git-branch': 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  'workflow': 'M3 3h6v6H3zM15 15h6v6h-6zM6 9v6h9', 'bot': 'M12 8V4m-6 4h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zm3 4h.01M15 12h.01M8 18h8',
  'brain': 'M9.5 2A4.5 4.5 0 0 0 5 6.5a4 4 0 0 0-1 7.9V16a4 4 0 0 0 4 4h1V2zM14.5 2A4.5 4.5 0 0 1 19 6.5a4 4 0 0 1 1 7.9V16a4 4 0 0 1-4 4h-1V2z',
  'target': 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  'battery-low': 'M3 8h16v8H3zM21 11v2M6 11v2', 'battery-medium': 'M3 8h16v8H3zM21 11v2M6 11v2m3-2v2', 'battery-full': 'M3 8h16v8H3zM21 11v2M6 11v2m3-2v2m3-2v2m3-2v2',
  'download': 'M12 3v12m-4-4 4 4 4-4M4 19h16', 'eye-off': 'm3 3 18 18M10.6 5.1A9 9 0 0 1 21 12a17 17 0 0 1-2.6 3.4M6.3 6.3A17 17 0 0 0 3 12a9 9 0 0 0 14.7 3.3',
  'graduation-cap': 'm22 9-10-5L2 9l10 5 10-5zM6 11v5c3 2 9 2 12 0v-5M22 9v6', 'palette': 'M12 2a10 10 0 0 0 0 20 2 2 0 0 0 1.5-3.3 1.5 1.5 0 0 1 1.3-2.4H17a5 5 0 0 0 5-5c0-5-4.5-9.3-10-9.3zM7.5 10.5h.01M10 6.5h.01M14 6.5h.01M17.5 10.5h.01',
  'scale': 'M12 3v18M5 21h14M7 7l-4 8h8zM17 7l-4 8h8zM7 7h10', 'trophy': 'M8 21h8m-4-4v4M6 4h12v6a6 6 0 0 1-12 0zM6 6H3v2a3 3 0 0 0 3 3m12-5h3v2a3 3 0 0 1-3 3',
  'lightbulb': 'M9 18h6m-5 3h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z', 'moon': 'M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z',
  'map-pin': 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 1 1 16 0zM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  'book-open-text': 'M2 4h7a3 3 0 0 1 3 3v14a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v14a2 2 0 0 1 2-2h8zM6 9h2m-2 4h2m8-4h2m-2 4h2',
  'clipboard-check': 'M9 2h6v4H9zM9 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3m-6 11 2 2 4-4',
  'message-square-text': 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM8 8h8m-8 4h5',
  'file-image': 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6m-9 7a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm7 2-3-3-5 5',
  'file-ms-word': 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13l1.5 6L12 14l2.5 5L16 13',
  'file-zip': 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M10 4h2m-2 3h2m-2 3h2m-2 3h2',
  'openai-logo-regular': 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 5v10m-5-7.5 10 5m0-5-10 5',
};

export function createDILRenderer(compiled, options) {
  const state = { ...(options.snapshot || {}) };
  const evaluator = createEvaluator({ onPrompt: options.onPrompt });
  let handlers = [], widgetCount = 0, uidCounter = 0;
  const radioStack = [];
  const evaluate = (node, scope) => evaluator.evaluate(node, scope);
  const postTokens = compiled.postTokens || [];
  const restorePost = html => postTokens.length ? html.replace(/\uE000P(\d+)\uE001/g, (_, i) => {
    const token = postTokens[Number(i)];
    return token.kind === 'math' ? escapeHTML(token.value) : token.value;
  }) : html;
  const markdown = (s, inline) => restorePost(options.markdown(s, inline));
  const dedent = text => {
    const lines = String(text).split('\n');
    let min = Infinity;
    for (const line of lines) {
      if (!line.trim()) continue;
      const lead = /^[ \t]*/.exec(line)[0].length;
      if (lead < min) min = lead;
    }
    if (!Number.isFinite(min) || min === 0) return text;
    return lines.map(line => line.trim() ? line.slice(min) : '').join('\n');
  };
  const needsBlock = text => /(^|\n)[ \t]*(?:`{3,}|~{3,}|#{1,6}[ \t]|[-*+][ \t]+|\d+\.[ \t]+|>[ \t]?|\|)/.test(text)
    || /\n[ \t]*\n/.test(text)
    || /(^|\n)[ \t]*(?:---|\*\*\*)[ \t]*($|\n)/.test(text);
  const renderText = (buffer, inline) => {
    if (inline === true) return markdown(buffer, true);
    const dedented = dedent(buffer);
    if (inline === 'auto' && !needsBlock(dedented)) return markdown(buffer, true);
    return markdown(dedented.trim(), false);
  };
  function applyStatement(statement, scope) {
    if (!statement.states.length) { evaluator.execute(statement.program, scope); return; }
    for (const item of statement.states) {
      if (!Object.hasOwn(state, item.value)) state[item.value] = evaluate(item.initial, scope);
      scope[item.value] = state[item.value];
      scope[item.setter] = evaluator.callable(([next]) => {
        state[item.value] = next?.localCallable ? evaluator.invoke(next, [state[item.value]]) : next;
        options.onStateChange?.();
      });
    }
  }
  function context() {
    const scope = Object.create(evaluator.builtins);
    for (const statement of compiled.statements) applyStatement(statement, scope);
    return scope;
  }
  function registerHandler(fn, event, fixed) {
    const id = handlers.push({ fn, event, fixed }) - 1;
    return ` data-${event === 'click' ? 'click' : event === 'submit' ? 'submit' : 'change'}="${id}"`;
  }
  function applyBoxStyles(styles, p, isRow) {
    if (p.gap !== undefined) styles.push(`gap:${unit(p.gap)}`);
    if (p.padding !== undefined) styles.push(`padding:${unit(p.padding)}`);
    if (p.radius) styles.push(`border-radius:${radiusValue(p.radius)}`);
    if (p.border) {
      if (typeof p.border === 'object') {
        const w = Math.min(5, Number(p.border.size) || 1);
        styles.push(`border:${w}px solid ${color(p.border.color || 'subtle')}`);
      } else styles.push(`border:1px solid ${color(typeof p.border === 'string' ? p.border : 'subtle')}`);
    }
    if (p.height !== undefined && length(p.height)) styles.push(`height:${length(p.height)};min-height:${length(p.height)}`);
    if (p.minHeight !== undefined && length(p.minHeight)) styles.push(`min-height:${length(p.minHeight)}`);
    if (p.width !== undefined && length(p.width)) styles.push(`width:${length(p.width)}`);
    if (p.minWidth !== undefined && length(p.minWidth)) styles.push(`min-width:${length(p.minWidth)}`);
    if (p.size !== undefined && length(p.size)) styles.push(`width:${length(p.size)};height:${length(p.size)}`);
    if (p.background) styles.push(`background:${color(p.background)}`);
    if (p.color) styles.push(`color:${color(p.color)}`);
    if (p.flex !== undefined) styles.push(`flex:${Number(p.flex) === 1 ? '1 1 0%' : typeof p.flex === 'number' ? String(p.flex) : p.flex}`);
    if (p.clip) styles.push('overflow:hidden');
    if (p.wrap) styles.push('flex-wrap:wrap');
    if (p.align && alignValue(p.align)) styles.push(isRow ? `align-items:${alignValue(p.align)}` : `align-items:${alignValue(p.align)}`);
    if (p.justify && alignValue(p.justify)) styles.push(`justify-content:${alignValue(p.justify)}`);
    if (p.direction) styles.push(`flex-direction:${p.direction === 'row' ? 'row' : 'column'}`);
  }
  function nodesHTML(nodes, scope, svg = false, inline = false, depth = 0) {
    let out = '', buffer = '';
    const flush = () => { if (buffer) out += svg ? escapeHTML(buffer) : renderText(buffer, inline); buffer = ''; };
    for (const node of nodes) {
      if (node.type === 'text') { buffer += node.value; continue; }
      if (node.type === 'expr') { buffer += String(evaluate(node.expression, scope) ?? ''); continue; }
      if (node.type === 'stmt') { flush(); applyStatement(node, scope); continue; }
      flush();
      if (node.type === 'each') {
        const list = evaluate(node.list, scope);
        if (!Array.isArray(list) || list.length > 1000) throw Error(`不支持的图示列表：${Array.isArray(list) ? '长度' + list.length : typeof list + ' ' + String(JSON.stringify(list))?.slice(0, 60)} [source=${node.source || ''}]`);
        list.forEach((item, i) => { const local = Object.create(scope); local[node.names[0]] = item; if (node.names[1]) local[node.names[1]] = i; out += nodesHTML(node.body, local, svg, inline, depth); });
      } else if (node.type === 'if') {
        const branch = node.branches.find(b => b.condition === null || evaluate(b.condition, scope));
        if (branch) out += nodesHTML(branch.body, scope, svg, inline, depth);
      } else if (node.type === 'element') out += elementHTML(node, scope, svg, depth);
      else throw Error(`未支持的显示节点：${node.type}`);
    }
    flush(); return out;
  }
  function svgElementHTML(node, p, scope, depth) {
    if (!svgTags.has(node.name)) throw Error(`未支持的 SVG 元素：${node.name}`);
    let attrs = '';
    for (const [raw, value] of Object.entries(p)) {
      const name = svgKeepCamel.has(raw) ? raw : raw.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
      if (!svgAttrs.has(name)) continue;
      const v = attrVal(value);
      if (v != null) attrs += ` ${name}="${escapeHTML(v)}"`;
    }
    if (node.name === 'svg') attrs += ' class="original-diagram" role="img" aria-label="原始聊天中的示意图"';
    return `<${node.name}${attrs}>${nodesHTML(node.children, scope, true, true, depth + 1)}</${node.name}>`;
  }
  function iconHTML(p) {
    const d = icons[p.name];
    const cls = 'ui-icon' + (p.inline ? ' ui-icon-inline' : '');
    const size = p.size && !['md'].includes(p.size) ? ` size-${escapeHTML(p.size)}` : '';
    const stroke = escapeHTML(color(p.color || 'default'));
    if (!d) return `<span class="${cls} ui-icon-generic${size}" style="color:${stroke}" aria-hidden="true" data-icon="${escapeHTML(p.name || '')}"></span>`;
    return `<svg class="${cls}${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-icon="${escapeHTML(p.name || '')}"><path d="${d}"></path></svg>`;
  }
  function renderUnsupportedCard(name, p, detail) {
    const desc = detail || Object.entries(p).filter(([k]) => !['children'].includes(k)).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('；');
    return `<div class="ui-unsupported" data-component="${escapeHTML(name)}"><strong>在线组件：${escapeHTML(name)}</strong><span>该组件依赖在线服务，离线页面仅保留可读信息。</span>${desc ? `<small>${escapeHTML(desc).slice(0, 600)}</small>` : ''}</div>`;
  }
  function elementHTML(node, scope, inSVG, depth) {
    const p = Object.create(null);
    for (const a of node.attrs) p[a.name] = a.expression ? evaluate(a.value, scope) : a.value;
    const isSVG = inSVG || node.name === 'svg';
    if (isSVG) return svgElementHTML(node, p, scope, depth);
    const name = node.name;
    if (name === 'icon') return iconHTML(p);
    // ---- container / text primitives ----
    const containerTags = new Set(['card', 'box', 'row', 'grid', 'grid-item', 'spacer', 'col', 'form', 'pressable', 'list', 'list-item', 'table', 'table-row', 'table-cell', 'WritingBlock']);
    const allowed = new Set([...containerTags, 'text', 'caption', 'badge', 'title', 'button', 'textarea', 'label', 'input', 'radio-group', 'radio', 'checkbox', 'slider', 'segmented-control', 'divider', 'math', 'Cite', 'FileCite', 'Link', 'Entity', 'MemoryCite', 'AsyncImage', 'AsyncImageGroup', 'favicon', 'Chart', 'LearningQuiz', 'LearningViz', 'DisplayAutomation', 'MapWidgetV2', 'CodeBlock']);
    if (!allowed.has(name)) throw Error(`未支持的组件：${name}`);
    if (depth === 0 && name !== 'spacer') { widgetCount++; }
    const wrapTop = cls => (depth === 0 ? `${cls} original-widget` : cls);
    switch (name) {
      case 'WritingBlock': {
        const attrs = `${p.id ? ` data-writing-id="${escapeHTML(p.id)}"` : ''}${p.variant ? ` data-variant="${escapeHTML(p.variant)}"` : ''}`;
        return `<div class="ui-writing-block${depth === 0 ? ' original-widget' : ''}"${attrs}>${nodesHTML(node.children, scope, false, false, depth + 1)}</div>`;
      }
      case 'text': case 'title': case 'caption': case 'badge': {
        const tag = 'span';
        const classes = [wrapTop(name === 'label' ? 'ui-label' : 'ui-' + name)];
        if (p.size) classes.push('size-' + (['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl'].includes(p.size) ? p.size : 'md'));
        if (name === 'badge' && p.color) classes.push('color-' + p.color);
        const styles = [];
        if (p.color) styles.push(`color:${color(p.color)}`);
        if (p.background) styles.push(`background:${color(p.background)}`);
        if (p.weight === 'medium' || p.weight === 'semibold' || p.weight === 'bold') styles.push(`font-weight:${p.weight === 'medium' ? 500 : 600}`);
        if (p.fontWeight) styles.push(`font-weight:${Number(p.fontWeight) || p.fontWeight}`);
        if (p.textAlign && alignValue(p.textAlign)) styles.push(`text-align:${alignValue(p.textAlign)}`);
        if (p.tabularNums) styles.push('font-variant-numeric:tabular-nums');
        if (p.lineThrough) styles.push('text-decoration:line-through');
        if (name === 'badge' && p.color) classes.pop();
        const body = name === 'badge' ? nodesHTML(node.children, scope, false, true, depth + 1) : nodesHTML(node.children, scope, false, true, depth + 1);
        return `<${tag} class="${classes.join(' ')}"${styles.length ? ` style="${escapeHTML(styles.join(';'))}"` : ''}>${body}</${tag}>`;
      }
      case 'divider': {
        const c = p.color === 'subtle' || !p.color ? ' subtle' : '';
        return `<div class="ui-divider${c}" role="separator"></div>`;
      }
      case 'spacer': return `<span class="ui-spacer"></span>`;
      case 'grid': {
        const cols = Array.isArray(p.columns) ? p.columns.length : Math.max(1, Math.min(6, Number(p.columns) || 2));
        const styles = [`--columns:${cols}`];
        if (p.gap !== undefined) styles.push(`gap:${unit(p.gap)}`);
        return `<div class="${wrapTop('ui-grid')}" style="${escapeHTML(styles.join(';'))}">${nodesHTML(node.children, scope, false, 'auto', depth + 1)}</div>`;
      }
      case 'grid-item': {
        const styles = [];
        if (p.background) styles.push(`background:${color(p.background)}`);
        if (p.radius) styles.push(`border-radius:${radiusValue(p.radius)}`);
        if (p.padding !== undefined) styles.push(`padding:${unit(p.padding)}`);
        return `<div class="${wrapTop('ui-grid-item')}"${styles.length ? ` style="${escapeHTML(styles.join(';'))}"` : ''}>${nodesHTML(node.children, scope, false, 'auto', depth + 1)}</div>`;
      }
      case 'card': {
        const styles = [];
        if (p.gap !== undefined) styles.push(`gap:${unit(p.gap)}`);
        return `<div class="${wrapTop('ui-card')}"${styles.length ? ` style="${escapeHTML(styles.join(';'))}"` : ''}>${nodesHTML(node.children, scope, false, 'auto', depth + 1)}</div>`;
      }
      case 'box': case 'row': case 'col': {
        const isRow = name === 'row';
        const classes = [wrapTop(name === 'box' ? 'ui-box' : name === 'row' ? 'ui-row' : 'ui-col')];
        if (name === 'box' && p.direction === 'row') classes.push('ui-row');
        if (name === 'box' && p.direction === 'col') classes.push('ui-col');
        const styles = [];
        applyBoxStyles(styles, p, isRow || (name === 'box' && p.direction === 'row'));
        return `<div class="${classes.join(' ')}"${styles.length ? ` style="${escapeHTML(styles.join(';'))}"` : ''}>${nodesHTML(node.children, scope, false, 'auto', depth + 1)}</div>`;
      }
      case 'form': {
        const styles = [];
        if (p.gap !== undefined) styles.push(`gap:${unit(p.gap)}`);
        let extra = '';
        if (p.onSubmit?.localCallable) extra += registerHandler(p.onSubmit, 'submit');
        return `<form class="${wrapTop('ui-form')}"${styles.length ? ` style="${escapeHTML(styles.join(';'))}"` : ''}${extra}>${nodesHTML(node.children, scope, false, 'auto', depth + 1)}</form>`;
      }
      case 'pressable': {
        const styles = [];
        applyBoxStyles(styles, p, false); styles.push('flex-direction:row');
        let extra = '';
        if (p.onClick?.localCallable) extra += registerHandler(p.onClick, 'click');
        return `<div class="${wrapTop('ui-pressable')}" role="button" tabindex="0"${styles.length ? ` style="${escapeHTML(styles.join(';'))}"` : ''}${extra}>${nodesHTML(node.children, scope, false, 'auto', depth + 1)}</div>`;
      }
      case 'list': {
        const marker = p.marker || 'bullet';
        const tag = marker === 'number' ? 'ol' : 'ul';
        const styles = [];
        if (p.gap !== undefined) styles.push(`gap:${unit(p.gap)}`);
        return `<${tag} class="${wrapTop('ui-list')} marker-${escapeHTML(marker)}${p.connector === 'solid' ? ' connector-solid' : ''}"${styles.length ? ` style="${escapeHTML(styles.join(';'))}"` : ''}>${nodesHTML(node.children, scope, false, 'auto', depth + 1)}</${tag}>`;
      }
      case 'list-item': {
        return `<li class="ui-list-item">${nodesHTML(node.children, scope, false, 'auto', depth + 1)}</li>`;
      }
      case 'table': {
        const cls = 'ui-table' + (p.columnSizing === 'equal' ? ' equal' : '');
        return `<table class="${wrapTop(cls)}"><tbody>${nodesHTML(node.children, scope, false, 'auto', depth + 1)}</tbody></table>`;
      }
      case 'table-row': return `<tr>${nodesHTML(node.children, scope, false, 'auto', depth + 1)}</tr>`;
      case 'table-cell': {
        const styles = [];
        if (p.width && length(p.width)) styles.push(`width:${length(p.width)}`);
        if (p.padding !== undefined) styles.push(`padding:${unit(p.padding)}`);
        const attrs = `${p.align ? ` style="${escapeHTML([`text-align:${alignValue(p.align) || p.align}`, ...styles].join(';'))}"` : styles.length ? ` style="${escapeHTML(styles.join(';'))}"` : ''}`;
        return `<td${attrs}>${nodesHTML(node.children, scope, false, 'auto', depth + 1)}</td>`;
      }
      case 'button': {
        const classes = [wrapTop('ui-button')];
        if (p.variant === 'outline' || p.color === 'secondary') classes.push('ui-secondary');
        if (p.variant === 'ghost') classes.push('ui-ghost');
        if (p.block) classes.push('ui-block');
        if (p.size && p.size !== 'md') classes.push('size-' + p.size);
        const styles = [];
        if (p.color && p.color !== 'secondary' && p.color !== 'primary' && palette[p.color]) { classes.push('color-' + p.color); }
        const offlineAction = node.attrs.some(a => a.name === 'onClick' && JSON.stringify(a.value).includes('"name":"GenUI"'));
        let extra = '';
        if (p.disabled) extra += ' disabled';
        if (p.submit) extra += ' type="submit"';
        else if (offlineAction) extra += ' type="button" title="离线版本整理答案，不发送或自动评分"';
        else extra += ' type="button"';
        if (p.onClick?.localCallable) extra += registerHandler(p.onClick, 'click');
        let body = nodesHTML(node.children, scope, false, true, depth + 1);
        if (offlineAction) body = '整理答案（本地）';
        return `<button class="${classes.join(' ')}"${styles.length ? ` style="${escapeHTML(styles.join(';'))}"` : ''}${extra}>${body}</button>`;
      }
      case 'textarea': {
        let extra = '';
        if (p.disabled) extra += ' disabled';
        if (p.onChange?.localCallable) extra += registerHandler(p.onChange, 'change');
        const quizLabel = Number.isInteger(scope.i) ? `第 ${scope.i + 1} 题的答案` : (p.placeholder || '输入答案');
        extra += ` rows="${Math.max(2, Math.min(12, Number(p.rows) || 2))}" placeholder="${escapeHTML(p.placeholder || '')}" aria-label="${escapeHTML(quizLabel)}"`;
        return `<textarea class="${wrapTop('ui-textarea')}"${extra}>${escapeHTML(p.value || '')}</textarea>`;
      }
      case 'input': {
        let extra = '';
        if (p.disabled) extra += ' disabled';
        if (p.onChange?.localCallable) extra += registerHandler(p.onChange, 'change');
        const type = /^(text|number|email|url|password)$/.test(p.inputType || '') ? p.inputType : 'text';
        return `<input class="${wrapTop('ui-input')}${p.pill ? ' ui-pill' : ''}" type="${type}" value="${escapeHTML(p.value ?? '')}" placeholder="${escapeHTML(p.placeholder || '')}" aria-label="${escapeHTML(p.placeholder || '输入内容')}"${extra}>`;
      }
      case 'label': {
        return `<label class="${wrapTop('ui-label')}">${nodesHTML(node.children, scope, false, true, depth + 1)}</label>`;
      }
      case 'radio-group': {
        const gid = 'rg' + (++uidCounter);
        radioStack.push({ name: gid, value: p.value, onChange: p.onChange, disabled: p.disabled });
        let body;
        try { body = nodesHTML(node.children, scope, false, false, depth + 1); } finally { radioStack.pop(); }
        const dir = p.direction === 'row' ? 'row' : 'col';
        return `<div class="${wrapTop('ui-radio-group')} ${dir}" role="radiogroup"${p.disabled ? ' aria-disabled="true"' : ''}>${body}</div>`;
      }
      case 'radio': {
        const group = radioStack[radioStack.length - 1];
        const checked = group ? String(p.value) === String(group.value) : false;
        const name = group?.name || ('rg' + (++uidCounter));
        let extra = '';
        if (p.disabled || group?.disabled) extra += ' disabled';
        if (group?.onChange?.localCallable) extra += registerHandler(group.onChange, 'change', [p.value]);
        else if (p.onChange?.localCallable) extra += registerHandler(p.onChange, 'change', [p.value]);
        if (checked) extra += ' checked';
        return `<label class="ui-radio${checked ? ' checked' : ''}${group?.disabled ? ' disabled' : ''}"><input type="radio" name="${name}" value="${escapeHTML(p.value)}"${extra}><span>${nodesHTML(node.children, scope, false, true, depth + 1)}</span></label>`;
      }
      case 'checkbox': {
        const checked = Boolean(p.checked);
        const strike = p.lineThrough && checked;
        let extra = '';
        if (p.disabled) extra += ' disabled';
        if (p.onChange?.localCallable) extra += registerHandler(p.onChange, 'change');
        if (checked) extra += ' checked';
        return `<label class="ui-checkbox${strike ? ' ui-line-through' : ''}"><input type="checkbox"${extra}><span>${nodesHTML(node.children, scope, false, true, depth + 1)}</span></label>`;
      }
      case 'slider': {
        let extra = '';
        if (p.disabled) extra += ' disabled';
        if (p.onChange?.localCallable) extra += registerHandler(p.onChange, 'change');
        const val = p.value ?? p.min ?? 0;
        const step = p.step !== undefined ? p.step : 1;
        return `<div class="${wrapTop('ui-slider-wrap')}"><input class="ui-slider" type="range" min="${escapeHTML(p.min ?? 0)}" max="${escapeHTML(p.max ?? 100)}" step="${escapeHTML(step)}" value="${escapeHTML(val)}"${extra} aria-label="滑块"><output class="ui-slider-value">${escapeHTML(val)}</output></div>`;
      }
      case 'segmented-control': {
        const opts = Array.isArray(p.options) ? p.options : [];
        let body = '';
        for (const opt of opts) {
          if (!opt || typeof opt !== 'object') continue;
          const selected = String(opt.value) === String(p.value);
          let extra = '';
          if (p.onChange?.localCallable) extra += registerHandler(p.onChange, 'click', [opt.value]);
          body += `<button type="button" class="ui-segmented-option${selected ? ' active' : ''}" aria-pressed="${selected ? 'true' : 'false'}"${extra}>${escapeHTML(opt.label ?? opt.value)}</button>`;
        }
        return `<div class="${wrapTop('ui-segmented')} size-${p.size === 'sm' ? 'sm' : 'md'}" role="group">${body}</div>`;
      }
      case 'Cite': {
        const refs = p.refs ?? (p.ref ? [p.ref] : []);
        const list = Array.isArray(refs) ? refs : [refs];
        return `<sup class="cite-chip" title="参考来源：${escapeHTML(list.join(', '))}">[来源]</sup>`;
      }
      case 'FileCite': {
        const ref = p.ref_id ?? p.ref ?? '';
        const range = p.line_range_start != null ? ` 行 ${p.line_range_start}${p.line_range_end != null ? '-' + p.line_range_end : ''}` : '';
        return `<sup class="cite-chip" title="文件引用：${escapeHTML(String(ref) + range)}">[文件]</sup>`;
      }
      case 'MemoryCite': return `<sup class="cite-chip" title="引用已保存的记忆">[记忆]</sup>`;
      case 'Link': {
        const title = p.title || p.url || p.ref || '';
        if (typeof p.url === 'string' && /^https?:\/\//i.test(p.url)) return `<a class="ui-link" href="${escapeHTML(p.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(title)}</a>`;
        return `<span class="ui-link" title="${escapeHTML(String(p.ref || p.url || ''))}">${escapeHTML(title)}</span>`;
      }
      case 'Entity': {
        const title = [p.category, p.disambig].filter(Boolean).join(' · ');
        return `<span class="ui-entity"${title ? ` title="${escapeHTML(title)}"` : ''}>${escapeHTML(p.value ?? '')}</span>`;
      }
      case 'favicon': {
        const size = length(p.size) || '24px';
        return `<span class="ui-favicon" title="${escapeHTML(p.url || '')}" style="width:${size};height:${size}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z"></path></svg></span>`;
      }
      case 'math': {
        const tex = String(p.value ?? '');
        if (p.block) return `<span class="ui-math-block original-math">\\[${escapeHTML(tex)}\\]</span>`;
        return `<span class="ui-math original-math">\\(${escapeHTML(tex)}\\)</span>`;
      }
      case 'AsyncImage': case 'AsyncImageGroup': {
        const query = Array.isArray(p.query) ? p.query.join(' / ') : String(p.query ?? '');
        const ratio = String(p.aspectRatio || '16:9').replace(':', ' / ');
        const width = name === 'AsyncImage' ? (length(p.width) || length(p.maxWidth) || null) : null;
        const styles = [`aspect-ratio:${ratio}`];
        if (width) styles.push(`width:${width}`, 'max-width:100%');
        const cls = wrapTop('ui-async-image');
        return `<figure class="${cls}"${width ? ` style="${escapeHTML(styles.join(';'))}"` : ''} data-component="${name}"><div class="ui-async-image-frame"${!width ? ` style="aspect-ratio:${ratio}"` : ''}><span>${name === 'AsyncImage' ? '在线生成图片未随导出保存' : '在线图片组未随导出保存'}</span></div><figcaption>${escapeHTML(query)}</figcaption></figure>`;
      }
      case 'Chart': {
        const content = p.content && typeof p.content === 'object' ? p.content : {};
        const data = Array.isArray(content.data) ? content.data : [];
        const series = Array.isArray(content.series) ? content.series : [];
        if (data.length && series.length) {
          const head = `<tr><th>${escapeHTML(content.xKey || '')}</th>${series.map(s => `<th>${escapeHTML(s.label || s.dataKey)}</th>`).join('')}</tr>`;
          const rows = data.map(row => `<tr><td>${escapeHTML(row[content.xKey] ?? '')}</td>${series.map(s => `<td>${escapeHTML((s.valuePrefix || '') + (row[s.dataKey] ?? '') + (s.valueSuffix || ''))}</td>`).join('')}</tr>`).join('');
          return `<div class="${wrapTop('ui-chart')}"><table class="ui-table"><thead>${head}</thead><tbody>${rows}</tbody></table><small>静态数据表（交互图表未离线复现）</small></div>`;
        }
        return renderUnsupportedCard('Chart', {}, JSON.stringify(content).slice(0, 500));
      }
      case 'LearningQuiz': {
        const qs = Array.isArray(p.questions) ? p.questions : [];
        const items = qs.map((q, i) => {
          const opts = Array.isArray(q.options) ? q.options : [];
          return `<li><div class="ui-quiz-q">${escapeHTML(q.question || '')}</div><ul class="ui-quiz-options">${opts.map(o => `<li><span class="ui-quiz-opt">${escapeHTML(o.value ?? '')}</span> ${escapeHTML(o.label ?? '')}</li>`).join('')}</ul></li>`;
        }).join('');
        return `<div class="${wrapTop('ui-learning-card')}" data-component="LearningQuiz"><strong>${escapeHTML(p.title || '在线学习测验')}</strong><p class="ui-learning-note">在线测验组件：离线页面仅展示题目，不评分、不提交。</p>${items ? `<ol class="ui-quiz-list">${items}</ol>` : ''}</div>`;
      }
      case 'LearningViz': return renderUnsupportedCard('LearningViz', {}, `类型：${p.type_id || ''} 初始参数：${JSON.stringify(p.initial_values ?? {})}`);
      case 'DisplayAutomation': return renderUnsupportedCard('DisplayAutomation', {}, `自动化 ID：${p.automation_id || ''}`);
      case 'MapWidgetV2': return renderUnsupportedCard('MapWidgetV2', {}, `地点引用：${(Array.isArray(p.points) ? p.points : []).map(x => x.ref || '').join(', ')}`);
      case 'CodeBlock': {
        const lang = p.language || 'text';
        const text = node.children.map(c => c.value || '').join('');
        return `<div class="${wrapTop('code-block')}"><div class="code-bar"><span>${escapeHTML(lang)}</span><button type="button" data-copy-code>复制代码</button></div><pre><code class="language-${escapeHTML(lang)}">${escapeHTML(text)}</code></pre></div>`;
      }
      default: throw Error(`未支持的组件：${name}`);
    }
  }
  return {
    state,
    render() {
      evaluator.resetBudget(); handlers = []; widgetCount = 0; uidCounter = 0; radioStack.length = 0;
      const html = nodesHTML(compiled.nodes, context());
      return { html, widgetCount };
    },
    dispatch(index, value) {
      evaluator.resetBudget();
      const handler = handlers[index];
      if (!handler) throw Error('交互已失效，请刷新页面');
      const args = handler.fixed ? handler.fixed : (handler.event === 'click' || handler.event === 'submit') ? [] : [value];
      return evaluator.invoke(handler.fn, args);
    },
    restore() { for (const key of Object.keys(state)) delete state[key]; Object.assign(state, JSON.parse(JSON.stringify(options.snapshot || {}))); options.onStateChange?.(); }
  };
}
