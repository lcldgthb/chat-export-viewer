// Observable thinking / learning signals: deterministic phrase rules over main-line user text,
// with verbatim short quotes taken from the unmodified original message.

export const SIGNAL_GROUPS = {
  thinking: '思维方式观察',
  learning: '学习习惯观察',
};

const COUNTER_PRINCIPLE = /(?:只|只要|只需)(?:给|要|说)?(?:我)?(?:结论|答案)|不要(?:解释|讲|说)|不用(?:解释|讲|说)|别(?:解释|讲|说)|无需(?:解释|讲|说)|只要答案|直接给答案|不要说原理|别讲原理|no explanation|just (?:give me )?(?:the )?answer|skip the explanation|don'?t explain/i;

const SIGNALS = [
  {
    id: 'ask_principle', group: 'thinking', label: '追问原理',
    observable: '用“为什么 / 原理 / 机制 / 如何工作”等措辞追问原因或机制',
    strong: /原理|底层(?:机制|实现|原理|逻辑)?|机制|本质|如何(?:工作|运行|实现)|怎么(?:工作|运行|实现)|how does .{0,40} work|how do .{0,40} work|under the hood|first principles/i,
    why: /为什么|为何|\bwhy\b/i,
    whyError: /为什么.{0,16}(?:报错|出错|错误|失败|崩溃|异常|不通过|不能|无法|没反应|不生效)|why.{0,24}(?:error|fail|crash|not work|broken)/i,
    patterns: [/原理|底层(?:机制|实现|原理|逻辑)?|机制|本质|如何(?:工作|运行|实现)|怎么(?:工作|运行|实现)|how does .{0,40} work|under the hood/i, /为什么|为何|\bwhy\b/i],
    limits: '只统计主线上用户自己发出的、含“为什么 / 原理 / 机制”等明确措辞的消息；报错“原因”排查不计入；一条消息多次出现只计一次；不代表全部提问。',
    suggestion: '看完解释后先合上回答，用自己的话复述一遍机制，再请对方只指出其中一个漏洞。',
  },
  {
    id: 'ask_check', group: 'thinking', label: '要求验证',
    observable: '明确要求验证、找反例或检查边界条件',
    patterns: [/验证|核对|找.{0,4}反例|反例|边界(?:条件|情况|用例)|检查.{0,12}(?:是否|对不对|有没有|正确)|对不对|是否正确|是否成立|是否准确|verify|validate|counterexample|edge case|sanity check/i],
    negated: /(?:无需|不用|不需要|不必|不要|别|取消|跳过)(?:再)?(?:验证|检查|核对|证明)|no need to (?:verify|check)|don'?t (?:verify|check)/gi,
    limits: '只统计明确要求验证、找反例或检查边界的表达；“无需验证”等否定请求不计入；不代表回答真的被验证过。',
    suggestion: '在提问前先自己写出一个预期反例或边界输入，再对照对方给出的检查结果。',
  },
  {
    id: 'compare_options', group: 'thinking', label: '比较方案',
    observable: '要求比较多个方案的优缺点或差异',
    patterns: [/比较|对比|优缺点|优劣|各自(?:的)?(?:优点|缺点|特点|优势)|哪个(?:更|好|合适|适合)|哪种(?:更|好|合适)|区别(?:是|在哪|是什么)|有何不同|异同|(?:\bvs\.?\b|\bversus\b)|trade-?offs?|pros and cons|compare|comparison|which is better/i],
    limits: '只统计明确要求比较多个选项的表达；只谈到一个选择不推断已经做出决策。',
    suggestion: '在比较前先写下自己最看重的两个标准，再对照回答检查是否遗漏了取舍条件。',
  },
  {
    id: 'ask_practice', group: 'learning', label: '索要练习',
    observable: '要求出题、考自己或提供练习题',
    patterns: [/(?:出|给|来)(?:一|几|两|三|\d+)?道.{0,14}(?:题|练习)|出一道|出题|考我|考考我|练习题|练习一下|刷题|小测|测验我|测试一下我|quiz me|give me .{0,20}(?:problem|question|exercise)|practice (?:problem|question)|exercises?\b/i],
    limits: '只统计索要练习的表达；索题不代表完成练习，也不代表已经掌握。',
    suggestion: '拿到题目后先独立写出思路和答案再核对，并把做错的题记下来留到下次复习。',
  },
  {
    id: 'request_review', group: 'learning', label: '主动复习',
    observable: '要求复习、抽查或回顾之前学过的内容',
    patterns: [/(?:帮我|带我|陪我|请帮我|让我|我要|我想|开始|安排)(?:一下|下)?(?:复习|温习)|(?:复习|温习)(?:一下|下)(?:吧|吗|$|[。！!？?])|抽查(?:一下|下)?(?:我|上次|之前)?|帮我回顾|回顾一下|上次(?:学|讲|说)的|之前(?:学|讲)的|艾宾浩斯|review (?:my|what)|quiz me on (?:what|last)|recall (?:what|the)/i],
    limits: '只统计主动要求复习或抽查的表达；不推断已经记住内容，也不代表实际学习时长。',
    suggestion: '复习前先合上资料回忆要点，再对照抽查结果标出遗忘点，并在下一次只复习这些点。',
  },
  {
    id: 'attempt_feedback', group: 'learning', label: '自述尝试并请求反馈',
    observable: '自述“我试过 / 我的解法 / 请检查我的推导”等',
    patterns: [/我(?:已经)?(?:试过|尝试过|试了|推导过?|算过|实现过|练过)|我写了(?:一个|一段|个)?(?:代码|解法|实现|函数|程序|推导)|我的(?:解法|答案|推导|代码|思路|实现|做法)|请(?:检查|看看|批改|评价|点评)(?:一下)?我的|i (?:tried|attempted|implemented|solved)|my (?:solution|answer|derivation|code|approach)|check my /i],
    limits: '只统计自述尝试、展示自己的解法并请求反馈的表达；题干、代码和助手自述不能单独证明本人独立完成。',
    suggestion: '提交前把“我的思路—卡住的位置—希望检查的点”写成三句话，便于获得针对性反馈。',
  },
];

