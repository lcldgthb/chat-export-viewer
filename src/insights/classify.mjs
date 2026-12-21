// Rule-based, model-free two-axis classification (domain + purpose).
// Rules are transparent phrase/regex tables with weights; high-specificity terms outrank generic ones,
// ties and text without evidence become "unknown". Nothing here calls a model or network.

export const RULE_VERSION = 'lc-rules-1.0';
export const DOMAINS = ['code', 'math', 'study', 'career', 'writing', 'life', 'unknown'];
export const PURPOSES = ['explain', 'debug', 'practice', 'verify', 'make', 'plan', 'unknown'];

export const DOMAIN_LABELS = {
  code: '编程与工程', math: '数学', study: '其他课程', career: '规划求职', writing: '写作', life: '生活事务', unknown: '未确定',
};
export const PURPOSE_LABELS = {
  explain: '理解原理', debug: '排错', practice: '练习', verify: '核验', make: '制作', plan: '规划', unknown: '未确定',
};

const DOMAIN_RULES = [
  // ---- code: programming & engineering ----
  { id: 'code.cpp', domain: 'code', weight: 4, re: /(?:^|[^A-Za-z0-9_])(?:c\+\+|cpp)(?![A-Za-z0-9_])/i },
  { id: 'code.c_language', domain: 'code', weight: 3, re: /(?:^|[^A-Za-z0-9_])c\s*语言/i },
  { id: 'code.compile_error', domain: 'code', weight: 4, re: /编译(?:报错|错误|失败|不过|器)|(?:链接|运行|段|语法)错误|segmentation fault|undefined reference|compile error|compiler error|syntax error|linker error/i },
  { id: 'code.programming', domain: 'code', weight: 3, re: /编程|代码|程序|源码|指针|引用|模板|泛型|STL|容器|迭代器|智能指针|互斥锁|自旋锁|条件变量|condition_variable|lock_guard|unique_lock|shared_ptr|unique_ptr|std::|死锁|线程|进程|协程|内存泄漏|内存池|多线程|并发|数据结构|链表|二叉树|哈希表|红黑树|数据库|索引|事务|网络编程|套接字|socket|Linux|Git|Docker|Python|Java(?:Script)?|TypeScript|Rust|HTML|CSS|SQL|接口|API|函数|递归|排序|算法|报错|异常|调试|debug|重构|单元测试|正则表达式/i },
  { id: 'code.english', domain: 'code', weight: 3, re: /\b(?:python|javascript|typescript|java|c\+\+|rust|golang|sql|html|css|react|vue|node\.?js|linux|git|docker|api|sdk|bug|debug|refactor|compiler|runtime|thread|mutex|pointer|algorithm|data structure|database|server|backend|frontend|graphql|microservice)\b/i },
  { id: 'code.tech_acronyms', domain: 'code', weight: 3, re: /\b(?:REST|GraphQL|HTTP|HTTPS|JSON|SQL|API|SDK|TCP|UDP|IPC|JWT|CORS)\b/ },

  // ---- math ----
  { id: 'math.core', domain: 'math', weight: 4, re: /数学|微积分|线性代数|概率论|数论|拓扑|复变|实变|离散数学|高等数学|高数/i },
  { id: 'math.terms', domain: 'math', weight: 3, re: /极限|导数|偏导|积分|微分|矩阵|行列式|向量空间|特征值|不等式|方程组|级数|收敛|发散|数列|三角函数|多项式|概率|期望|方差|定理|引理|证明题|洛必达|泰勒|夹逼|中值定理|拉格朗日|calculus|integral|derivative|differential equation|eigenvalue|linear algebra|probability|theorem|lemma|converge|inequality|polynomial|geometry|algebra/i },

  // ---- study: other courses & study activities ----
  { id: 'study.core', domain: 'study', weight: 3, re: /课程|考试|复习|作业|笔记|知识点|老师|上课|课堂|教材|课本|背诵|单词|英语|四级|六级|雅思|托福|考研|期末|期中|绩点|学分|保研|课程设计|文献|实验报告|物理|化学|生物|地理|语文|历史课|历史题|历史学|政治课|政治题|政治学|exam|homework|course|lecture|semester|university|college/i },
  { id: 'study.paper', domain: 'study', weight: 2, re: /论文|文献综述|开题报告|答辩|thesis/i },

  // ---- career ----
  { id: 'career.core', domain: 'career', weight: 4, re: /简历|面试|实习|求职|招聘|秋招|春招|校招|就业|内推|笔试|薪资|岗位|职业规划|职业发展|resume|interview|internship|job|career|salary/i },
  { id: 'career.offer', domain: 'career', weight: 3, re: /\boffer\b|工作机会|职业选择|行业前景/i },

  // ---- writing ----
  { id: 'writing.core', domain: 'writing', weight: 4, re: /润色|改写|重写|写作|作文|散文|文案|摘要|翻译|措辞|语病|标点|文章结构|proofread|rewrite|paraphrase|translation|translate|essay|copywriting/i },
  { id: 'writing.soft', domain: 'writing', weight: 2, re: /文章|标题|邮件|演讲稿|周报|读后感|书评|影评|论文|blog|article|email|speech/i },

  // ---- life ----
  { id: 'life.core', domain: 'life', weight: 4, re: /做饭|菜谱|食谱|旅游|旅行|攻略|健身|减肥|健康|睡眠|失眠|养生|租房|搬家|理财|存钱|省钱|购物|天气|穿搭|护肤|感冒|发烧|医院|看病|体检|宠物|养猫|养狗|recipe|travel|itinerary|fitness|workout|diet|health|sleep|rent|budget|shopping|weather|skincare|doctor/i },
  { id: 'life.soft', domain: 'life', weight: 2, re: /电影|音乐|游戏|综艺|动漫|咖啡|餐厅|美食|movie|music|game|anime|restaurant|food/i },
];

