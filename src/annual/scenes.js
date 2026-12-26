// One self-contained renderer for offline and AI-enhanced yearbooks.
// All HTML-producing functions receive only fixed labels and computed values.
function annualStage(id,y,{esc,fmt,num,quote,stickers}) {
  const illustration=(key,alt)=>stickers?'<img alt="'+alt+'" class="sticker '+key+'" src="'+stickers[key]+'">':'';
  const sequence=(n,fn)=>Array.from({length:n},(_,j)=>fn(j)).join('');
  const point=(angle,r)=>{
    const a=(angle-90)*Math.PI/180;
    return [+(240+r*Math.cos(a)).toFixed(2),+(210+r*Math.sin(a)).toFixed(2)];
  };
  const svg=(label,body)=>`<svg class="plate" viewBox="0 0 480 420" role="img" aria-label="${esc(label)}">${body}</svg>`;
  const star=(x,y,r,j=0)=>`<g transform="translate(${x} ${y}) scale(${r/12})"><path class="glint" style="--j:${j}" d="M0 -14 Q1 -1 12 0 Q1 1 0 14 Q-1 1 -12 0 Q-1 -1 0 -14" fill="currentColor"/></g>`;
  const stars=sequence(17,j=>{
    const [x,y]=point(j*137,152+j%5*10);
    return star(x,y,3+j%4,j);
  });
  const halo=`<circle cx="240" cy="210" r="169" class="orbitLine"/><circle cx="240" cy="210" r="184" class="orbitDots"/>${stars}`;
  const headline=(v,suffix)=>`<div class="headline"><strong data-roll="${v}">${num(v)}</strong> ${suffix}</div>`;
  const fact=(k,v)=>`<span class="fact"><b>${num(v)}</b>${k}</span>`;
  const icons=[
    'M4 5h16v12H9l-5 4z M8 9h8 M8 13h5',
    'M5 8h14v12H5z M8 4v6 M16 4v6 M8 14l3 3 5-5',
    'M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z',
    'M3 6h18v10H9l-6 4z M8 10h8 M12 10v3',
    'M6 7H3l4-4 M3 7h11a5 5 0 0 1 0 10H6 M9 13l-4 4 4 4',
    'M19 15A9 9 0 0 1 8 4a9 9 0 1 0 11 11z M17 3v6 M14 6h6'
  ];
  const icon=j=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${icons[j]}"/></svg>`;
  const depth=y.depth;
  const hints=[];
  const control=(j,html,description,pos='')=>{
    hints[j]=description;
    return `<button type="button" data-pick="${j}" style="--j:${j};${pos}" aria-pressed="false" aria-label="${esc(description)}">${html}</button>`;
  };
  const stage=(lead,note,graphic,lines,initial=0)=>({lead:typeof lead==='function'?lead(initial):lead,detail:typeof lead==='function'?lead:null,note,graphic,lines,hints,initial});

  if(id===15){
    const pages=Math.ceil(y.characters/500);
    const side=sign=>`<g transform="translate(240 0) scale(${sign} 1)">
      <path d="M0 202 L170 150 L203 285 Q91 290 0 340Z" fill="#492b68" stroke="#ebba6f" stroke-width="5"/>
      ${sequence(8,j=>`<path class="leaf" style="--j:${j}" d="M0 188 Q74 ${155-j*10} 165 ${168-j*7} L191 ${280-j*6} Q77 ${273-j*6} 0 327Z" fill="url(#vellum)" stroke="#c69466" stroke-width="1.2"/>`)}
      ${sequence(5,j=>`<path class="pen" d="M23 ${198+j*21} Q87 ${150+j*20} ${138+j*4} ${153+j*19}" fill="none" stroke="#ad8466" stroke-width="2" pathLength="1"/>`)}
    </g>`;
    const art=svg('打开的年鉴与书页',`<defs><linearGradient id="vellum"><stop stop-color="#c8aa8a"/><stop offset=".13" stop-color="#fff8de"/><stop offset=".76" stop-color="#fffcf1"/><stop offset="1" stop-color="#efcc96"/></linearGradient></defs>
      ${halo}${side(-1)}${side(1)}<path d="M260 296l17 -9 8 67-12 -8-10 12z" fill="#b94856"/>${star(240,106,38)}${star(199,76,12,1)}${star(277,65,10,3)}`);
    return stage(headline(y.characters,'个字符')+`<p>如果每页排 500 个字符，<br>能装订成 <b>${num(pages)} 页</b>的年鉴。</p>`,
      '按发言里的文本字符换算，末页不足一页也计入。含粘贴的资料、代码和空白。',stickers?svg('读书星环',halo)+illustration('reading','白龙娘翻开年鉴'):art,
      ['如果把你发来的文字都印出来，会有多厚？','平均每个活跃日，你发来了 '+num(Math.round(y.characters/y.days))+' 个字符。']);
  }
  if(id===16){
    const levels=[['聊了不止一次',depth.multi],['跨日继续',depth.returning],['发言至少十次',depth.ten]];
    const art=svg('各类对话占当年对话数的比例',halo+levels.map(([,n],j)=>{
      const circle=`cx="240" cy="210" r="${142-29*j}" fill="none" stroke-width="17"`;
      return `<circle ${circle} stroke="currentColor" opacity=".1"/><circle ${circle} stroke="${['var(--amethyst)','var(--jade)','var(--amber)'][j]}" transform="rotate(-90 240 210)" pathLength="100" stroke-dasharray="${100*n/y.chats} 100" class="trace" style="--j:${j}"/>`;
    }).join('')+`<text x="240" y="212" class="dialValue">${num(y.chats)}</text><text x="240" y="237" class="dialSmall">段对话</text>`);
    return stage(headline(depth.continuations,'次继续发言')+`<div class="ringKey">${levels.map(([k,n])=>fact(k+' · 段',n)).join('')}</div>`,
      '每段对话当年的第一条之后再发一条，计一次。圆环按全部对话数计算，三类可以重叠。',art+illustration('chatting','白龙娘和对话气泡'),
      ['有的问题，一句根本讲不完。','有 '+depth.returning+' 段对话，你换了一天又接着聊。']);
  }
  if(id===17){
    const max=Math.max(...y.hours.map(h=>h[1]));
    const rays=sequence(24,j=>{
      const n=y.hours[j][1],r=69+86*n/max;
      return `<g transform="rotate(${15*j} 240 210)"><title>${j} 时 · ${n} 条</title>
        <path class="trace" style="--j:${j/3}" d="M240 141V${210-r}" stroke="${j<5?'var(--amber)':'var(--lunar)'}" stroke-width="12" stroke-linecap="round" pathLength="100" stroke-dasharray="100" opacity="${n?1:0}"/>
        <path d="M240 43v7" stroke="currentColor"/></g>`;
    });
    const art=svg('24 小时发言钟，外圈刻度从午夜开始顺时针排列',halo+rays+(stickers?'':`<path fill="#ffe0a3" d="M248 169a43 43 0 1 0 33 60 37 37 0 0 1-33-60"/>${star(264,192,13)}${star(280,177,6,1)}`)+
      [0,6,12,18].map(j=>{const [x,y]=point(j*15,194);return `<text class="dialSmall" x="${x}" y="${y+6}">${j} 时</text>`;}).join(''));
    return stage(headline(y.nightDays,'个凌晨')+`<p>零点到清晨五点前，你发来了 <b>${num(y.night)} 条</b>消息。</p>`,
      '琥珀色对应凌晨，柱长代表该小时发言数。'+quote(y.late),art+illustration('dream','白龙娘抱着月亮入睡'),
      ['哪几个小时，你最常来找我？','最长的那一束，落在你最常发言的时刻。']);
  }
  if(id===18){
    const list=y.fragments;
    const art=`<div class="mosaic tiles-${list.length}">${list.map(({name,count,first,last,days},j)=>
      control(j,`<i>0${j+1}</i><b>${esc(name)}</b><span>${num(count)} 条</span>`,
      `${name} · ${days} 个活跃日 · ${first===last?fmt(first):fmt(first)+' 至 '+fmt(last)}`)).join('')}</div>`;
    const unknown=y.domains.find(([name])=>name==='未确定')?.[1]||0;
    return stage(j=>`<p>按发言数排第 ${list.findIndex(f=>f.count===list[j].count)+1} 位</p><div class="gemTitle">${esc(list[j].name)}</div><p>有 <b>${num(list[j].count)} 条</b>发言，分布在 <b>${list[j].days} 天</b>里。</p>`,
      `按本地规则展示最多六个领域。${unknown?`另有 ${num(unknown)} 条未确定。`:""}碎片面积只用于排版。`,art,
      ['点一块碎片，看看你和这个话题相处了多久。','每个领域的起止日期，都来自这一年的发言。']);
  }
  if(id===19){
    const axes=y.radar, max=Math.max(...axes.map(a=>a.count));
    const labels=['追问原理','要求验证','比较方案','索要练习','主动复习','尝试后求评'];
    const poly=fn=>axes.map((a,j)=>point(j*60,fn(a)).join(',')).join(' ');
    const radius=a=>130*Math.sqrt(a.count/max);
    const mesh=sequence(4,j=>`<polygon points="${poly(()=>32.5*(j+1))}" fill="none" stroke="currentColor" opacity=".27"/>`)+
      axes.map((_,j)=>`<polyline points="240,210 ${point(j*60,130)}" stroke="currentColor" opacity=".35"/>`).join('');
    const art=svg('提问六维，由中心向外按匹配发言数的平方根绘制',
      `<defs><linearGradient id="shine" x2=".85" y2="1"><stop stop-color="#ffce81"/><stop offset=".49" stop-color="#ec89e7"/><stop offset="1" stop-color="#8289ff"/></linearGradient></defs>
      ${halo}${mesh}<g class="growShape"><polygon points="${poly(radius)}" fill="url(#shine)" fill-opacity=".79" stroke="#ffe2a0" stroke-width="2.4"/>
      ${axes.map((a,j)=>{const [x,y]=point(j*60,radius(a));return `<circle cx="${x}" cy="${y}" r="5" stroke="#ffc365" stroke-width="2" fill="white"/>`;}).join('')}</g>`)+
      axes.map((a,j)=>{
        const [x,y]=point(j*60,184);
        return control(j,`<b>${labels[j]}</b><span>${num(a.count)}</span>`,
          `${a.label} · ${num(a.count)} 条发言 · ${a.days} 天`,`left:${x/4.8}%;top:${y/4.2}%`);
      }).join('');
    const best=axes.findIndex(a=>a.count===max);
    return stage(j=>`<p>${axes[j].count===max?'最常出现的提问方式':'提问方式'} </p><div class="gemTitle">${labels[j]}</div><p>${axes[j].count?`在 <b>${axes[j].days} 天</b>里出现了 <b>${num(axes[j].count)} 次</b>。`:'今年的发言里没有匹配到相关措辞。'}</p>`,
      '按措辞统计，同一条发言可命中多项。半径按次数的平方根缩放，外圈是个人最高值。',art,
      ['点一个角，看看它在多少天里出现过。','每个方向都对应一种提问方式，图形不评价能力。'],best);
  }
  if(id===20){
    const medals=[['发言',y.count,'条','主线去重后的发言'],['活跃',y.days,'天','至少发过一条消息的日子'],['连续',y.streak,'天','最长连续活跃天数'],
      ['长谈',y.longest.count,'次','同一段对话里最多的发言次数'],['重逢',depth.returning,'段','在多个日期里继续的对话'],['夜航',y.nightDays,'天','凌晨五点前有发言的日子']];
    const art=`<div class="showcase">${medals.map(([k,n,u,d],j)=>control(j,`<b>${k}</b><i>${icon(j)}</i><span>${num(n)} ${u}</span>`,d+' · '+num(n)+' '+u)).join('')}</div>`;
    return stage(`<div class="gemTitle">${esc(y.badges[0]?.title||'对话收藏家')}</div><p>从 ${fmt(y.start)} 到 ${fmt(y.end)}，<br>这是你留下的六份纪念。</p><button class="primary" data-share>制作分享海报</button>`,
      '点击藏品可以看到统计依据。分享时请先检查预览。',art,['六份纪念里，你最想留住哪一个？','你写过的那些话，都能在本地档案里找到。']);
  }
}