const SENSITIVE = /(?:sk-[A-Za-z0-9_-]{10,}|Bearer\s+[A-Za-z0-9._-]{10,}|(?:api[_-]?key|password|passwd|secret|access[_-]?token)\s*[:=：]\s*\S{6,}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\b1[3-9]\d{9}\b|AKIA[0-9A-Z]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i;

function testSignal(signal, text) {
  if (signal.negated) {
    const stripped = text.replace(signal.negated, ' ');
    return signal.patterns.some(re => re.test(stripped));
  }
  if (signal.id === 'ask_principle') {
    if (COUNTER_PRINCIPLE.test(text)) return false;
    if (signal.strong.test(text)) return true;
    return signal.why.test(text) && !signal.whyError.test(text);
  }
  return signal.patterns.some(re => re.test(text));
}

function globalRegex(re) {
  return new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
}

function windowQuote(rawText, index, matchLen) {
  const boundaries = '\n。！？!?；;';
  let start = 0;
  for (let i = index - 1; i >= 0; i--) {
    if (boundaries.includes(rawText[i])) { start = i + 1; break; }
  }
  let end = rawText.length;
  for (let i = index + matchLen; i < rawText.length; i++) {
    if (boundaries.includes(rawText[i])) { end = i + (rawText[i] === '\n' ? 0 : 1); break; }
  }
  let quote = rawText.slice(start, end).trim();
  if (quote.length > 80) {
    let s = Math.max(start, index - 20);
    let e = Math.min(rawText.length, index + matchLen + 24);
    if (s > 0 && /[\uDC00-\uDFFF]/.test(rawText[s])) s--;
    if (e < rawText.length && /[\uD800-\uDBFF]/.test(rawText[e - 1])) e++;
    quote = rawText.slice(s, e).trim();
  }
  return quote;
}

/**
 * Find a short contiguous quote in the original text that matches one of the signal patterns.
 * Only slices listed in `segments` (the text that survived cleaning) are searched, so evidence can
 * never come from blockquotes, code fences, transcripts or pasted material that was excluded.
 */
export function quoteFor(rawText, patterns, segments) {
  if (!rawText) return null;
  const ranges = Array.isArray(segments) && segments.length
    ? segments
    : [{ start: 0, end: rawText.length }];
  for (const range of ranges) {
    const start = Math.max(0, Math.min(rawText.length, range.start));
    const end = Math.max(start, Math.min(rawText.length, range.end));
    const slice = rawText.slice(start, end);
    if (!slice) continue;
    for (const pattern of patterns) {
      const re = globalRegex(pattern);
      let m, tries = 0;
      while ((m = re.exec(slice)) && tries < 20) {
        tries++;
        if (!m[0]) { re.lastIndex++; continue; }
        const quote = windowQuote(slice, m.index, m[0].length);
        if (quote && quote.length >= 2 && slice.includes(quote) && rawText.includes(quote) && !SENSITIVE.test(quote)) return quote;
      }
    }
  }
  return null;
}

function selectEvidence(candidates, limit = 3) {
  const selected = [];
  const seenConv = new Set();
  for (const c of candidates) {
    if (selected.length >= limit) break;
    if (seenConv.has(c.conversationId)) continue;
    selected.push(c); seenConv.add(c.conversationId);
  }
  for (const c of candidates) {
    if (selected.length >= limit) break;
    if (!selected.includes(c)) selected.push(c);
  }
  return selected;
}

export function observe(normalized) {
  const users = normalized.users;
  const observations = [];
  for (const signal of SIGNALS) {
    const hits = users.filter(u => u.analysisText && testSignal(signal, u.analysisText));
    const candidates = [];
    for (const u of hits) {
      const quote = quoteFor(u.rawText, signal.patterns, u.segments);
      if (quote) candidates.push({ conversationId: u.conversationId, nodeId: u.nodeId, date: u.date, page: u.page, anchor: u.anchor, quote });
    }
    const evidence = selectEvidence(candidates);
    const conversationCount = new Set(hits.map(u => u.conversationId)).size;
    const dateCount = new Set(hits.map(u => u.date).filter(Boolean)).size;
    const multiDay = conversationCount >= 2 && dateCount >= 2;
    let statement, suggestion;
    if (hits.length === 0) {
      statement = '未发现明确信号（0 次）。';
      suggestion = null;
    } else if (multiDay) {
      statement = `在 ${conversationCount} 段对话的 ${dateCount} 个日期中，共 ${hits.length} 次${signal.observable}。`;
      suggestion = signal.suggestion;
    } else {
      statement = `仅在 ${conversationCount} 段对话的 ${dateCount} 个已知日期中出现 ${hits.length} 次，属于一次性或有限证据，暂不视为重复模式。`;
      suggestion = '当前证据不足，不据此下结论；下次遇到类似场景时，留意自己是否再次出现这一行为并留下记录。';
    }
    const observation = {
      id: signal.id,
      group: signal.group,
      label: signal.label,
      observable: signal.observable,
      count: hits.length,
      conversationCount,
      dateCount,
      multiDay,
      evidence,
      evidenceTotal: candidates.length,
      limits: signal.limits,
      statement,
      suggestion,
    };
    if (signal.id === 'ask_principle') {
      const counterHits = users.filter(u => u.analysisText && COUNTER_PRINCIPLE.test(u.analysisText));
      const counterCandidates = [];
      for (const u of counterHits) {
        const quote = quoteFor(u.rawText, [COUNTER_PRINCIPLE], u.segments);
        if (quote) counterCandidates.push({ conversationId: u.conversationId, nodeId: u.nodeId, date: u.date, page: u.page, anchor: u.anchor, quote });
      }
      observation.counterEvidence = selectEvidence(counterCandidates, 2);
      observation.counterCount = counterHits.length;
    }
    observations.push(observation);
  }
  return observations;
}

export { SIGNALS, COUNTER_PRINCIPLE };