const PURPOSE_RULES = [
  { id: 'purpose.practice', purpose: 'practice', weight: 5, re: /(?:出|给|来)(?:一|几|两|三|\d+)?道.{0,14}(?:题|练习)|出一道|出题|考我|考考我|练习题|练习一下|刷题|小测|测验我|测试一下我|quiz me|give me .{0,20}(?:problem|question|exercise)|practice (?:problem|question)|exercises?\b/i },
  { id: 'purpose.debug', purpose: 'debug', weight: 5, re: /报错|出错|错误|排查|调试|debug|修复|修一下|崩溃|闪退|不通过|运行不了|跑不起来|无法运行|编译失败|编译不过|哪里错|错在哪|怎么改|不生效|没反应|异常|crash|fix\b|troubleshoot|not working/i },
  { id: 'purpose.verify', purpose: 'verify', weight: 4, re: /验证|核对|检查|对不对|是否正确|是否成立|是否准确|找反例|反例|边界条件|边界情况|有没有问题|确认一下|verify|validate|check (?:this|my|whether)|is (?:this|it) correct|counterexample|edge case/i },
  { id: 'purpose.explain', purpose: 'explain', weight: 4, re: /为什么|为何|原理|解释|怎么理解|如何理解|机制|本质|怎么工作|如何工作|是怎么|是什么|有什么区别|区别是|含义|\bwhy\b|how does .{0,40} work|how do .{0,40} work|explain|what is|what are the (?:differences|advantages|pros)|what's the difference|pros and cons|比较|对比|优缺点|优劣|\bcompare\b|\bcomparison\b|under the hood/i },
  { id: 'purpose.make', purpose: 'make', weight: 3, re: /帮我写|写一个|写一段|写个|实现一个|实现一下|用.{0,12}实现|生成一个|生成一段|制作|设计一个|创建一个|做一个|改写|润色|翻译|总结一下|列一个|给我一个.{0,10}(?:模板|例子|示例)|write (?:a|an|me)|implement|create (?:a|an)|generate|build (?:a|an)|rewrite|translate|summarize|design (?:a|an)/i },
  { id: 'purpose.plan', purpose: 'plan', weight: 3, re: /规划|计划|路线图|学习路线|怎么学|如何学|时间表|安排|怎么准备|如何准备|方案|建议|推荐.{0,10}(?:书|课程|路线|方法)|先学什么|复习(?:计划|规划|安排)|roadmap|study plan|schedule|how to (?:learn|prepare)|recommend/i },
];

const FENCE_OPEN = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const TRANSCRIPT_LINE = /^[ \t]*(?:user|assistant|system|chatgpt|human|ai|用户|助手|系统|提问|回答|问|答)\s*[:：]/i;
const QUOTED_ONLY_LINE = /^[ \t]*(?:"[^"\n]*"|“[^”\n]*”|「[^」\n]*」|『[^』\n]*』|(?:他说|她说|某人说|原文|引用)\s*[:：].*)$/;
const REFERENTIAL = /^(?:继续|继续吧|接着|接着来|然后呢|然后|好的?|嗯+|哦+|行|可以|是|是的|对|对呀|谢谢|多谢|好|ok|okay|yes|no|continue|go on|next|thanks|thx)[\s。.!！?？~～…]*$/i;
const REQUEST_CUE = /[?？]|请(?!求)|帮我|帮忙|为什么|为何|怎么|如何|什么|能否|是否|区别|比较|解释|证明|求解|写一|写个|给一|给个|出题|出一道|检查|验证|核对|分析|讲讲|说说|总结|规划|建议|哪个|哪些|多少|吗|which|what|how|why|can you|could you|please|explain|compare|write|help|give/i;

/**
 * Strip code fences, blockquotes, transcript lines and quoted-only lines so that only the
 * user's own request text is classified. Returns { text, reason }.
 */
export function cleanUserText(rawText, flags = {}) {
  const raw = String(rawText ?? '');
  if (!raw.trim()) return { text: '', reason: flags.hasImage ? 'image_only' : 'empty', segments: [] };
  // Split into lines while keeping offsets in the ORIGINAL raw string, so evidence stays verbatim.
  const lineInfos = [];
  let pos = 0;
  while (pos <= raw.length) {
    const nl = raw.indexOf('\n', pos);
    const lineEnd = nl === -1 ? raw.length : nl;
    let textEnd = lineEnd;
    if (textEnd > pos && raw[textEnd - 1] === '\r') textEnd--;
    lineInfos.push({ text: raw.slice(pos, textEnd), start: pos, end: textEnd });
    if (nl === -1) break;
    pos = nl + 1;
  }
  const kept = [];
  let fence = null;
  for (const li of lineInfos) {
    const line = li.text;
    if (fence) {
      const close = new RegExp('^[ \\t]*' + (fence.ch === '`' ? '`' : '~') + '{' + fence.len + ',}[ \\t]*$');
      if (close.test(line)) fence = null;
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = { ch: open[1][0], len: open[1].length };
      continue;
    }
    if (/^[ \t]*>/.test(line)) continue;
    if (TRANSCRIPT_LINE.test(line)) continue;
    if (QUOTED_ONLY_LINE.test(line)) continue;
    kept.push(li);
  }
  const text = kept.map(l => l.text).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) return { text: '', reason: 'quoted_or_code_only', segments: [] };
  if (REFERENTIAL.test(text)) return { text: '', reason: 'referential', segments: [] };
  if (text.length > 800) {
    // Keep only the user's own short request sentences; remember each kept sentence's raw range.
    const parts = [];
    const segments = [];
    let total = 0;
    for (const li of kept) {
      const sentenceRe = /[^。！？!?；;]+[。！？!?；;]?/g;
      let m;
      while ((m = sentenceRe.exec(li.text))) {
        const sentence = m[0];
        const trimmed = sentence.trim();
        if (!trimmed) continue;
        if (trimmed.length > 240 || !REQUEST_CUE.test(trimmed)) continue;
        if (total + trimmed.length > 1200) break;
        const lead = sentence.indexOf(trimmed);
        const start = li.start + m.index + lead;
        segments.push({ start, end: start + trimmed.length });
        parts.push(trimmed);
        total += trimmed.length + 1;
      }
    }
    if (!parts.length) return { text: '', reason: 'pasted_material', segments: [] };
    return { text: parts.join(' ').trim(), reason: null, segments };
  }
  return { text, reason: null, segments: kept.map(l => ({ start: l.start, end: l.end })) };
}

