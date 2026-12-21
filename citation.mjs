import { escapeHTML } from './dil-render.mjs';

const safeUrl = url => typeof url === 'string' && /^(?:https?:|mailto:)/i.test(url.trim()) ? url.trim() : null;

export function chartTableHTML(content) {
  if (!content || typeof content !== 'object') return '';
  const data = Array.isArray(content.data) ? content.data : [];
  const series = Array.isArray(content.series) ? content.series : [];
  if (!data.length || !series.length) return '';
  const head = `<tr><th>${escapeHTML(content.xKey || '')}</th>${series.map(s => `<th>${escapeHTML(s.label || s.dataKey || '')}</th>`).join('')}</tr>`;
  const rows = data.map(row => `<tr><td>${escapeHTML(row[content.xKey] ?? '')}</td>${series.map(s => `<td>${escapeHTML((s.valuePrefix || '') + (row[s.dataKey] ?? '') + (s.valueSuffix || ''))}</td>`).join('')}</tr>`).join('');
  return `<div class="ui-chart"><table class="ui-table"><thead>${head}</thead><tbody>${rows}</tbody></table><small>静态数据表（交互图表未离线复现）</small></div>`;
}

/**
 * Convert ChatGPT private-use citation wrappers (\uE200…\uE201) into local HTML snippets.
 * Everything is derived from the export payload; nothing is fetched.
 */
export function createReferenceHandler(collector = {}) {
  const counts = collector.counts || (collector.counts = {});
  const warnings = collector.warnings || (collector.warnings = []);
  let messageOrdinal = 0;
  const bump = kind => { counts[kind] = (counts[kind] || 0) + 1; };
  const html = inner => {
    const parts = String(inner).split('\uE202');
    const kind = parts[0] || '';
    bump(kind || '(empty)');
    switch (kind) {
      case 'url': {
        const title = parts[1] || '';
        const url = parts.slice(2).join('\uE202');
        const href = safeUrl(url);
        return href ? `<a class="ui-link" href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">${escapeHTML(title || href)}</a>` : `<span class="ui-link">${escapeHTML(title || url)}</span>`;
      }
      case 'entity': {
        let info = null;
        try { info = JSON.parse(parts[1]); } catch { /* fall through */ }
        if (Array.isArray(info)) {
          const name = info[1] ?? info[0] ?? '';
          const desc = info[2] ?? '';
          return `<span class="ui-entity" title="${escapeHTML(String(desc))}">${escapeHTML(String(name))}</span>`;
        }
        return `<span class="ui-entity">${escapeHTML(parts.slice(1).join(' '))}</span>`;
      }
      case 'genui': {
        let obj = null;
        try { obj = JSON.parse(parts[1]); } catch { /* malformed */ }
        if (!obj || typeof obj !== 'object') {
          warnings.push({ type: 'genui-parse-failed', sample: String(parts[1] || '').slice(0, 100) });
          return '<span class="cite-chip" title="导出中的 genui 数据无法解析">[组件]</span>';
        }
        let out = '';
        for (const [key, value] of Object.entries(obj)) {
          bump('genui:' + key);
          if (key === 'math_block_widget_always_prefetch_v2') {
            out += `<span class="ui-math-block original-math">\\[${escapeHTML(String(value?.content ?? ''))}\\]</span>`;
          } else if (key === 'charts_widget_v2') {
            const table = chartTableHTML(value?.content || value);
            out += table || '<div class="ui-unsupported"><strong>在线图表组件</strong><small>图表数据格式未识别</small></div>';
          } else if (key === 'physics_learning_block' || key === 'chemistry_learning_block') {
            out += `<div class="ui-unsupported" data-component="${escapeHTML(key)}"><strong>在线学习可视化组件</strong><span>该组件依赖在线服务，导出包未包含可视化数据。</span><small>类型：${escapeHTML(String(value?.type_id || '未知'))}</small></div>`;
          } else if (key === 'display_automation') {
            out += `<div class="ui-unsupported" data-component="display_automation"><strong>自动化组件</strong><span>该自动化未随导出提供本地数据。</span><small>ID：${escapeHTML(String(value?.automation_id || '未知'))}</small></div>`;
          } else if (key === 'citation') {
            out += `<sup class="cite-chip" title="引用来源：${escapeHTML(String(value?.ref || ''))}">[来源]</sup>`;
          } else {
            warnings.push({ type: 'genui-unknown-key', key });
            out += `<div class="ui-unsupported"><strong>未识别的在线组件</strong><small>${escapeHTML(key)}</small></div>`;
          }
        }
        return out;
      }
      case 'image_group': {
        let query = '';
        try {
          const obj = JSON.parse(parts[1]);
          query = Array.isArray(obj.query) ? obj.query.join(' / ') : String(obj.query || '');
        } catch { query = parts.slice(1).join(' '); }
        warnings.push({ type: 'image-group-unexported', query: query.slice(0, 120) });
        return `<figure class="ui-async-image" data-component="image_group"><div class="ui-async-image-frame"><span>在线图片组未随导出保存</span></div><figcaption>${escapeHTML(query).slice(0, 400)}</figcaption></figure>`;
      }
      case 'cite':
        return `<sup class="cite-chip" title="网页引用：${escapeHTML(parts.slice(1).join(', '))}">[来源]</sup>`;
      case 'filecite':
        return `<sup class="cite-chip" title="文件引用：${escapeHTML(parts.slice(1).join(', '))}">[文件]</sup>`;
      case 'memcite':
        return '<sup class="cite-chip" title="引用已保存的记忆">[记忆]</sup>';
      case 'map':
        return '<sup class="cite-chip" title="地图引用">[地图]</sup>';
      default:
        warnings.push({ type: 'unknown-reference-kind', kind });
        return '<span class="cite-chip" title="导出中的引用标记">[引用]</span>';
    }
  };
  return { html, reset() { messageOrdinal++; } };
}
