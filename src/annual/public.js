// This code also runs in the exported file. Its only input is the small public projection.
function postcard(card, canvas, image) {
  canvas.width=1080; canvas.height=1920;
  const g=canvas.getContext('2d');
  const palettes={
    original:['#f2efff','#7046a0','#30254b','白龙年鉴'],
    dragon:['#111433','#ffda94','#f4eeff','白龙来信'],
    cinema:['#260e12','#ffcf86','#fff5d9','放映厅'],
    quest:['#063437','#ffe597','#efffed','奇幻冒险'],
    orbit:['#0a1033','#a2e6ff','#edf4ff','数据宇宙'],
  };
  const [bg,ink,white,name]=palettes[card.theme];
  g.fillStyle=bg; g.fillRect(0,0,1080,1920);
  if(card.theme==='original') {
    g.save();
    g.globalCompositeOperation='multiply';
    g.drawImage(image,0,0,1080,image.naturalHeight*1080/image.naturalWidth);
    g.restore();
    g.fillRect(0,1047,1080,873);
  } else g.drawImage(image,480,0,1056,1024,0,0,1080,1047);
  const fade=g.createLinearGradient(0,460,0,1047);
  fade.addColorStop(0,bg+'00'); fade.addColorStop(1,bg);
  g.fillStyle=fade; g.fillRect(0,460,1080,587);
  function text(str,y,size,color=white,weight=600) {
    g.fillStyle=color;
    g.textAlign='center'; g.font=weight+' '+size+'px "Microsoft YaHei", sans-serif';
    g.fillText(str,540,y,950);
  }
  text(card.year,925,166,ink,800);
  text('我和 ChatGPT 的这一年',1030,67);
  const rows=[[card.count,'条发言'],[card.chats,'段对话'],[card.days,'个活跃日'],[card.streak,'天连续活跃']];
  for(let i=0;i<4;i++) {
    g.save();g.translate(i%2===0?-238:238,Math.floor(i/2)*177);
    text(rows[i][0],1180,92,ink,700);text(rows[i][1],1235,36,white,400);g.restore();
  }
  text(card.badges.join('  ·  '),1540,43,ink);
  if(card.topics) text('常聊  '+card.topics.join('  /  '),1620,36);
  if(card.hours) text('常在  '+card.hours.join('、')+'  发言',1690,36);
  g.fillStyle=ink;g.fillRect(400,1760,280,2);
  text((card.demo?'虚构示例   ·   ':'')+'LocalChatArchive   /   '+name,1835,33,ink,400);
  if(credit(card.theme)) text(credit(card.theme),1890,27,white,400);
}

function credit(theme) {
  return theme==='original' ? '非官方 GPT 白龙娘 · 立绘 ZipZipPipe' :
    theme==='dragon' ? 'AI 同人插画 · 角色设计 ZipZipPipe' : '';
}

// Single-file, offline mini-story. No links back to the private archive.
function publicStory({card,art}) {
  const pages = [
    [card.year,'我和 ChatGPT 的这一年'],
    [card.count+' 条','在 '+card.chats+' 段对话中发出的消息'],
    [card.days+' 天','留下足迹，最长连续活跃 '+card.streak+' 天'],
  ];
  if(card.topics) pages.push([card.topics.join('、'),'经常聊起的领域']);
  if(card.hours) pages.push([card.hours.join('、'),'最常发言的时段']);
  for (const b of card.badges) pages.push([b,'年度徽章']);
  const title=document.querySelector('h1'), label=document.querySelector('p'), counter=document.querySelector('small');
  const [prev,next,save]=document.querySelectorAll('button');
  const image=document.querySelector('img');
  image.src=art;
  if(credit(card.theme)) {
    const byline=document.createElement('small');
    byline.style.cssText='margin-top:24px;font-size:14px';
    byline.textContent=credit(card.theme);
    document.querySelector('main').append(byline);
  }
  let index=0;
  function show(i) {
    index=(i+pages.length)%pages.length;
    title.textContent=pages[index][0]; label.textContent=pages[index][1];
    counter.textContent=(card.demo?'虚构示例 · ':'')+'LocalChatArchive    /    '+(index+1)+'  ·  '+pages.length;
    next.textContent=index===pages.length-1?'重播':'下一页';
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      title.animate([{opacity:0,transform:'translateY(22px)'},{opacity:1,transform:'none'}],{duration:600});
  }
  prev.onclick=()=>show(index-1); next.onclick=()=>show(index+1);
  document.onkeydown=e=>{ if(e.key==='ArrowLeft') prev.click(); if(e.key==='ArrowRight') next.click(); };
  save.onclick=async()=>{
    await image.decode();
    const c=document.createElement('canvas');postcard(card,c,image);
    const link=document.createElement('a');link.download=card.year+'.png';link.href=c.toDataURL();link.click();
  };
  show(0);
}
