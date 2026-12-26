import { DOMAIN_LABELS, PURPOSE_LABELS } from '../insights/classify.mjs';
import { observe } from '../insights/observe.mjs';
import { aggregate } from '../insights/aggregate.mjs';
import { redactUserMessage, containsSensitiveSpan } from '../ai/redact.mjs';
import { pickQuote } from '../ai/evidence.mjs';

const difference = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
const byTime = (a,b) => a.timestamp - b.timestamp;
const phrases = [
  ['为什么', /为什么|为何|\bwhy\b/i], ['谢谢', /谢谢|多谢|感谢|\bthanks?\b|\bthank you\b/i],
  ['继续', /继续|接着|\bcontinue\b/i], ['帮我', /帮我|帮忙|\bhelp me\b/i],
  ['请', /请(?!求)|\bplease\b/i], ['怎么', /怎么|如何|\bhow\b/i], ['举个例子', /举.{0,2}例|例如|for example/i],
];
const stop = new Set('我的 你的 一遍 这段 点钟 再次 我们 已经 这个 怎么 如何 什么 一下 这个 那个 帮我 请问 帮忙 可以 是否 能不能 为什么 需要 现在 一个 问题 我们 你们 你能 然后 这些 他们 里面 这样 进行 解释 继续 谢谢 还有 请帮 我想 我在 不能 应该 具体 以下 这里 上面 使用 已经 开始 下面 给我 根据 还是 能够 通过 如果 请给 帮助 比如 想要 比较 the and this please explain can you what for why how help with could would are about from that make this your give have into'.split(' '));
const segmenter = new Intl.Segmenter('zh', {granularity:'word'});

