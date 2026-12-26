import fs from 'node:fs';
import crypto from 'node:crypto';
import { leaders } from './stats.mjs';

function read(name, encoding='utf8') {
  return fs.readFileSync(new URL(name,import.meta.url),encoding);
}
export const fingerprint = data => crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');

export function annualFiles(data, {root='../', ai=null, demo=false}={}) {
  const code = ['public.js','reader.js'].map(file=>read(file).replaceAll('\r\n','\n'));
  code[1] = read('scenes.js').replaceAll('\r\n','\n')+'\n'+code[1];
  const style = ['annual.css','scenes.css'].map(s=>read(s).replaceAll('\r\n','\n')).join('\n');
  const art = Object.fromEntries(['original','dragon','atlas','journal','cinema','quest','orbit','reading','chatting','dream'].map(name=>[name,'data:image/webp;base64,'+read(name+'.webp','base64')]));
  const payload = {data, root, ai, demo, art, fingerprint:fingerprint(data)};
  const json = JSON.stringify(payload).replaceAll('<','\\u003c');
  const hashes = code.map(js=>"'sha256-"+crypto.createHash('sha256').update(js).digest('base64')+"'").join(' ');
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; img-src data:; script-src ${hashes}; style-src 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>我的 ChatGPT 年度故事 · LocalChatArchive</title><style>${style}</style></head>
<body><noscript>请启用本地 JavaScript，或打开同目录的 report.md。</noscript>
<script type="application/json" id="payload">${json}</script>
<script id="public-code">${code[0]}</script><script>${code[1]}</script></body></html>`;
  const lines = ['# 我的 ChatGPT 年度故事', '', demo?'**虚构演示数据**':'私人档案，请勿直接分享。',
    '', '[打开互动年报](index.html) · [全量分析]('+root+'insights/index.html)',
    '', '时区 '+data.timezone+'。按主线去重用户发言的本地日期统计，共 '+data.dated+' 条，另有 '+data.unknownTime+' 条无有效时间。'];
  for (const y of data.years.slice().reverse()) {
    const link = e => '['+e.at+']('+root+e.page+'#'+e.anchor+')';
    lines.push('', '## '+y.year+' 年', '', y.start+' 至 '+y.end+'，共 '+y.count+' 条发言，'+y.chats+' 段对话，活跃 '+y.days+' 天，最长连续 '+y.streak+' 天。',
      '', '常聊领域为 '+(leaders(y.domains).join('、')||'未确定')+'。最高峰为 '+y.peak.date+'，当天发言 '+y.peak.count+' 条。', '',
      '从 '+link(y.first)+' 到 '+link(y.last)+'。');
    lines.push('', '同一对话当年首条之后又发言 '+y.depth.continuations+' 次，'+y.depth.returning+' 段对话跨日继续，'+y.depth.ten+' 段对话中发言至少 10 次。',
      '', '输入 '+y.characters+' 个字符，包含粘贴内容、代码和空白。凌晨 0 至 5 点前有 '+y.nightDays+' 天、'+y.night+' 条发言。'+(y.late?'其中有一次在 '+link(y.late)+'。':''),
      '', '提问六维按匹配发言数统计，同一条可匹配多项。'+y.radar.map(a=>a.label+' '+a.count+' 条').join('、')+'。');
    if (y.revisit) lines.push('', '相隔 '+y.revisit.days+' 天再聊，从 '+link(y.revisit.first)+' 到 '+link(y.revisit.last)+'。');
    for (const b of y.badges) lines.push('', '- '+b.title+'。'+b.reason+'。');
    if (y.year===ai?.year) lines.push('',ai.simulated?'### 模拟 AI 回信':'### AI 回信','',...ai.entries.map(e=>'> '+e.text.replace(/[^\p{L}\p{N}\s，。！？、“”‘’：…]/gu,' ').replace(/\s+/g,' ')));
  }
  return {'index.html':html,'summary.json':JSON.stringify(data,null,2)+'\n','report.md':lines.join('\n')+'\n'};
}
