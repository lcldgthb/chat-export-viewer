// This code also runs in the exported file. Its only input is the small public projection.
function postcard(card, canvas, image) {
  canvas.width=card.wide?1920:1080; canvas.height=card.wide?1080:1920;
  const g=canvas.getContext('2d');
  const palettes={
    original:['#f2efff','#7046a0','#30254b','白龙年鉴'],
    dragon:['#111433','#ffda94','#f4eeff','白龙来信'],
    cinema:['#260e12','#ffcf86','#fff5d9','放映厅'],
    quest:['#063437','#ffe597','#efffed','奇幻冒险'],
    orbit:['#0a1033','#a2e6ff','#edf4ff','数据宇宙'],
  };
  const [bg,ink,white,name]=palettes[card.theme];
  const rows=[[card.count,'条发言'],[card.chats,'段对话'],[card.days,'个活跃日'],[card.streak,'天连续活跃']];
  const info=[];
  if(card.badges.length)info.push(card.badges.join('  ·  '));
  if(card.topics)info.push('常聊  '+card.topics.join('  /  '));
  if(card.hours)info.push('高峰  '+card.hours.map(h=>h.replace(' 时','')).join('、')+' 时');
  const byline=(card.demo?'虚构示例   ·   ':'')+'LocalChatArchive   /   '+name;
  if(card.wide){
    // The portrait has a white paper background. Keep the face and horns in frame.
    if(card.theme==='original'){
      const paper=g.createLinearGradient(0,0,1920,800);
      ['#ede6ff','#fffdf8','#eeeaff','#faf8ff'].forEach((c,j)=>paper.addColorStop(j/3,c));
      g.fillStyle=paper;g.fillRect(0,0,1920,1080);
      g.save();g.translate(1460,550);g.rotate(-.55);
      for(const [rx,ry,color] of [[510,510,'#b7a5df88'],[525,525,'#b7a5df55'],[715,198,'#c89f5c88']]){
        g.beginPath();g.ellipse(0,0,rx,ry,0,0,2*Math.PI);g.strokeStyle=color;g.lineWidth=2;g.stroke();
      }
      g.restore();
      g.save();g.globalCompositeOperation='multiply';
      g.drawImage(image,1020,38,880,880*image.naturalHeight/image.naturalWidth);
      g.restore();
      for(const [x,y,r] of [[1060,207,24],[1106,176,10],[1820,135,20],[989,847,14]]){
        g.beginPath();g.moveTo(x,y-r);
        g.quadraticCurveTo(x,y,x+r,y);g.quadraticCurveTo(x,y,x,y+r);
        g.quadraticCurveTo(x,y,x-r,y);g.quadraticCurveTo(x,y,x,y-r);
        g.fillStyle='#bb8e46';g.fill();
      }
    }else{
      const h=image.naturalHeight*1920/image.naturalWidth;
      g.drawImage(image,0,(1080-h)*.32,1920,h);
      const wash=g.createLinearGradient(0,0,1320,0);
      wash.addColorStop(0,bg);wash.addColorStop(.65,bg+'df');wash.addColorStop(1,bg+'00');
      g.fillStyle=wash;g.fillRect(0,0,1320,1080);
    }
    const bottom=g.createLinearGradient(0,815,0,1080);
    bottom.addColorStop(0,bg+'00');bottom.addColorStop(1,bg);
    g.fillStyle=bottom;g.fillRect(0,815,1920,265);
    function line(str,x,y,size,color=white,width=870,weight=600){
      g.fillStyle=color;g.font=weight+' '+size+'px "Microsoft YaHei",sans-serif';
      g.fillText(str,x,y,width);
    }
    line(byline,120,123,30,ink);
    g.fillStyle=ink;g.font='bold 196px Georgia,serif';g.fillText(card.year,110,360);
    line('我和 ChatGPT 的这一年',114,482,77);
    g.fillStyle=ink+'60';g.fillRect(120,548,858,2);
    rows.forEach(([n,unit],j)=>{
      const x=120+220*j;
      line(n.toLocaleString('zh-CN'),x,671,70,ink,195,700);
      line(unit,x,733,31,white,195,400);
    });
    info.forEach((s,j)=>line(s,120,843+j*58,32,ink,860,500));
    g.textAlign='right';line(credit(card.theme),1820,1032,25,white,700,400);
    return;
  }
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
  function text(str,y,size,color=white,weight=600,maxWidth=950) {
    g.fillStyle=color;
    g.textAlign='center'; g.font=weight+' '+size+'px "Microsoft YaHei", sans-serif';
    g.fillText(str,540,y,maxWidth);
  }
  text(card.year,925,166,ink,800);
  text('我和 ChatGPT 的这一年',1030,67);
  const space=(3-info.length)*32;
  for(let i=0;i<4;i++) {
    g.save();g.translate(i%2===0?-238:238,space+Math.floor(i/2)*(177+space));
    text(rows[i][0].toLocaleString('zh-CN'),1180,92,ink,700,420);text(rows[i][1],1235,36,white,400);g.restore();
  }
  info.forEach((s,j)=>text(s,1693-(info.length-j-1)*78,37,ink));
  g.fillStyle=ink;g.fillRect(400,1760,280,2);
  text(byline,1835,33,ink,400);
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
  save.textContent=card.wide?'保存横版海报':'保存竖版海报';
  save.onclick=async()=>{
    save.disabled=true;
    try {
      await image.decode();
      const c=document.createElement('canvas');postcard(card,c,image);
      await savePoster(c,card);
      save.textContent=card.wide?'保存横版海报':'保存竖版海报';
    } catch { save.textContent='保存失败，点击重试'; }
    finally {save.disabled=false;}
  };
  show(0);
}

function download(blob,card,ext){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download='ChatGPT-'+card.year+'-'+card.theme+(card.wide?'-16x9':'-9x16')+'.'+ext;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

async function savePoster(canvas,card){
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob)throw Error('PNG encoding failed');
  download(blob,card,'png');
}
