(() => {
'use strict';
const $ = id=>document.getElementById(id);
const {data,root,art,demo,fingerprint,ai:initial} = JSON.parse($('payload').textContent);
const themes={
  original:['白龙年鉴','翻开年鉴','把这一年珍藏起来','白龙年鉴'],
  dragon:['白龙来信','打开来信','寄给下一年的你','白龙来信'],
  cinema:['聊天记录放映厅','开始放映','本场放映结束','电影票'],
  quest:['二次元奇幻冒险','启程探险','抵达旅途终点','冒险手记'],
  orbit:['未来感数据宇宙','发射升空','本次航行结束','星际航票'],
};
const paths = {
  brand:'M3 4h18v13H9l-5 4v-4H3z M7 9h10M7 12h6',
  back:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',play:'M6 4v16l14-8z',pause:'M8 5v14M16 5v14',
  share:'M12 15V3m-5 5 5-5 5 5M4 13v8h16v-8',list:'M4 6h16M4 12h16M4 18h16',
  close:'M5 5l14 14M19 5 5 19', privacy:'M12 2 3 6v6q0 6 9 10 9-4 9-10V6zM8 12l3 3 5-6',
  info:'M12 11v6M12 7v.5 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
};
const icon=id=>' <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[id]+'"/></svg> ';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>n.toLocaleString('zh-CN');
const fmt=d=>Number(d.slice(5,7))+' 月 '+Number(d.slice(8,10))+' 日';
const top=items=>{
  const known=items.filter(([k,n])=>k!=='未确定' && n>0);
  const max=Math.max(0,...known.map(a=>a[1]));
  return known.filter(a=>a[1]===max).map(a=>a[0]);
};
const detail=(text,body)=>body?'<details><summary>'+text+'</summary>'+body+'</details>':'';
const button=(id,label,svg,cls='')=>`<button id="${id}" class="${cls}" aria-label="${label}" title="${label}">${icon(svg)}<span>${label}</span></button>`;
const params=new URLSearchParams(location.search);
let theme=Object.hasOwn(themes,params.get('theme'))?params.get('theme'):'original';
let ai=initial, y=data.years.find(v=>v.year===(params.get('year')||ai?.year))||data.years.at(-1);
let i=0, privateMode=true, playing=false, timer, pages=[];
document.body.insertAdjacentHTML('beforeend',`
  <div id="sky"></div><img id="art" alt=""><div id="shade"></div><div id="credit"></div><div id="scene" aria-hidden="true"></div>
  <header><div class="brand">${icon('brand')}<b>对话年鉴</b><span>LocalChatArchive</span>${demo?'<em>虚构试玩</em>':''}</div>
    <div class="tools">
    <select aria-label="选择年份" id="year">${data.years.slice().reverse().map(t=>'<option>'+t.year+'</option>').join('')}</select>
    ${button('private','隐私展示','privacy','compact')}${button('info','说明','info','icon')}
    ${button('share','分享','share','compact')}</div></header>
  <div id="storyProgress" aria-hidden="true"></div>
  <main id="main" tabindex="-1">
    <button id="companion" hidden title="点击白龙娘或对话框，换一句讲解">
      <b>✦ 白龙娘</b><span id="lineCount"></span><span class="change">换一句</span>
      <span id="speech" aria-live="polite"></span>
    </button>
    <article id="page" aria-live="polite"></article>
  </main>
  <footer><div class="modes" id="themes">${Object.entries(themes).map(([k,v])=>`<button data-theme="${k}" title="${v[0]}" aria-label="${v[0]}"><img src="${art[k]}" alt=""></button>`).join('')}<span id="themeName"></span></div>
  <div id="progress"><button id="chapters" aria-label="章节目录">${icon('list')}<span></span></button><div id="steps"></div></div>
  <div class="nav">${button('previous','上一页','back','icon')}${button('auto','自动播放','play','icon')}${button('next','下一页','next','icon')}</div></footer>
  <dialog id="modal"><form method="dialog"><button aria-label="关闭" class="icon">${icon('close')}</button></form><div id="panel"></div></dialog>`);
if (!y) {
  $('storyProgress').hidden=true;
  document.body.dataset.theme=theme; $('art').src=art[theme];
  $('page').innerHTML='<h1>还没有可回顾的年份</h1><p>没有带有效日期的主线用户消息。无有效时间的发言有 '+data.unknownTime+' 条。</p><a href="'+esc(root)+'insights/index.html">查看全量分析</a>';
  document.querySelector('.tools').remove();document.querySelector('footer').remove();return;
}
function quote(e) {
  if(!privateMode || !e) return '';
  return `<a class="quote" href="${esc(root+e.page+'#'+e.anchor)}" target="_blank" rel="noopener"><small>${esc(e.at)}　查看原话 ↗</small>${esc(e.quote||'回到当时的对话')}</a>`;
}
function bars(items) {
  const max=Math.max(1,...items.map(a=>a[1]));
  return items.map(([k,n])=>`<div class="bar"><span>${esc(k)}</span><i style="--v:${100*n/max}%"></i><b>${num(n)}</b></div>`).join('');
}
function columns(items) {
  const max=Math.max(1,...items.map(a=>a[1]));
  return '<div class="columns">'+items.map(([k,n],idx)=>`<span title="${esc(k)} · ${n} 条" style="--v:${100*n/max}%;--delay:${idx*20}ms"><i></i><small>${items.length>12 && idx%4?'':parseInt(k)}</small></span>`).join('')+'</div>';
}
function calendar(){
  const date=new Date(y.year+'-01-01T00:00Z');
  const max=Math.max(...y.calendar);
  let grid='';
  while(date.getUTCFullYear()===+y.year) {
    const d=date.toISOString().slice(0,10);
    const idx=(date-Date.parse(y.start))/86400000;
    const n=y.calendar[idx];
    const alpha=n ? .25+.75*Math.sqrt(n/max) : n===0?.12:.045;
    grid+=' <i title="'+d+' · '+(n===undefined?'记录区间外':n+' 条')+'" style="opacity:'+alpha+';--wait:'+Math.floor((date-Date.parse(y.year+'-01-01'))/604800000)*19+'ms;'+(d.endsWith('01-01')?'grid-row:'+((date.getUTCDay()+6)%7+1):'')+'"></i>';
    date.setUTCDate(date.getUTCDate()+1);
  }
  return '<div class="calendar" role="img" aria-label="全年发言日历，亮度表示当天发言量">'+grid+'</div><div class="legend">1 月<span>周一至周日 · 越亮发言越多</span>12 月</div>';
}
function quiz(label,items,choices,content) {
  const correct=top(items);
  if(!correct.length || correct.length>2) return content;
  const answers=[correct[0],...choices.filter(s=>!correct.includes(s)).slice(0,2)].sort();
  return `<div class="quiz"><p>${label}</p>${answers.map(v=>'<button data-guess="'+(correct.includes(v)?1:0)+'">'+esc(v)+'</button>').join('')}<button data-guess="skip">直接揭晓</button></div><div hidden class="answer"><small></small>${content}</div>`;
}
function pair(a,b) {return quote(a)+quote(b);}
function stat(n,unit) {return '<strong class="number" data-roll="'+n+'">'+num(n)+'</strong> '+unit;}
const sections=['序幕','第一次相遇','全年发言','活跃日历','生物钟','最忙的一天','长谈纪录','久别重聊','年度兴趣','口头禅','使用方式','提问变化','历年对照','年度身份','纪念海报','文字成书','持续对话','凌晨来信','兴趣碎片','提问六维','年度收藏柜'];
function stories(){
  const list=[];
  const add=(id,title,body)=>list.push({id,title,body});
  const [name,action,end,ticket]=themes[theme];
  const first=data.first;
  const gap=(Date.parse(y.start)-Date.parse(first.at.slice(0,10)))/86400000;
  const topics=top(y.domains), hours=top(y.hours);
  const signal=y.signals[0], badges=y.badges;
  const model=privateMode && ai?.year===y.year ? ai : null;
  const insight=key=>model?.entries.filter(e=>e.kind===key).map(e=>'<div class="letter"><small>'+(model.simulated?'模拟 AI':'AI')+' · 基于 '+model.samples+' 条选摘</small><p>'+esc(e.text)+'</p>'+detail('查看引用',e.evidence.map(quote).join(''))+'</div>').join('')||'';
  add(0,'这一年，<br>我和 ChatGPT',`<p class="subtitle">${y.year} 年度回顾　/　${name}${model?(model.simulated?' · 模拟 AI':' · AI 增强'):''}</p>
    <button class="primary" data-advance>${icon('play')}${action}</button><small class="cutoff">记录截至 ${y.end} · ${esc(data.timezone)}</small>`);
  add(1,gap?'再一次，打开对话':'从一句话开始',`<p>${gap?'档案里最早的发言在 '+first.at.slice(0,10)+'。<br>相隔 '+gap+' 天，来到这一年的第一句。':fmt(y.start)+'，这是档案里最早的一次发言。'}</p>${gap?quote(first):''}${quote(y.first)}`);
  add(2,'把想法写进对话框',`<p>你在 ${stat(y.chats,'段对话')}里<br>发出了 ${stat(y.count,'条消息')}。</p><p>文字共 <b>${num(y.characters)}</b> 个字符。</p><small>按主线发言去重，字符含粘贴内容、代码与空白。</small>`);
  if(y.characters) add(15,'如果把对话装订成册');
  if(y.days>1) add(3,'点亮了 '+y.days+' 天',calendar()+`<p>最长连续活跃 <b>${y.streak} 天</b>。<br>发言最多的月份是 ${top(y.months).join('、')}。</p>`+detail('查看每月发言数',bars(y.months)));
  if(y.count>1) add(4,'对话有自己的时差',quiz('猜猜看，你最常在几点发言？',y.hours,['8 时','14 时','21 时','1 时'],columns(y.hours)+`<p>发言高峰在 <b>${hours.join('、')}</b>。<br>凌晨 0 至 5 点前，共有 ${y.night} 条发言。</p>`+detail('查看各小时发言数',bars(y.hours))));
  if(y.nightDays) add(17,'夜深了，对话还亮着');
  const peak=y.peak;
  if(peak.count>1) add(5,fmt(peak.date)+'，格外忙',`<p>这天你发出了 ${stat(peak.count,'条消息')}。<br>${peak.topics.length?'聊得最多的是 '+peak.topics.join('、')+'。':''}</p>${peak.ties>1?'<small>共有 '+peak.ties+' 天并列第一，展示最早的一天。</small>':''}`+quote(peak.sample));
  if(y.depth.continuations) add(16,'第一句之后');
  const l=y.longest;
  if(l.count>1) add(6,'一次没聊完的长谈',`<p>同一段对话里，你发言 ${stat(l.count,'次')}。<br>${l.days?'首尾相隔 '+l.days+' 天。':'都在同一天。'}${l.ties>1?'共 '+l.ties+' 段并列。':''}</p>`+pair(l.first,l.last));
  if(y.revisit) add(7,'那句话，后来有了下文',`<p>相隔 ${stat(y.revisit.days,'天')}，你又回到同一段对话。</p>`+pair(y.revisit.first,y.revisit.last)+insight('memory'));
  if(topics.length || y.keywords.length) add(8,'你的好奇心去了哪儿',quiz('猜猜最常聊的领域？',y.domains,['编程与工程','写作','生活事务','数学'],bars(y.domains)+
    (privateMode && y.keywords.length?'<p class="words">'+y.keywords.map(([w,n])=>'<span>'+esc(w)+' × '+n+'</span>').join('')+'</p><small>词频按含该词的消息数计算，已过滤部分常用词。</small>':'')+insight('theme')));
  if(y.fragments.length) add(18,'拼出你的兴趣版图');
  if(y.phrases.length) add(9,'这是你的口头禅吗',`<p>「${top(y.phrases).join('」「')}」出现在 ${y.phrases[0][1]} 条发言里。</p>`+bars(y.phrases)+'<small>仅统计预设中英文表达，每条消息每种表达至多一次。</small>');
  if(top(y.purposes).length) add(10,'这次，想请它帮什么忙',bars(y.purposes)+`<p>在可以归类的发言里，最常见的用途是 <b>${top(y.purposes).join('、')}</b>。</p><small>按本地规则初分，未确定项单列。</small>`);
  if(y.radar.some(a=>a.count)) add(19,'你的提问六维图');
  if(y.days>1) add(11,'最初的你，后来的你',y.periods.filter(p=>p.count).map(p=>`<div class="period"><b>${p.name}</b><span>${p.topics.join('、')||'未确定'} · ${p.goals.join('、')||'未确定'}</span><small>${p.count} 条</small></div>`).join('')+
    '<small>各季度最常见的领域与用途，右侧为发言总数。提问记录无法证明实际掌握程度。</small>'+detail('提问习惯与次数',bars(y.signals))+
    (privateMode?detail('对照最早与最晚的发言',pair(y.first,y.last)):'')+insight('change'));
  const prev=y.comparison;
  add(12,'放回时间里看',data.years.length>1?
    bars(data.years.map(t=>[t.year+' 年',t.count]))+`<p>这一年占历年有日期发言的 <b>${(100*y.count/data.dated).toFixed(1)}%</b>。${prev?'<br>去年同期至 '+prev.until+'，有 '+prev.previous+' 条记录。':''}</p>`+
    detail('历年足迹与最高纪录','<p>活跃天数 · 最长连续天数 · 常聊领域</p>'+data.years.map(t=>'<p>'+t.year+'　'+t.days+' 天 · '+t.streak+' 天 · '+(top(t.domains).join('、')||'未确定')+'</p>').join('')+'<p>发言最多的年份　'+top(data.years.map(t=>[t.year,t.count])).join('、')+'</p>'):
    columns(y.months)+'<p>档案里只有这一年的记录，先看看月份之间的变化。</p>');
  if(badges.length||model||signal) add(13,badges[0]?.title||'给这一年的你',`<p>${signal?'你有 '+signal[1]+' 次'+signal[0]+'的表达。':'每一次提问，都在时间里留下了痕迹。'}</p>`+
    '<div class="badges">'+badges.map((b,j)=>`<details style="--delay:${j*80}ms"><summary>✦ ${b.title}</summary>${b.reason}</details>`).join('')+'</div>'+
    (model?'<h3>写给你的信</h3>'+insight('letter')+detail('全部 AI 解读',['theme','change','memory'].map(insight).join(''))+'<small>AI 仅看到汇总和选摘，推论可能有误。</small>':'<small>点开徽章可查看依据。称号只描述记录里的行为。</small>'));
  add(20,'年度收藏柜');
  add(14,end,`<div class="ticket"><small>${ticket}　/　${y.year}</small><p>${num(y.count)} 条消息　${y.days} 个活跃日</p><b>${badges[0]?.title||'属于我的年度故事'}</b></div><button class="primary" data-share>${icon('share')}保存纪念</button> <button data-advance>重新播放</button>`);
  return list;
}

function modal(content){
  pause();
  $('panel').innerHTML=content;$('modal').showModal();$('modal').scrollTop=0;
}
$('modal').onclose=()=>{if(!$('modal').open)$('panel').replaceChildren();};
function pause(){
  playing=false;clearTimeout(timer);
  $('auto').innerHTML=icon('play');$('auto').setAttribute('aria-label','自动播放');$('auto').title='自动播放';
}
function schedule(){
  clearTimeout(timer);
  if(!playing) return;
  if(i===pages.length-1){pause();return;}
  $('auto').innerHTML=icon('pause');$('auto').title='暂停';$('auto').setAttribute('aria-label','暂停');
  timer=setTimeout(()=>{if($('page').querySelector('.quiz:not([hidden])')) reveal('skip');else go(1);},stage?9300:7200);
}
// Don't skip chapters when the reader opens a different tab during playback.
document.addEventListener('visibilitychange',()=>{if(document.hidden && playing)pause();});
// A local, chapter-specific commentary track. Keep private quotes and AI out of it.
let commentary = [], line = 0, stage, counterFrame;
function pick(button) {
  for(const b of $('page').querySelectorAll('[data-pick]'))b.setAttribute('aria-pressed',b===button);
  const out=$('readout');
  const index=Number(button.dataset.pick);
  out.textContent=stage.hints[index];
  if(stage.detail) $('page').querySelector('.lead').innerHTML=stage.detail(index);
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    out.getAnimations().forEach(a=>a.cancel());
    out.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:280});
  }
}
function rollNumbers(){
  cancelAnimationFrame(counterFrame);
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const nodes=[...$('page').querySelectorAll('[data-roll]')];
  if(!nodes.length)return;
  const start=performance.now();
  function tick(time){
    const progress=Math.max(0,Math.min(1,(time-start)/1050));
    for(const el of nodes)el.textContent=num(Math.round(Number(el.dataset.roll)*(1-(1-progress)**4)));
    if(progress<1)counterFrame=requestAnimationFrame(tick);
  }
  tick(start);
}
function narrate(id) {
  const panel = $('companion');
  panel.hidden = !['original','dragon'].includes(theme);
  if(panel.hidden) return;
  if(stage){commentary=stage.lines;line=0;showLine();return;}
  const average=(y.count/y.days).toFixed(1);
  const span=y.calendar.length;
  const peakMonth=Math.max(...y.months.map(m=>m[1]));
  const topics=y.domains.filter(([k])=>k!=='未确定');
  const types=y.purposes.filter(([k])=>k!=='未确定');
  const phrase=y.phrases[0];
  const activeMonths=y.months.filter(([,n])=>n).length;
  const activeQuarters=y.periods.filter(p=>p.count);
  const hours=y.hours.filter(([,n])=>n).length;
  const weekday=Array(7).fill(0);
  const start=new Date(y.start+'T00:00Z').getUTCDay();
  y.calendar.forEach((n,j)=>weekday[(start+j)%7]+=n);
  const weekdays=weekday.flatMap((n,j)=>n===Math.max(...weekday)?['周'+'日一二三四五六'[j]]:[]);
  const busiest=weekdays.length<=2 ? weekdays.join('和')+'的发言最多。' : '一周里有 '+weekdays.length+' 天并列第一。';
  const lines=[
    ['还记得 '+fmt(y.start)+'，你问了什么吗？','翻到 '+fmt(y.end)+'，我数到了 '+num(y.count)+' 条发言。','有 '+y.days+' 天，我们在对话框里见过面。'],
    ['这一年的第一页，写在 '+y.first.at.slice(11,16)+'。','从这里翻到最后一条，要走过 '+span+' 个日历日。'],
    ['在有聊天的日子里，你平均说了 '+average+' 句。','把每条发言摊开，平均有 '+num(Math.round(y.characters/y.count))+' 个字符。'],
    ['记录覆盖的 '+span+' 天里，你点亮了 '+y.days+' 天。','我把每周的发言加了起来，'+busiest],
    ['先猜一猜，答案可能和你的作息不一样。','把一天切成 24 格，你在其中 '+hours+' 格留下了记录。'],
    ['那天的发言占了当年的 '+(100*y.peak.count/y.count).toFixed(1)+'%。','你平均每个活跃日发言 '+average+' 条，再看看这一天。'],
    ['我们把这段长谈的开头和结尾放在了一起。','这一段就占了当年发言的 '+(100*y.longest.count/y.count).toFixed(1)+'%。'],
    ['一段旧对话，又等到了你的下一句。',y.revisit?'你在 '+fmt(y.revisit.last.at)+' 把这段话接了下去。':''],
    ['如果只能选一个，你会把哪类话题放在第一位？','按这份档案的分类，有 '+topics.length+' 个领域留下了足迹。'],
    ['有些话，每次打字都不觉得自己说过很多遍。',phrase?'约有 '+(100*phrase[1]/y.count).toFixed(1)+'% 的发言带着「'+phrase[0]+'」。':''],
    ['把话题放到一边，看看你想用对话做什么。','这次我辨认出了 '+types.length+' 种不同的用途。'],
    ['将年初和年末换成第一句和最后一句，会看到什么？','你的记录散落在 '+activeQuarters.length+' 个季度、'+activeMonths+' 个月里。'],
    ['最忙的月份，你一共发出了 '+num(peakMonth)+' 条消息。',data.years.length>1?'现在可以把 '+data.years.length+' 年的记录放到一起看了。':'这一年有 '+activeMonths+' 个月留下了发言。'],
    ['这些是根据你留下的提问颁发的纪念章。','点开任意一枚，看看它是怎么来的。'],
    ['这一年读完了。下次，你想从哪个问题开始？','带走一张纪念票吧，我把原话留在了这本年鉴里。'],
  ];
  commentary=lines[id].filter(Boolean);
  if(id===13&&!y.badges.length) commentary=['你又一次回到了这里。','把这份记录留给以后的自己吧。'];
  line=0;
  showLine();
}
function showLine(){
  const text=$('speech');
  text.textContent=commentary[line];
  $('lineCount').textContent=(line+1)+' / '+commentary.length;
  text.getAnimations().forEach(a=>a.cancel());
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    text.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:300,easing:'ease-out'});
  }
}
function nextLine(){
  if($('companion').hidden)return;
  pause();
  line=(line+1)%commentary.length;
  showLine();
}
$('companion').onclick=nextLine;
$('main').addEventListener('click',e=>{
  if(e.target!==$('main'))return;
  const rect=$('art').getBoundingClientRect();
  if(e.clientX>=rect.left && e.clientX<=rect.right && e.clientY>=rect.top && e.clientY<=rect.bottom) nextLine();
});
function paint() {
  // Fast swipes should never layer a new chapter on an unfinished transition.
  for (const anim of $('page').getAnimations({subtree:true})) anim.cancel();
  pages=stories();
  i=Math.min(i,pages.length-1);
  const page=pages[i];
  document.body.dataset.theme=theme;
  document.body.dataset.chapter=page.id;
  $('year').value=y.year;
  $('private').setAttribute('aria-pressed',!privateMode);
  $('private').title=privateMode?'隐私展示':'退出隐私展示';
  $('private').setAttribute('aria-label',$('private').title);
  $('private').querySelector('span').textContent=privateMode?'隐私展示':'退出展示';
  const illustration=theme!=='dragon' ? theme : [1,6,7,9,11,13,15,17].includes(page.id) ? 'journal' :
    [2,3,4,5,8,10,12,16,18,19].includes(page.id) ? 'atlas' : 'dragon';
  if($('art').dataset.image!==illustration) {
    $('art').src=art[illustration];
    $('art').dataset.image=illustration;
  }
  $('credit').textContent=theme==='original'?'GPT 白龙娘  /  立绘 ZipZipPipe':
    theme==='dragon'?'同人插画  /  角色设计 ZipZipPipe':'';
  for(const b of $('themes').querySelectorAll('button')) b.setAttribute('aria-pressed',b.dataset.theme===theme);
  $('themeName').textContent=themes[theme][0];
  const note=privateMode?'':'<small class="notice">隐私展示中 · 请用分享按钮导出，勿发送本页文件</small>';
  const heading=page.id===0?'<div class="year">'+y.year+'</div>':'<small class="eyebrow">'+y.year+'　/　'+sections[page.id]+'</small>';
  const target=({3:'daily',4:'heatmap',8:'labels',10:'labels',11:'thinking',12:'scope',13:'learning'})[page.id];
  stage=page.id>=15?annualStage(page.id,y,{esc,fmt,num,quote,stickers:['original','dragon'].includes(theme)?art:null}):null;
  if(stage){
    document.body.dataset.stage=String(page.id);
    $('page').innerHTML=`<div class="storyText">${note}${heading}<h1>${page.title}</h1>
      <div class="lead">${stage.lead}</div>
      <div class="stageNote">${stage.note}</div></div>
      <section class="visual" aria-label="${sections[page.id]}">
      <div class="drawing">${stage.graphic}</div>
      ${stage.hints.length?'<div id="readout" aria-live="polite"></div>':''}</section>`;
    if(stage.hints.length)pick($('page').querySelector('[data-pick="'+stage.initial+'"]'));
  } else {
    delete document.body.dataset.stage;
    $('page').innerHTML=note+heading+'<h1>'+page.title+'</h1>'+page.body+
    (privateMode&&target?'<a class="more" target="_blank" rel="noopener" href="'+esc(root)+'insights/index.html#'+target+'">查看全量分析 ↗</a>':'');
  }
  narrate(page.id);
  rollNumbers();
  $('storyProgress').style.transform='scaleX('+((i+1)/pages.length)+')';
  $('main').scrollTop=0;
  $('companion').title='点击白龙娘或对话框，换一句讲解';
  $('chapters').querySelector('span').textContent=String(i+1).padStart(2,'0')+' / '+pages.length;
  $('steps').innerHTML=pages.map((p,j)=>'<button aria-label="'+sections[p.id]+'" data-id="'+p.id+'" data-jump="'+j+'" class="'+(j<=i?'lit':'')+'"></button>').join('');
  $('previous').disabled=i===0;
  $('scene').innerHTML=theme==='quest'?'<div class="trail">'+pages.map((_,j)=>'<i class="'+(j<=i?'lit':'')+'"></i>').join('')+'</div>':theme==='orbit'?
    '<div class="orbit">'+y.months.map(([k,n],j)=>'<i style="--angle:'+j*30+'deg;--r:'+(4+Math.min(12,Math.sqrt(n)))+'px"></i>').join('')+'</div>':theme==='cinema'?'<div class="beam"></div>':'';
  if(stage)$('scene').replaceChildren();
  if(theme==='original'){
    $('scene').insertAdjacentHTML('beforeend','<svg class="wind" viewBox="0 0 1440 800" preserveAspectRatio="none">'+
      [0,1,2].map(j=>'<path style="--j:'+j+'" pathLength="1" d="M-40 '+(520+j*40)+' Q370 '+(920-j*66)+' 830 560 T1490 '+(160+55*j)+'"/>').join('')+'</svg>');
  }
  const illustrated=theme==='original'||theme==='dragon';
  if(theme!=='dragon') $('scene').insertAdjacentHTML('beforeend',Array.from({length:22},(_,j)=>'<b style="--x:'+((j*37+7)%96)+'%;--y:'+((j*53+9)%97)+'%;--delay:-'+j*1.17+'s"></b>').join(''));
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    if(!illustrated && (page.id===1 || page.id===7 || page.id===14)) {
      const flight={
        cinema:['66%','48%','-33vw','-21vh','-32deg'],
        quest:['83%','50%','-16vw','-27vh','-72deg'],
        orbit:['75%','58%','11vw','-40vh','-100deg'],
      }[theme];
      const jet=document.createElement('div');
      jet.className='plane';
      const [left,top,x,dy,angle]=flight;
      Object.assign(jet.style,{left,top});
      $('scene').append(jet);
      jet.animate([{opacity:0,transform:'scale(.3)'},{opacity:1,offset:.33},{opacity:0,transform:'translate('+x+','+dy+') rotate('+angle+') scale(1.5)'}],{duration:2700,easing:'ease-out'});
    }
    const entry={original:{transform:'translateY(14px)'},dragon:{transform:'translateX(-18px)'},cinema:{clipPath:'inset(48% 0)'},quest:{transform:'translateY(28px)'},orbit:{transform:'translateX(-32px) scale(.94)'}};
    if(!stage)$('page').animate([{opacity:0,...entry[theme]},{opacity:1,transform:'none',clipPath:'inset(0)'}],{duration:520,easing:'ease-out'});
  }
  schedule();
}
function go(delta){
  i=Math.max(0,i+delta)%pages.length;
  paint();
}
function reveal(answer){
  $('page').querySelector('.quiz').hidden=true;
  const result=$('page').querySelector('.answer');
  result.hidden=false;
  result.firstElementChild.textContent=answer==='skip'?'':answer==='1'?'猜对了！':'答案揭晓';
  schedule();
}
$('page').onclick=e=>{
  const b=e.target.closest('button');
  if(!b){if(e.target.closest('details,a'))pause();return;}
  if(b.hasAttribute('data-pick')) {pause();pick(b);}
  else if(b.hasAttribute('data-advance')) go(1);
  else if(b.hasAttribute('data-share')) share();
  else if(b.dataset.guess) reveal(b.dataset.guess);
};
$('auto').onclick=()=>{
  if(playing) pause();
  else {playing=true;if(i===pages.length-1)go(1);else schedule();}
};
$('previous').onclick=()=>go(-1);$('next').onclick=()=>go(1);
$('private').onclick=()=>{
  pause();
  const chapter=pages[i].id;
  privateMode=!privateMode;
  const next=stories().findIndex(p=>p.id===chapter);
  if(next!==-1)i=next;
  paint();
};
$('themes').onclick=e=>{const b=e.target.closest('button');if(b){theme=b.dataset.theme;paint();}};
$('year').onchange=e=>{pause();y=data.years.find(t=>t.year===e.target.value);i=0;paint();};
function jump(e){
  const b=e.target.closest('[data-jump]');
  if(!b)return;
  if($('modal').open) $('modal').close();
  i=Number(b.dataset.jump);paint();
}
$('steps').onclick=jump;
$('chapters').onclick=()=>{
  modal('<h2>章节目录</h2><div id="toc">'+pages.map((p,j)=>'<button data-jump="'+j+'"'+(j===i?' aria-current="step"':'')+'>'+String(j+1).padStart(2,'0')+'　'+sections[p.id]+'</button>').join('')+'</div>');
  $('toc').querySelector('[aria-current]').scrollIntoView({block:'nearest'});
  $('toc').onclick=jump;
};
document.addEventListener('keydown',e=>{
  if($('modal').open||e.target.matches('select,input')||e.altKey||e.ctrlKey||e.metaKey)return;
  if(e.key==='Home'||e.key==='End'){
    e.preventDefault();pause();i=e.key==='Home'?0:pages.length-1;paint();return;
  }
  if(e.key==='ArrowRight'||e.key==='ArrowLeft') { e.preventDefault();go(e.key==='ArrowLeft'?-1:1); }
});
let point;
$('main').ontouchstart=e=>{point=e.touches[0];};
$('main').ontouchend=e=>{
  if(!point)return;
  const x=point.clientX-e.changedTouches[0].clientX,dy=point.clientY-e.changedTouches[0].clientY;
  if(Math.abs(x)>55 && Math.abs(x)>Math.abs(dy)*1.4) go(x>0?1:-1);
  else if(Math.abs(dy)>70 && Math.abs(dy)>Math.abs(x)*1.5){
    const el=$('main');
    if(el.scrollHeight<=el.clientHeight+2) go(dy>0?1:-1);
  }
  point=null;
};
$('info').onclick=()=>{
  modal(`<h2>关于这份年报</h2><p>使用左右方向键或横向轻扫翻页，Home 回到开头，End 直达纪念海报。底部可换主题、跳章节、自动播放。再次按播放键或切到其他标签页会暂停。</p>
    <p>兴趣碎片、提问六维图和年度收藏柜可以点开看细节。整页无需滚动时也可以上下轻扫。点击白龙娘或对话框可以换一句讲解，讲解由本地统计和预设文案生成。系统开启减少动态效果时会停用动画。</p>
    <p>「白龙年鉴」使用 ZipZipPipe《AI娘化》中的 GPT 白龙娘立绘（Pixiv 148186519），「白龙来信」为基于其设计的 AI 辅助同人插画。两套主题均为非官方形象。</p>
    <p>按 ${esc(data.timezone)} 的主线可见用户发言统计。共享消息去重，跨年按发言拆分，重访算在返回的年份。</p>
    <p>全量中 ${num(data.dated)} 条有日期，另有 ${data.unknownTime} 条未计入年份。记录截至各年最后一次已知发言，不代表完整使用历史。取并列首位时保留最早记录。高频词与类别是本地估算。</p>
    <p>本页含私人数据。隐私展示只隐藏屏幕上的原话、关键词和 AI 内容。请用「分享」另存公开副本。</p>
    ${privateMode?`<a href="${esc(root)}index.html">聊天档案</a> · <a href="${esc(root)}insights/index.html">全量分析</a> · <a href="report.md">年度摘要</a>
    <h3>可选 AI 增强</h3><p>在终端使用 analyze-ai.mjs --annual-year ${y.year} 预览。年报网页不会联网。已有结果时，可打开增强版网页或在这里载入 annual-ai.json。</p>
    <input type="file" accept=".json" id="import"><p id="err" role="alert"></p>${initial?'<a href="'+esc(root)+'annual/index.html">原离线年报</a>':''}`:''}`);
  if($('import')) $('import').onchange=async e=>{
    try {
      const f=e.target.files[0];if(!f||f.size>131072)throw Error();
      const a=JSON.parse(await f.text());
      const target=data.years.find(t=>t.year===a.year);
      const valid=ev=>/^pages\/[a-zA-Z0-9._-]+\.html$/.test(ev.page) && /^m\d+$/.test(ev.anchor);
      if(!target||a.fingerprint!==fingerprint ||!Number.isInteger(a.samples)||a.samples<1||a.samples>12||
        !Array.isArray(a.entries)||!a.entries.length||!a.entries.every(t=>typeof t.text==='string'&&Array.isArray(t.evidence)&&t.evidence.every(valid)))throw Error();
      ai=a;y=target;$('modal').close();pages=stories();i=pages.findIndex(p=>p.id===13);paint();
    } catch {if($('err'))$('err').textContent='结果格式有误或与本档案不匹配。';}
  };
};
// Build a fresh document from fixed assets and an explicit field allowlist.
// Never clone a private DOM, serialize a year object or export AI material.
function publicHtml(card) {
  const config=JSON.stringify({card,art:art[theme]}).replaceAll('<','\\u003c');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; connect-src 'none'; base-uri 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
  <title>我的 ChatGPT 年度故事</title><style>
  body{background:#111;color:#fff4df;font:18px system-ui;margin:0}img,body:before{position:fixed;inset:0;width:100%;height:100%;object-fit:cover;object-position:74%;z-index:-2}
  body:before{content:"";background:linear-gradient(90deg,#080813ee,transparent);z-index:-1}
  main{padding:0 8vw;min-height:100svh;display:grid;align-content:center;justify-items:start}h1{font-size:clamp(42px,7vw,102px);margin:20px 0 0;max-width:65vw}p{font-size:clamp(20px,3vw,40px)}
  button{font:inherit;font-size:15px;background:#1118;color:inherit;border:1px solid #fff9;border-radius:30px;padding:12px;margin-right:6px}
  @media(max-width:700px){main{align-content:end;padding-bottom:10vh;box-sizing:border-box}body:before{background:linear-gradient(0deg,#06091b 0%,transparent 95%)}h1{max-width:86vw}}
  body.original{color:#332650;background:linear-gradient(120deg,#fcfaff,#eceaff)}
  .original button{background:#684b9e;color:white}
  .original img{width:min(49vw,90vh);height:auto;left:auto;right:1vw;top:4vh;mix-blend-mode:multiply}
  .original:before{background:linear-gradient(0deg,#eceaff,transparent 18%)}
  @media(max-aspect-ratio:1/1),(max-width:700px){
    .original img{width:min(100vw,72vh);right:50%;transform:translateX(50%);top:2vh}
    .original:before{background:linear-gradient(0deg,#f5f2ff 33%,transparent 69%)}
    .original main{align-content:end;padding-bottom:8vh;box-sizing:border-box}}
  main div{display:flex;flex-wrap:wrap;gap:6px}button{margin:0;cursor:pointer}h1{overflow-wrap:anywhere;text-wrap:balance}p{margin:20px 0}
  @media(max-width:400px){main{padding-inline:5vw}button{font-size:14px;padding:10px}}
  @media(max-width:340px){button{padding:9px 7px}}
  </style></head><body class="${card.theme}"><img alt=""><main><small></small><h1 aria-live="polite"></h1><p></p><div><button>上一页</button><button>下一页</button><button>保存海报</button></div></main>
  <script>${$('public-code').textContent}\npublicStory(${config});<\/script></body></html>`;
}
function share() {
  modal(`<h2>给这一年留个纪念</h2><div class="export">
    <div class="proof"><canvas width="1080" height="1920" id="poster" aria-label="分享海报预览"></canvas><small id="size" aria-live="polite"></small></div>
    <div class="settings">
      <div class="ratios" role="group" aria-label="海报尺寸">
        <button id="portrait" aria-pressed="true">竖版 9:16</button>
        <button id="wide" aria-pressed="false">横版 16:9</button>
      </div>
      <p>默认只展示年份、发言量、对话数、活跃天数和连续纪录。</p>
      <fieldset><legend>还想分享什么？</legend>
        <label><input id="badges" type="checkbox"> 年度徽章</label>
        <label><input id="topics" type="checkbox"> 常聊大类</label>
        <label><input id="hours" type="checkbox"> 高峰时段</label>
      </fieldset>
      <button class="primary" id="png" disabled>保存竖版 PNG</button><button id="html" disabled>保存动态网页</button>
      <small id="exportNote" role="status">两种文件只包含预览中的信息。请勿发送私人年报原件。</small>
    </div></div>`);
  const poster=$('poster'), png=$('png'), html=$('html'), image=new Image();
  const note=$('exportNote'), reminder=note.textContent;
  image.src=art[theme];
  let card, wide=false, saving=false;
  const choices={badges:y.badges.map(b=>b.title),topics:top(y.domains),hours:top(y.hours)};
  for(const [field,items] of Object.entries(choices)){
    $(field).disabled=!items.length;
    $(field).onchange=()=>{if(card)preview();};
  }
  function ratio(value){
    wide=value;
    poster.closest('.export').classList.toggle('wide',wide);
    $('wide').setAttribute('aria-pressed',wide);
    $('portrait').setAttribute('aria-pressed',!wide);
    png.textContent=wide?'保存横版 PNG':'保存竖版 PNG';
    if(card)preview();
  }
  $('wide').onclick=()=>ratio(true);
  $('portrait').onclick=()=>ratio(false);
  function preview(){
    if(!$('modal').open || !poster.isConnected)return;
    note.textContent=reminder;
    card={year:y.year,theme,count:y.count,chats:y.chats,days:y.days,streak:y.streak,badges:[],demo,wide};
    for(const [field,items] of Object.entries(choices)){
      if(items.length && $(field).checked)card[field]=items;
    }
    postcard(card,poster,image);
    $('size').textContent=poster.width+' × '+poster.height+' px';
    png.disabled=saving;html.disabled=false;
  }
  image.decode().then(preview).catch(()=>{note.textContent='场景加载失败，请重新打开。';});
  png.onclick=async()=>{
    png.disabled=saving=true;
    try {await savePoster(poster,card);note.textContent='已生成海报。请勿发送私人年报原件。';}
    catch {note.textContent='未能保存海报，请重试或改用动态网页。';}
    finally {png.disabled=saving=false;}
  };
  html.onclick=()=>download(new Blob([publicHtml(card)],{type:'text/html;charset=utf-8'}),card,'html');
}
$('share').onclick=share;
paint();
})();
