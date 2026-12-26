// Independent archive verifier. Re-reads the raw export, recomputes structure and (when present)
// all insights from scratch, then checks generated files, anchors, evidence, assets and offline rules.
// Never writes into the archive or the source directory.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { renderArchivePages } from './archive.mjs';
import { loadExport } from './input.mjs';
import { buildModels } from './model.mjs';
import { isValidTimezone } from './time.mjs';
import { annualFiles } from './annual/render.mjs';
import { computeInsights } from './insights/index.mjs';
import { renderInsights } from './insights/renderReport.mjs';

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function stripGenerated(summary) {
  const copy = JSON.parse(JSON.stringify(summary));
  delete copy.generatedAt;
  return copy;
}

export function verifyArchive({ source, output, requireAnalysis = false, requireAnnual = false }) {
  const errors = [];
  const warnings = [];
  const checks = {};
  const fail = msg => { errors.push(String(msg)); };
  const check = (cond, msg) => { if (!cond) fail(msg); };
  const finish = () => ({ passed: errors.length === 0, errorCount: errors.length, errors: errors.slice(0, 100), warnings: warnings.slice(0, 100), checks });

  let loaded;
  try { loaded = loadExport(source); } catch (e) { fail(`无法读取导出源：${e.message}`); return finish(); }
  const rawConvs = loaded.conversations;
  let models;
  try { models = buildModels(rawConvs); } catch (e) { fail(`源数据主线结构无效：${e.message}`); return finish(); }
  const modelById = new Map(models.map(m => [m.id, m]));

  const required = ['index.html', 'catalog.js', 'search-text.js', 'validation.json', '第三方许可.txt',
    'assets/app.js', 'assets/app.css', 'assets/chat.css', 'assets/archive-runtime.js',
    'vendor/marked.umd.js', 'vendor/katex/katex.min.js', 'vendor/katex/katex.min.css'];
  for (const rel of required) check(fs.existsSync(path.join(output, rel)), `缺少生成文件：${rel}`);
  if (errors.length) return finish();

  const readText = rel => fs.readFileSync(path.join(output, rel), 'utf8');
  const parseWindowVar = (text, name) => {
    const m = text.match(new RegExp('^window\\.' + name + '\\s*=\\s*([\\s\\S]*);\\s*$'));
    if (!m) throw new Error(`${name} 格式无效`);
    return JSON.parse(m[1]);
  };
  let catalog, validation, searchData;
  try {
    catalog = parseWindowVar(readText('catalog.js'), 'CHAT_CATALOG');
    searchData = parseWindowVar(readText('search-text.js'), 'CHAT_SEARCH');
    validation = JSON.parse(readText('validation.json'));
  } catch (e) { fail(`生成索引/校验文件无法解析：${e.message}`); return finish(); }

  // ---- 1. catalog order & counts against independently derived models ----
  const expectedOrder = models.slice().sort((a, b) => {
    const ta = Number.isFinite(Number(a.updateTime)) ? Number(a.updateTime) : 0;
    const tb = Number.isFinite(Number(b.updateTime)) ? Number(b.updateTime) : 0;
    return tb - ta || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
  const convs = Array.isArray(catalog.conversations) ? catalog.conversations : [];
  check(convs.length === expectedOrder.length, `catalog 对话数 ${convs.length} != 源数据 ${expectedOrder.length}`);
  check(new Set(convs.map(c => c.id)).size === convs.length, 'catalog 存在重复会话 ID');
  expectedOrder.forEach((model, i) => {
    const cat = convs[i];
    if (!cat) { fail(`catalog 缺少第 ${i + 1} 段对话`); return; }
    check(cat.id === model.id, `catalog 第 ${i + 1} 段对话 ID 与按更新时间排序的源数据不一致`);
    check(cat.page === model.page, `catalog ${model.id} 页面路径不一致`);
    check(cat.userMessages === model.counts.userMessages, `catalog ${model.id} 用户消息数不一致`);
    check(cat.assistantMessages === model.counts.assistantMessages, `catalog ${model.id} 助手消息数不一致`);
    check(cat.branches === model.counts.branchMessages, `catalog ${model.id} 分支消息数不一致`);
    check(cat.messages === model.counts.userMessages + model.counts.assistantMessages, `catalog ${model.id} 消息总数不一致`);
  });
  checks.catalog = { conversations: convs.length, sortedByUpdatedDesc: true };

  // ---- 2. validation.json core counts ----
  const vs = validation.stats || {};
  const sumMain = role => models.reduce((n, m) => n + (role === 'user' ? m.counts.userMessages : m.counts.assistantMessages), 0);
  const sumBranches = models.reduce((n, m) => n + m.counts.branchMessages, 0);
  const branchConvs = models.filter(m => m.counts.branchMessages > 0).length;
  const sumExcluded = key => models.reduce((n, m) => n + (m.excluded[key] || 0), 0);
  check(vs.conversations === models.length, 'validation.stats.conversations 不一致');
  check(vs.pages === models.length, 'validation.stats.pages 不一致');
  check(vs.mainMessages?.user === sumMain('user'), 'validation.stats.mainMessages.user 不一致');
  check(vs.mainMessages?.assistant === sumMain('assistant'), 'validation.stats.mainMessages.assistant 不一致');
  check(vs.mainMessages?.total === sumMain('user') + sumMain('assistant'), 'validation.stats.mainMessages.total 不一致');
  check(vs.branchConversations === branchConvs, 'validation.stats.branchConversations 不一致');
  check(vs.branchMessages === sumBranches, 'validation.stats.branchMessages 不一致');
  check(vs.excludedInternal?.thoughts === sumExcluded('thoughts'), 'validation.stats.excludedInternal.thoughts 不一致');
  check(vs.excludedInternal?.reasoningRecapAttached === sumExcluded('reasoningRecapAttached'), 'validation.stats.excludedInternal.reasoningRecapAttached 不一致');

  // Expected attachment / image counters derived from raw readable user messages.
  let expectedMetadata = 0, expectedImageParts = 0, duplicateMetadata = 0;
  for (const model of models) {
    for (const entry of [...model.main, ...model.branches]) {
      if (entry.message.author?.role !== 'user') continue;
      const attachments = entry.message.metadata?.attachments || [];
      expectedMetadata += attachments.length;
      const ids = attachments.map(a=>String(a?.id || '').replace(/^sediment:\/\//, '').split('#')[0]).filter(Boolean);
      duplicateMetadata += ids.length - new Set(ids).size;
      for (const p of entry.message.content?.parts || []) {
        if (p && typeof p === 'object' && p.content_type === 'image_asset_pointer' && p.asset_pointer) expectedImageParts++;
      }
    }
  }
  check(vs.attachments?.metadata === expectedMetadata, `validation 附件元数据计数 ${vs.attachments?.metadata} != 源数据 ${expectedMetadata}`);
  check(vs.userImages?.parts === expectedImageParts, `validation 用户图片计数 ${vs.userImages?.parts} != 源数据 ${expectedImageParts}`);
  check((vs.userImages?.rendered || 0) + (vs.userImages?.missing || 0) === vs.userImages?.parts, '用户图片 rendered+missing != parts');
  check((vs.attachments?.duplicates ?? 0) === duplicateMetadata, '重复附件统计与源数据不一致');
  check((vs.attachments?.rendered || 0) + (vs.attachments?.missing || 0) + duplicateMetadata === expectedMetadata, '附件渲染、缺失与重复计数不匹配');
  check((vs.sandboxLinks?.resolved || 0) + (vs.sandboxLinks?.missing || 0) === vs.sandboxLinks?.total, 'sandbox resolved+missing != total');
  check((validation.missingAttachments || []).length === (vs.attachments?.missing || 0) + (vs.userImages?.missing || 0), 'missingAttachments 列表长度与统计不一致');
  check((validation.missingSandboxLinks || []).length === (vs.sandboxLinks?.missing || 0), 'missingSandboxLinks 列表长度与统计不一致');
  checks.validation = { mainMessages: vs.mainMessages, branchMessages: vs.branchMessages, attachments: vs.attachments, userImages: vs.userImages };

  // ---- 3. pages, anchors, search index ----
  const pageFiles = fs.readdirSync(path.join(output, 'pages')).filter(n => n.endsWith('.html')).sort();
  check(pageFiles.length === models.length, `pages 文件数 ${pageFiles.length} != ${models.length}`);
  const anchorIndex = new Map(); // convId -> Map(anchor -> nodeId)
  const referencedAssets = new Set();
  const forbidden = /\uE200|\uE201|\uE202|\uE000[A-Z]?\d*\uE001|\{#each|\{\/each|\{@body|\{#if|\{:\/if|<\/text>|<card\b|<box\b|<badge\b|<caption\b|<radio-group\b|<list-item\b|<table-cell\b|<AsyncImage\b|<WritingBlock\b/;
  let leftoverHits = 0, totalCodeBlocks = 0, totalDiagrams = 0;
  for (const model of models) {
    const file = path.join(output, model.page);
    if (!fs.existsSync(file)) { fail(`缺少页面：${model.page}`); continue; }
    const html = fs.readFileSync(file, 'utf8');
    const mainPart = html.split('<details class="other-branches"')[0];
    const mainMatches = [...mainPart.matchAll(/<section class="(?:user-message|assistant-message)" id="(m\d+)" data-node-id="([^"]+)"/g)];
    check(mainMatches.length === model.main.length, `${model.id}: 主线消息数 ${mainMatches.length} != ${model.main.length}`);
    check(mainMatches.every((m, i) => m[1] === model.main[i]?.anchor && m[2] === escapeAttr(model.main[i]?.nodeId)), `${model.id}: 主线锚点或节点顺序不一致`);
    const branchMatches = [...html.matchAll(/<div class="branch-message" id="(b\d+)" data-node-id="([^"]+)"/g)];
    check(branchMatches.length === model.branches.length, `${model.id}: 分支消息数 ${branchMatches.length} != ${model.branches.length}`);
    check(branchMatches.every((m, i) => m[1] === model.branches[i]?.anchor && m[2] === escapeAttr(model.branches[i]?.nodeId)), `${model.id}: 分支锚点或节点顺序不一致`);
    if (model.branches.length) check(html.includes('<details class="other-branches"'), `${model.id}: 缺少分支折叠区`);
    const map = new Map();
    for (const m of mainMatches) map.set(m[1], unescapeAttr(m[2]));
    for (const m of branchMatches) map.set(m[1], unescapeAttr(m[2]));
    anchorIndex.set(model.id, map);
    for (const m of html.matchAll(/(?:src|href)="(\.\.\/(?:assets|vendor)\/[^"#?]+)"/g)) {
      const rel = m[1].replace(/^\.\.\//, '');
      if (!fs.existsSync(path.join(output, rel))) fail(`${model.id}: 引用的本地资源不存在 ${rel}`);
    }
    for (const m of html.matchAll(/(?:src|href)="(\.\.\/assets\/media\/[^"#?]+)"/g)) referencedAssets.add(m[1].replace(/^\.\.\//, ''));
    let visible = html
      .replace(/<head>[\s\S]*?<\/head>/g, ' ')
      .replace(/<script id="chat-payload"[\s\S]*?<\/script>/g, ' ')
      .replace(/<details class="original-source">[\s\S]*?<\/details>/g, ' ')
      .replace(/<pre[\s\S]*?<\/pre>/g, ' ')
      .replace(/<code[\s\S]*?<\/code>/g, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/g, ' ');
    if (forbidden.test(visible)) { leftoverHits++; if (leftoverHits <= 5) fail(`${model.id}: 可见内容中残留未还原的标记或模板占位`); }
    check(html.includes('http-equiv="Content-Security-Policy"') && html.includes("connect-src 'none'"), `${model.id}: 缺少严格的 CSP`);
    totalCodeBlocks += (html.match(/<div class="code-block"/g) || []).length;
    totalDiagrams += (html.match(/class="original-diagram"/g) || []).length;

    // Template substitution checks: verify shell fields were replaced, without treating user text
    // such as "[[TODO]]" as a leftover template token.
    const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/);
    check(titleMatch && titleMatch[1] === escapeAttr(model.title) + ' · 聊天记录', `${model.id}: 页面标题未正确替换或与源标题不一致`);
    const headerH1 = html.match(/<header><h1>([\s\S]*?)<\/h1>/);
    check(headerH1 && headerH1[1] === escapeAttr(model.title), `${model.id}: 页头标题未正确替换或与源标题不一致`);
    const payloadMatch = html.match(/<script id="chat-payload" type="application\/json">([\s\S]*?)<\/script>/);
    let payloadOk = false;
    if (payloadMatch) { try { const p = JSON.parse(payloadMatch[1]); payloadOk = !!p && Array.isArray(p.messages); } catch { payloadOk = false; } }
    check(payloadOk, `${model.id}: 交互数据占位符未替换或 JSON 无效`);
    check(html.includes('<main id="page-main">') && html.includes('class="page-note"'), `${model.id}: 页面正文模板未正确替换`);

  }
  check(leftoverHits === 0, `共 ${leftoverHits} 个页面残留未还原标记`);
  check(vs.codeBlocks === totalCodeBlocks, `validation.stats.codeBlocks ${vs.codeBlocks} != 页面统计 ${totalCodeBlocks}`);
  check(vs.svgDiagrams === totalDiagrams, `validation.stats.svgDiagrams ${vs.svgDiagrams} != 页面统计 ${totalDiagrams}`);

  // Re-render from the raw source with the existing Markdown/DIL rules.
  // Byte comparison after newline normalization retains operators, task state, URLs and all added text.
  let renderedPages = 0, contentMismatches = 0;
  const timezone = validation.settings?.timezone;
  check(isValidTimezone(timezone), 'validation.settings.timezone 无效，无法核对源消息');
  if (isValidTimezone(timezone)) {
    try {
      renderArchivePages({
        conversations: rawConvs, inputInfo: loaded.info, sourceDir: source, timezone,
        repoRoot: fileURLToPath(new URL('../', import.meta.url)),
        onPage(model, expectedHTML) {
          renderedPages++;
          const file = path.join(output, model.page);
          if (!fs.existsSync(file)) return; // Missing pages are already reported above.
          const actualHTML = fs.readFileSync(file, 'utf8');
          if (actualHTML.replace(/\r\n?/g, '\n') !== expectedHTML.replace(/\r\n?/g, '\n')) {
            contentMismatches++;
            if (contentMismatches <= 5) fail(model.id + ': 页面正文与源数据渲染结果不一致（可能被删除、追加或替换）');
          }
        },
      });
      check(renderedPages === models.length, '源消息重新渲染的页面数不一致');
    } catch (e) { fail('无法从源数据重新渲染页面：' + e.message); }
  }
  if (contentMismatches > 5) fail('共 ' + contentMismatches + ' 个页面与源数据渲染结果不一致');
  checks.content = { renderedPages, mismatches: contentMismatches, sourceRenderChecked: isValidTimezone(timezone) };

  // search index
  let badRefs = 0, duplicateEntries = 0;
  const seenSearch = new Set();
  const expectedUserAnchors = new Set();
  const expectedAssistantAnchors = new Set();
  for (const model of models) {
    for (const e of [...model.main, ...model.branches]) {
      const key = `${model.id}#${e.anchor}`;
      if (e.message.author?.role === 'user') expectedUserAnchors.add(key);
      else {
        const raw = (e.message.content?.parts || []).filter(p => typeof p === 'string').join('\n').trim();
        if (raw) expectedAssistantAnchors.add(key);
      }
    }
  }
  const searchKeys = new Set();
  for (const entry of searchData) {
    const conv = convs[entry.c];
    if (!conv) { badRefs++; continue; }
    if (!anchorIndex.get(conv.id)?.has(entry.m)) { badRefs++; continue; }
    const key = `${conv.id}#${entry.m}`;
    if (searchKeys.has(key)) duplicateEntries++;
    searchKeys.add(key);
    if (typeof entry.t !== 'string' || !entry.t.length) badRefs++;
  }
  check(badRefs === 0, `搜索索引存在 ${badRefs} 条无效引用或空文本`);
  check(duplicateEntries === 0, `搜索索引存在 ${duplicateEntries} 条重复锚点条目`);
  for (const key of expectedUserAnchors) check(searchKeys.has(key), `搜索索引缺少用户消息 ${key}`);
  for (const key of expectedAssistantAnchors) check(searchKeys.has(key), `搜索索引缺少助手消息 ${key}`);
  checks.pages = { count: pageFiles.length, codeBlocks: totalCodeBlocks, svgDiagrams: totalDiagrams, leftoverHits };
  checks.search = { entries: searchData.length, badRefs, duplicateEntries };

  // ---- 4. assets integrity ----
  const mediaDir = path.join(output, 'assets', 'media');
  const mediaFiles = fs.existsSync(mediaDir) ? fs.readdirSync(mediaDir).map(n => 'assets/media/' + n) : [];
  const listed = validation.assets || [];
  check(mediaFiles.length === listed.length, `assets/media 文件数 ${mediaFiles.length} != validation.assets ${listed.length}`);
  const listedFiles = new Set(listed.map(a => a.file));
  for (const f of mediaFiles) check(listedFiles.has(f), `assets/media 中存在未登记文件：${f}`);
  for (const a of listed) {
    const full = path.join(output, a.file);
    if (!fs.existsSync(full)) { fail(`validation 登记的附件不存在：${a.file}`); continue; }
    const st = fs.statSync(full);
    check(st.size === a.bytes, `附件大小不一致：${a.file}`);
    check(sha256(full) === a.sha256, `附件哈希不一致：${a.file}`);
    check(referencedAssets.has(a.file), `附件已复制但未被任何页面引用：${a.file}`);
  }
  for (const rel of referencedAssets) check(fs.existsSync(path.join(output, rel)), `页面引用的附件不存在：${rel}`);
  checks.assets = { files: mediaFiles.length, bytes: listed.reduce((s, a) => s + (a.bytes || 0), 0) };

  // ---- 5. offline / external-resource checks ----
  const htmlFiles = ['index.html', ...pageFiles.map(f => 'pages/' + f)];
  const insightsDir = path.join(output, 'insights');
  const hasInsightsDir = fs.existsSync(insightsDir);
  if (hasInsightsDir) htmlFiles.push('insights/index.html');
  const annual = validation.annual?.enabled === true;
  check(annual === fs.existsSync(path.join(output,'annual')), '年度目录与校验记录不匹配');
  check(!requireAnnual || annual, '缺少 annual/ 年度报告');
  check(!annual || hasInsightsDir, '年度报告缺少全量分析');
  if (annual) htmlFiles.push('annual/index.html');
  const externalRefs = [];
  for (const rel of htmlFiles) {
    const full = path.join(output, rel);
    if (!fs.existsSync(full)) continue;
    const html = fs.readFileSync(full, 'utf8');
    for (const m of html.matchAll(/<(?:script|link|img|iframe|source|video|audio|embed|object)\b[^>]*?(?:src|href)="(https?:\/\/[^"]+)"/gi)) externalRefs.push({ file: rel, url: m[1].slice(0, 100) });
  }
  for (const rel of ['assets/chat.css', 'assets/app.css', 'vendor/katex/katex.min.css']) {
    const full = path.join(output, rel);
    if (!fs.existsSync(full)) continue;
    const css = fs.readFileSync(full, 'utf8');
    for (const m of css.matchAll(/url\(\s*['"]?(https?:\/\/[^)'"]+)/gi)) externalRefs.push({ file: rel, url: m[1].slice(0, 100) });
    for (const m of css.matchAll(/@import\s+(?:url\()?['"]?(https?:\/\/[^)'";]+)/gi)) externalRefs.push({ file: rel, url: m[1].slice(0, 100) });
  }
  check(externalRefs.length === 0, `发现 ${externalRefs.length} 处外部资源引用`);
  const runtimeJs = readText('assets/archive-runtime.js');
  check(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|navigator\.sendBeacon/.test(runtimeJs), '阅读器运行时代码包含网络 API');
  check(!/\beval\s*\(|new\s+Function\s*\(/.test(runtimeJs), '阅读器运行时代码包含动态执行 API');
  const appJs = readText('assets/app.js');
  check(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource/.test(appJs), 'app.js 包含网络 API');
  const indexHtml = readText('index.html');
  check(indexHtml.includes('http-equiv="Content-Security-Policy"') && indexHtml.includes("connect-src 'none'"), 'index.html 缺少严格的 CSP');
  check(!/\[\[(?:STATS|INSIGHTS)\]\]/.test(indexHtml), 'index.html 残留模板占位符');
  check(indexHtml.includes('id="search-meta"') && indexHtml.includes('id="sidebar-insights"'), 'index.html 侧栏模板未正确替换');
  check(!indexHtml.includes('insights/index.html') || hasInsightsDir, '未启用分析时 index.html 不应包含报告链接');
  check(indexHtml.includes('href="annual/index.html"') === annual, '年报入口不匹配');
  checks.offline = { externalRefs: externalRefs.length, runtimeHasNetworkApi: false, csp: true };

  // ---- 6. insights (optional unless required) ----
  if (!hasInsightsDir) {
    check(!requireAnalysis, '缺少 insights/ 目录：--require-analysis 要求报告完整');
    check(validation.insights?.enabled === false, 'validation.insights.enabled 应为 false');
    check(!indexHtml.includes('insights/index.html'), '未启用分析时 index.html 不应链接到报告');
    checks.insights = { present: false, required: !!requireAnalysis };
    return finish();
  }

  check(validation.insights?.enabled === true, 'validation.insights.enabled 应为 true');
  check(indexHtml.includes('insights/index.html'), '启用分析后 index.html 应包含报告链接');
  const insightFiles = ['index.html', 'report.md', 'summary.json', 'daily.csv', 'labels.csv'];
  for (const name of insightFiles) check(fs.existsSync(path.join(insightsDir, name)), `insights 缺少文件：${name}`);
  if (errors.some(e => e.includes('insights 缺少文件'))) return finish();

  let summaryFile, htmlFile, mdFile, dailyFile, labelsFile;
  try {
    summaryFile = JSON.parse(readText('insights/summary.json'));
    htmlFile = readText('insights/index.html');
    mdFile = readText('insights/report.md');
    dailyFile = readText('insights/daily.csv');
    labelsFile = readText('insights/labels.csv');
  } catch (e) { fail(`insights 文件无法解析：${e.message}`); return finish(); }
  check(summaryFile.schemaVersion === 1, 'summary.json schemaVersion 必须为 1');
  check(isValidTimezone(summaryFile.timezone), 'summary.json timezone 无效');
  if (!isValidTimezone(summaryFile.timezone)) return finish();

  let recomputed, rendered;
  try {
    recomputed = computeInsights(rawConvs, {
      timezone: summaryFile.timezone, annual,
      duplicateConversations: loaded.info.duplicateConversations,
      inputSyntheticIds: loaded.info.syntheticIds,
    });
    rendered = renderInsights({ ...recomputed, guide: validation.insights?.guide === true });
  } catch (e) { fail(`无法从源数据复算分析结果：${e.message}`); return finish(); }

  if (annual) {
    const data = recomputed.annual;
    const demo = rawConvs.length>0 && rawConvs.every(c=>c.annualDemo===true);
    check(validation.settings?.timezone===data.timezone,'年报与档案时区不一致');
    check(JSON.stringify(validation.annual.years)===JSON.stringify(data.years.map(y=>y.year)) && validation.annual.schemaVersion===1,'年份清单不一致');
    check(data.years.reduce((n,y)=>n+y.count,0)+data.unknownTime===recomputed.summary.quality.uniqueUsers,'年度总量不符');
    for (const [name,expected] of Object.entries(annualFiles(data,{demo}))) {
      const rel='annual/'+name;
      check(fs.existsSync(path.join(output,rel)) && readText(rel)===expected,rel+' 缺失或与复算结果不一致');
    }
    const byPage = new Map(models.map(model=>[model.page,model]));
    let evidenceChecked = 0;
    for (const y of data.years) {
      for (const e of [y.first,y.last,y.peak.sample,y.late,y.longest.first,y.longest.last,y.revisit?.first,y.revisit?.last]) {
        if (!e) continue;
        const model=byPage.get(e.page);
        const entry=model?.main.find(item=>item.anchor===e.anchor);
        const parts=entry?.message?.content?.parts;
        const raw=Array.isArray(parts)?parts.filter(s=>typeof s==='string').join('\n'):'';
        check(entry?.message?.author?.role==='user' && anchorIndex.get(model.id)?.get(e.anchor)===entry.nodeId &&
          (!e.quote || raw.includes(e.quote)), '年报原话或回链不一致');
        evidenceChecked++;
      }
    }
    checks.annual = {years:data.years.length, dated:data.dated, evidenceChecked};
  }
  // summary.json must equal the recomputation (ignoring generatedAt)
  try {
    assert.deepStrictEqual(stripGenerated(summaryFile), recomputed.summary);
    checks.insights = { present: true, summaryMatchesRecompute: true };
  } catch {
    fail('summary.json 与从源数据独立复算的结果不一致');
    checks.insights = { present: true, summaryMatchesRecompute: false };
  }
  check(htmlFile === rendered.html, 'insights/index.html 与复算渲染结果不一致');
  check(mdFile === rendered.markdown, 'insights/report.md 与复算渲染结果不一致');
  check(dailyFile === rendered.dailyCsv, 'insights/daily.csv 与复算结果不一致');
  check(labelsFile === rendered.labelsCsv, 'insights/labels.csv 与复算结果不一致');

  const s = recomputed.summary;
  const totalUsers = s.quality.uniqueUsers;
  const sumObj = o => Object.values(o).reduce((a, b) => a + b, 0);
  check(s.quality.grossUsers === s.quality.uniqueUsers + s.quality.duplicateUsers, 'grossUsers != uniqueUsers + duplicateUsers');
  check(s.daily.reduce((a, d) => a + d.count, 0) + s.quality.unknownTime === totalUsers, 'sum(daily) + unknownTime != uniqueUsers');
  check(sumObj(s.domains) === totalUsers, '领域分类合计不等于独立用户发言数');
  check(sumObj(s.purposes) === totalUsers, '目的分类合计不等于独立用户发言数');

  // Evidence verification: quote verbatim from raw main user message; anchor & page reachable with matching node id.
  const rawUserText = new Map();
  for (const model of models) {
    for (const e of model.main) if (e.message.author?.role === 'user') rawUserText.set(`${model.id}#${e.nodeId}`, (e.message.content?.parts || []).filter(p => typeof p === 'string').join('\n'));
  }
  let evidenceChecked = 0;
  for (const o of s.observations) {
    for (const ev of [...(o.evidence || []), ...(o.counterEvidence || [])]) {
      evidenceChecked++;
      const raw = rawUserText.get(`${ev.conversationId}#${ev.nodeId}`);
      check(typeof raw === 'string' && typeof ev.quote === 'string' && ev.quote.trim().length > 0 && raw.includes(ev.quote), `观察 ${o.id} 的引文无法在原始用户消息中逐字找到`);
      check(ev.page === modelById.get(ev.conversationId)?.page, `观察 ${o.id} 的页面路径与真实页面不一致`);
      check(anchorIndex.get(ev.conversationId)?.get(ev.anchor) === ev.nodeId, `观察 ${o.id} 的锚点与节点不对应`);
      const link = `../${ev.page}#${ev.anchor}`;
      check(htmlFile.includes(link), `报告 HTML 缺少证据链接 ${link}`);
      check(mdFile.includes(link), `报告 Markdown 缺少证据链接 ${link}`);
      const pageHtml = fs.readFileSync(path.join(output, ev.page), 'utf8');
      const tag = (pageHtml.match(/<(?:section|div)\b[^>]*>/g) || []).find(t => new RegExp(`\\sid="${ev.anchor}"(?=[\\s>])`).test(t));
      check(tag && tag.includes(`data-node-id="${escapeAttr(ev.nodeId)}"`), `页面 ${ev.page} 的锚点 ${ev.anchor} 未指向节点 ${ev.nodeId}`);
    }
  }
  checks.insights.evidenceChecked = evidenceChecked;
  checks.insights.timezone = s.timezone;
  checks.insights.quality = s.quality;
  checks.insights.range = s.range;

  // insights page must be script-free and offline
  check(!/<script\b/i.test(htmlFile), 'insights/index.html 不应包含脚本');
  check(htmlFile.includes("connect-src 'none'"), 'insights/index.html 缺少 connect-src none 的 CSP');
  check(htmlFile.includes('../index.html'), 'insights/index.html 缺少返回阅读器的链接');
  const labelLines = labelsFile.trimEnd().split('\n');
  check(labelLines.length - 1 === totalUsers, `labels.csv 行数 ${labelLines.length - 1} != 独立用户发言数 ${totalUsers}`);
  check(labelLines[0] === 'sourceKey,conversationId,nodeId,messageId,time,date,domain,domainRule,purpose,purposeRule,uncertain', 'labels.csv 表头不符合约定');
  return finish();
}

function escapeAttr(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function unescapeAttr(value) {
  return String(value ?? '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