function wordsOf(rows) {
  const counts = new Map();
  for (const {analysisText} of rows) {
    if (!analysisText || containsSensitiveSpan(analysisText)) continue;
    const found = new Set();
    for (const part of analysisText.toLowerCase().split(/(\bc\+\+|\bc#|\bnode\.js\b)/g)) {
      if (/^(c\+\+|c#|node\.js)$/.test(part)) { found.add(part); continue; }
      for (const {segment:w, isWordLike} of segmenter.segment(part)) {
        if (isWordLike && /^[\p{L}]{2,18}$/u.test(w) && !stop.has(w)) found.add(w);
      }
    }
    for (const word of found) counts.set(word, (counts.get(word) || 0) + 1);
  }
  return rank([...counts].filter(([,n]) => n >= 2)).slice(0,8);
}

function rank(entries) {
  return entries.filter(([,value]) => value > 0).sort((a,b) => b[1] - a[1]);
}
function categories(rows, axis) {
  const names = axis === 'domain' ? DOMAIN_LABELS : PURPOSE_LABELS;
  const counts = Object.fromEntries(Object.keys(names).map(k => [k,0]));
  for (const u of rows) counts[u.label[axis]]++;
  return rank(Object.entries(counts).map(([id,n]) => [names[id], n]));
}
export function leaders(items) {
  const known = items.filter(([key]) => key !== '未确定');
  return known.filter(([,count]) => count === known[0][1]).map(([key]) => key);
}

function evidence(u) {
  const msg = redactUserMessage(u, 'local');
  return { at:u.localTime, page:u.page, anchor:u.anchor, quote:pickQuote({...msg,user:u}) };
}

function achievements(rows, days, streak, night, signals, domains, gap) {
  const badges = [];
  function earn(ok, title, reason) { if (ok) badges.push({title,reason}); }
  const byId = Object.fromEntries(signals.map(s=>[s.id,s]));
  const why = byId.ask_principle;
  earn(why.multiDay, '原理追问者', '在多个日期和会话追问原理，共 ' + why.count + ' 次');
  const counters = rows.filter(u=>/找反例|举反例|给.{0,3}反例|counterexample/i.test(u.analysisText));
  earn(new Set(counters.map(u=>u.date)).size >= 2 && new Set(counters.map(u=>u.conversationId)).size >= 2, '反例搜寻者','在多个日期和会话寻找反例');
  earn(streak >= 7,'连续打卡者','连续活跃 ' + streak + ' 天，达到 7 天');
  earn(gap >= 30,'旧题重访者','同一对话相隔 ' + gap + ' 天再问，达到 30 天');
  earn(domains.filter(([d,n])=>d!=='未确定' && n>=3).length >= 3 && days>=3, '多领域探索者','至少 3 个领域各有 3 次发言，且全年活跃至少 3 天');
  earn(night >= 5,'深夜探索者','至少 5 个日期曾在凌晨 0 至 5 点前发言');
  return badges;
}

function buildYear(year, rows, conversations, returns) {
  const {range, daily, hours, monthly} = aggregate({users:rows, conversations:[]});
  const days = rank(daily.map(d=>[d.date,d.count]));
  const peak = days[0][0];
  const onPeak = rows.filter(u=>u.date===peak);
  const deep = [...conversations.values()].sort((a,b)=>b.length-a.length);
  const longest = deep[0];
  const domains = categories(rows,'domain');
  const signals = observe({users:rows});
  const night = rows.filter(u=>u.hour < 5);
  const gap = returns?.days || 0;
  const badges = achievements(rows,range.activeDays,range.longestStreak,new Set(night.map(u=>u.date)).size,signals,domains,gap);
  const periods = Array.from({length:4}, (_,i)=>{
    const group = rows.filter(u=>Math.floor((+u.date.slice(5,7)-1)/3)===i);
    return {name:'Q'+(i+1), count:group.length, topics:leaders(categories(group,'domain')), goals:leaders(categories(group,'purpose'))};
  });
  // A continuation is any message after the first in the same conversation and year.
  // It is measurable even when the export has no session or usage-duration data.
  const depth = {
    continuations: rows.length - deep.length,
    multi: deep.filter(chat=>chat.length>1).length,
    ten: deep.filter(chat=>chat.length>=10).length,
    returning: deep.filter(chat=>chat[0].date!==chat.at(-1).date).length,
  };
  const late = night.reduce((best,u)=>!best || u.localTime.slice(11)>best.localTime.slice(11) ? u : best,null);
  const fragments = domains.filter(([name])=>name!=='未确定').slice(0,6).map(([name,count])=>{
    const hits=rows.filter(u=>DOMAIN_LABELS[u.label.domain]===name);
    return {name,count,days:new Set(hits.map(u=>u.date)).size,first:hits[0].date,last:hits.at(-1).date};
  });
  const radar=signals.map(({id,label,count,dateCount})=>({id,label,count,days:dateCount}));
  const start = rows[0], end = rows.at(-1);
  return {
    year, count:rows.length, chats:deep.length, characters:rows.reduce((sum,u)=> sum + Array.from(u.rawText).length,0),
    first:evidence(start), last:evidence(end), start:start.date, end:end.date,
    depth,fragments,radar,nightDays:new Set(night.map(u=>u.date)).size,late:late && evidence(late),
    days:range.activeDays, streak:range.longestStreak, night:night.length,
    calendar:daily.map(d=>d.count), months:monthly.map(m=>[m.month.slice(5)+' 月',m.count]),
    hours:hours.map(h=>[h.hour+' 时',h.count]), peak:{date:peak, count:onPeak.length, ties:leaders(days).length,
      topics:leaders(categories(onPeak,'domain')), sample:evidence(onPeak.find(u=>u.analysisText)||onPeak[0])},
    longest:{count:longest.length, ties:deep.filter(list=>list.length===longest.length).length, first:evidence(longest[0]),
      last:evidence(longest.at(-1)), days:difference(longest[0].date,longest.at(-1).date)},
    revisit:returns && {days:gap,first:evidence(returns.prev),last:evidence(returns.next)},
    domains, purposes:categories(rows,'purpose'), periods,
    keywords:wordsOf(rows),
    phrases:rank(phrases.map(([word,re])=>[word, rows.filter(u=>re.test(u.cleanReason==='referential'?u.rawText:u.analysisText)).length])),
    signals:signals.filter(s=>s.count).map(s=>[s.label,s.count]), badges,
  };
}

// Attribute each return to the date of the new message, including across New Year.
export function computeAnnual(normalized, labels) {
  const dated = normalized.users.map((u,i)=>({...u,label:labels[i]})).filter(u=>u.date).sort(byTime);
  const buckets = new Map(), previous = new Map();
  for (const u of dated) {
    const year = u.date.slice(0,4);
    if (!buckets.has(year)) buckets.set(year,{rows:[],chats:new Map(),revisit:null});
    const bucket = buckets.get(year);
    bucket.rows.push(u);
    const key = u.conversationId;
    if (!bucket.chats.has(key)) bucket.chats.set(key,[]);
    bucket.chats.get(key).push(u);
    const prev = previous.get(key);
    if (prev) {
      const days = difference(prev.date,u.date);
      if (days > (bucket.revisit?.days || 0)) bucket.revisit = {days,prev,next:u};
    }
    previous.set(key,u);
  }
  const years = [...buckets].map(([year,b])=>buildYear(year,b.rows,b.chats,b.revisit));
  for (const y of years) {
    const prev = buckets.get(String(Number(y.year)-1));
    // Last known day is a conservative cutoff. Do not infer activity after export.
    const until = y === years.at(-1) ? y.end.slice(5) : '12-31';
    y.comparison = prev ? {until, previous:prev.rows.filter(u=>u.date.slice(5)<=until).length} : null;
  }
  return {schemaVersion:1, timezone:normalized.timezone, dated:dated.length, unknownTime:normalized.quality.unknownTime,
    first:dated.length ? evidence(dated[0]) : null, years};
}