function pickAxis(text, rules, axis, unknownId) {
  const scores = new Map();
  const hits = new Map();
  for (const rule of rules) {
    if (!rule.re.test(text)) continue;
    const key = rule[axis];
    scores.set(key, (scores.get(key) || 0) + rule.weight);
    if (!hits.has(key)) hits.set(key, []);
    hits.get(key).push(rule.id);
  }
  let best = null, bestScore = 0, tie = false;
  for (const [key, score] of scores) {
    if (score > bestScore) { best = key; bestScore = score; tie = false; }
    else if (score === bestScore) tie = true;
  }
  if (!best) return { value: 'unknown', rule: 'none:no_match', uncertain: true };
  if (tie) return { value: 'unknown', rule: `${axis}.tie:${[...hits.keys()].sort().join('+')}`, uncertain: true };
  return { value: best, rule: hits.get(best).join('+'), uncertain: false };
}

/** Classify one normalized user message (uses analysisText, never page HTML). */
export function classifyUser(user) {
  const text = user.analysisText || '';
  const base = {
    sourceKey: `${user.conversationId}#${user.nodeId}`,
    conversationId: user.conversationId,
    nodeId: user.nodeId,
    messageId: user.messageId,
    date: user.date || '',
    time: user.localTime || '',
    anchor: user.anchor,
    page: user.page,
  };
  if (!text) {
    const reason = user.cleanReason || 'empty';
    return {
      ...base,
      domain: 'unknown', domainRule: `none:${reason}`,
      purpose: 'unknown', purposeRule: `none:${reason}`,
      uncertain: [`domain:${reason}`, `purpose:${reason}`],
    };
  }
  const d = pickAxis(text, DOMAIN_RULES, 'domain', 'unknown');
  const p = pickAxis(text, PURPOSE_RULES, 'purpose', 'unknown');
  const uncertain = [];
  if (d.uncertain) uncertain.push(`domain:${d.rule.split(':')[0]}`);
  if (p.uncertain) uncertain.push(`purpose:${p.rule.split(':')[0]}`);
  return {
    ...base,
    domain: d.value, domainRule: d.rule,
    purpose: p.value, purposeRule: p.rule,
    uncertain,
  };
}

export { DOMAIN_RULES, PURPOSE_RULES };
