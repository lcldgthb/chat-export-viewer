# LocalChatArchive V2 独立复验与修复交接

**结论（基线 `c8e7dd0`）**　阶段 A、B、C、D 均已有实现。阶段 A 仍有选区和脱敏问题，V2 尚未通过独立验收。先修复并回归，暂缓用真实对话或付费接口联调。不要从头重做四个阶段。

## 给接手模型的任务

```text
在现有仓库继续修复 V2。先读本文件、docs/V2_HANDOFF.md 第 3–6 节及适用的 AGENTS.md。检查分支、当前 HEAD、工作区和暂存区，保留已有工作。先运行本文末尾的虚构数据脚本复现，再按 P0、P1、文档和全量回归的顺序处理。直接完成可执行的修复，不要停在方案。

把失败场景转成可持续运行的 test/ai-*.test.mjs 回归测试，保留原测试，不降低断言。按阶段小步验证并只做本地提交。不要接触私人导出、原图或真实密钥，不访问模型服务，不配置远端、不推送、不发布。演示图继续等待维护者提供。

最终更新 docs/V2_VERIFICATION.md，列出基线、每组修复、对应测试、实际命令、计数、退出码、未测项和本地提交。不要把无网络的假传输通过写成线上验证。若中断，记录最后通过项和下一项。
```

## 复验范围与证据

从 `git archive c8e7dd0` 导出干净副本，Windows、Node.js 24.15.0、npm 11.12.1、Chrome 159 无头。用 `npm ci --offline --ignore-scripts --no-audit --no-fund` 安装成功。仅处理仓库虚构例子和测试新建的虚构会话，AI 测试使用假凭据和内存传输。未测试真实服务、真实账单、私人导出或其他操作系统。

| 检查 | 本轮结果 |
|---|---|
| `npm test`（含阶段 A 全部 4 项） | 65/65 通过 |
| `npm run test:acceptance` | 19/19 通过 |
| `npm run test:ai` | 16/16 通过 |
| 两种 V1 构建与校验 | 通过 |
| `test:browser` 和 `test:browser:ai` | 38/38 与 10/10 通过，外部请求均为 0 |
| `node scripts/check-release.mjs` | 原工作树扫描通过 |
| 文末独立复验 | **17 项中 5 项通过、12 项失败**。失败集中在下列场景，不代表有 12 个独立根因。 |

[阶段 A 报告](V2_PHASE_A_REPORT.md)只回顾 `f6abece`。后续 B、C、D 提交分别是 `679c8c2`、`adca6d7` 和 `828d654`。保留[原验证记录](V2_VERIFICATION.md)中的历史结果，在其顶部链接最新复验结论。

## P0　先保证选择、费用与发送范围一致

### 1. 本地会话编号可能选中另一段会话（alias）

[selection.mjs](../src/ai/selection.mjs) 的 `resolveConversationToken` 优先使用真实 ID。两段虚构会话 ID 为 `A`、`C1` 时，列表把第一段标为 `C1`，输入 `--conversation C1` 实际选到了第二段。`--exclude C1#m0` 也共用此解析器。

- 让选区和排除统一使用无歧义解析。冲突时拒绝并提示显式编号或 ID 语法，例如 `code:C1` 与 `id:C1`。列表给出可直接复制的选择方式。保留常见无冲突输入。
- 测试大小写、别名与 ID 重名、列表多选和锚点排除。冲突未解决时必须在读 Key 前停止，零请求。确认摘要应显示实际选中会话的本地编号和日期范围。

### 2. 图片说明、附件名、带空格的路径残留（redaction）

[redact.mjs](../src/ai/redact.mjs) 在图片规则前先把 Markdown 链接替换成标签，且路径遇空格就结束。文末样例中，三处虚构标记全部出现在模拟首批请求体。现有测试主要检查附件元数据，没覆盖正文内的这些写法。

- 先识别图片与本地附件，整个移除或替换为占位。覆盖嵌套括号、引用式链接、带引号及带空格路径。在有效原文区间内保留可公开的问题，无法分清的片段应整段排除并计数。
- 逐一检查选区、交互查看、两轮请求和报告短引。对只有敏感内容的消息验证零发送。增加跨行凭据、短文件名和中文路径等纯虚构测试。不承诺正则能保证匿名。

### 3. 恢复会忽略新增排除条件和金额上限（resume scope、resume cost）

[cli.mjs](../src/ai/cli.mjs) 解析了参数，但 [pipeline.mjs](../src/ai/pipeline.mjs) 的 `runResumeMode` 从状态重建了旧条件。首批前暂停，再分别恢复并加 `--exclude U01` 或 `--max-cost 0`，模拟确认后，两次各派发 **2 个请求**，第一批仍有 U01。恢复确认中也未显示完整目标地址。

- 恢复模式使用明确参数白名单。建议直接拒绝更改范围、排除、费率、币种、金额、超时、模型及预算的参数，或严格比对后只接受完全一致的配置。不能静默忽略。选区改变需要新计划和新确认。失败时零请求，不读 Key，不覆盖旧账本。
- 合法恢复必须再次展示规范化完整 URL、模型、范围、待发批次及其内容查看方式、已用和剩余额度、费用、留存政策或“政策未核实”。确认前可取消。预览和首次发送也缺政策提示（policy in preview）。综合轮单独确认。
- 链接检查与选择逻辑要同时用于恢复。复核当前状态目录与记录的输出目录是否对应，复核输出与源、档案、状态目录互不重叠。旧状态不兼容时安全拒绝并说明。

### 4. 已用 token 记录不一致仍可恢复（ledger）

[state.mjs](../src/ai/state.mjs) 及 `validateStoredState` 只核对了部分账本关系。测试把虚构首批成功时已记录的 60 tokens 汇总改成 0，批次明细保留 60。当前恢复仍返回 0 并继续派发 2 个请求。

- 根据逐次尝试记录复核请求数、实际与预扣 token、估算金额、重试计数和状态转换，保留计费未知的预扣。必要时升级状态格式。金额以明确定义的精度核对。任何自相矛盾的状态在确认和发送前拒绝。
- 增加正常恢复对照。已经成功的批次不重发，超时待核对的批次不静默重发。只测试本地虚构状态，不要编辑用户已有状态。

## P1　修复接口、分析和中断行为

| 失败项 | 实测与修复要求 |
|---|---|
| `refusal null` | [adapter.mjs](../src/ai/adapter.mjs) 对只要存在 `refusal` 的消息一律拒收。相同正常正文省略该字段可通过，设为 `null` 则返回 `response_invalid`。[OpenAI 官方成功示例](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/)包含 `refusal: null`。兼容缺省及 null，继续拒绝真实拒答、截断和实际工具调用，测试完整双轮流程。 |
| `timeout` | 明确给出 `--timeout-ms 1234`，两轮传输收到的仍是 60000。`buildPlan` 没把解析值传给 `runtimeFor`。确保初发、重试、综合、恢复均使用同一已确认超时值，并纳入配置复核。 |
| `metrics` | `finishAndPublish` 已解构 `metrics`，又取 `metrics.metrics`，综合请求实际没有 `localMetrics`。仅传经预览的最少选区统计，日期用相对时期，不能直接发送含绝对日期的全量对象。测试计数与本机复算一致、无真实日期或额外标识，超长选区不能因逐日补零导致综合轮无提示消失。 |
| `evidence before synthesis` | 单条发言被模型描述为“每天都要求解释原理”，报告末端会拒收，但它已经作为 `verifiedCandidates` 发给综合轮。先按证据及多日门槛过滤，再组装候选，只允许核验通过的编号。测试被拒绝的结论在第二轮请求体也不存在。 |
| `per-batch quote` | 同一条消息分成两批，B02 的证据引用了只在 B01 出现的开头。`pickQuote` 查找了整条消息。保留各批次实际可见片段与原文偏移，逐批限制引用和反例，无法定位时弃判。跨批合并按消息计数，冲突、缺片不能伪装为完整结论。 |
| `stop after 429` | 首次返回 429 后停止回调已为真，仍重试并综合，共 3 次调用并返回成功。`shouldStop` 只在外层批次检查。重试、等待结束、综合和实际发送前都要检测。真实 CLI 也要接入中断处理，确保可恢复、释放本进程持有的锁，不强删其他进程的锁。另测真实终端取消，不能只靠注入回调声称已验证 Ctrl+C。 |

## 文档和最终验收

1. 更新双语 README、帮助、隐私、安全与验证记录，说明变更后的编号、恢复限制和费用。`CHANGELOG.md` 已写 2.0.0，`package.json` 和锁文件根版本仍为 1.0.0。统一发布状态，尚未正式发布时可以保留未发布标记。V1 报告的历史格式兼容性要单独保持。
2. 先跑本文复验并记录修复前输出，再把场景迁入正式测试。补上有效恢复正例、两轮请求内容白名单和真实 CLI 的本地中断验证。判定以行为为准，避免只改提示文案或硬编码测试样例。
3. 复跑[原交接第 6 节](V2_HANDOFF.md)、`npm run test:ai` 及 V2 浏览器验证。核对来源与旧档案完整性、两轮费用及全部证据。最后检查暂存差异、发布扫描和工作区。线上服务、截图、云端 CI 继续单列。

## 可复跑的独立检查

在已安装依赖的仓库根目录，先审阅下方代码。PowerShell 运行如下命令。它只提取本文最后的 JavaScript 代码块交给 Node，测试会在 `local-output/review-*` 新建独立虚构样本，退出码 1 代表存在未通过项。这里的自动确认只适用于注入的模拟终端和假传输，不能用于真实服务。

```powershell
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$doc = Get-Content -LiteralPath './docs/V2_REVIEW_HANDOFF.md' -Raw -Encoding UTF8
$js = [regex]::Match($doc, '(?ms)^```js\r?\n(.*?)^```\s*\z')
if (-not $js.Success) { throw '没有找到独立检查代码' }
$js.Groups[1].Value | node --input-type=module -
$LASTEXITCODE
```

```js
import fs from 'node:fs';
import path from 'node:path';
import { makeConv, writeExport, buildPlain } from './test/_helpers.mjs';
import { buildPlan } from './src/ai/plan.mjs';
import { runAiCli, parseCliOptions } from './src/ai/cli.mjs';
import { createChatAdapter } from './src/ai/adapter.mjs';
import { loadAiContext, parseFilters, selectMessages } from './src/ai/selection.mjs';

globalThis.fetch = async () => { throw Error('Offline test only'); };
fs.mkdirSync('local-output', { recursive: true });
const dir = fs.mkdtempSync(path.resolve('local-output/review-'));
const source = path.join(dir, 'in'), archive = path.join(dir, 'reader');
const url = 'https://gateway.example/v1';
const env = { LOCALCHAT_API_KEY: 'fake-local-test', LOCALCHAT_KEY_FOR: url };
const conv = (id, text) => makeConv(id, [{key:'n'+id, role:'user', time:1770000000, text}], 'n'+id);
writeExport(source, {'conversations.json': [
  conv('A', '请解释互斥锁为什么有效。'),
  conv('C1', '请比较两种解题思路。'),
  conv('D', '能解释这些材料吗？\n![IMG_SENTINEL](sandbox:/mnt/data/graph.png)\n[DOC_SENTINEL.pdf](sandbox:/mnt/data/DOC_SENTINEL.pdf)\n文件位置 D:\\Study Notes\\PATH_SENTINEL.txt'),
  conv('E', '请讲解排序原理。\n' + '排序比较方法需要核对。'.repeat(24) + '\n请比较最后一段的内存开销。' + '还有速度。'.repeat(60)),
]});
buildPlain(source, archive, ['--timezone','Asia/Shanghai']);
const ctx = loadAiContext({source,archive});
const checks=[];
function check(name, ok, detail) {
  checks.push({name,ok:!!ok,detail});
  console.log(JSON.stringify(checks.at(-1)));
}
check('empty by default',selectMessages(ctx,parseFilters({})).counts.selected===0);
check('normal exclusion',selectMessages(ctx,parseFilters({all:true,exclude:'U01'})).counts.included===3);
let resolved;
try { resolved = selectMessages(ctx,parseFilters({conversation:'C1'})).messages[0]?.user.conversationId }
catch {resolved='rejected'}
check('alias',resolved==='rejected'||resolved===ctx.convByCode.get('c1'),{listed:ctx.convByCode.get('c1'),resolved});
const response = (result,extra={}) => ({kind:'response',status:200,bodyText:JSON.stringify({
  choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(result),...extra}}],
  usage:{prompt_tokens:45,completion_tokens:15,total_tokens:60}
})});
for(const refusal of [undefined,null,'declined']) {
  const a = createChatAdapter({transport:async()=>response({observations:[]},{refusal})});
  const r = await a.complete({endpoint:url+'/chat/completions',apiKey:env.LOCALCHAT_API_KEY,body:'{}'});
  check('refusal '+String(refusal),r.ok===(refusal==null),{ok:r.ok,reason:r.code});
}
function options(name,id,extra=[]) {
  return ['--source',source,'--archive',archive,'--conversation',id,'--send','--output',path.join(dir,name),
          '--base-url',url,'--model','fictional','--timeout-ms','1234',...extra];
}
async function run(argv,override={}) {
  const calls=[], printed=[];
  const write=s=>printed.push(s);
  const io={isTTY:true,write,writeErr:write,async readLine(s){ write(s);return /确认-[0-9A-F]{8}/.exec(s)?.[0]||'' }};
  const transport=async req=>{
    const data=JSON.parse(JSON.parse(req.body).messages[1].content);
    calls.push({data,timeout:req.timeoutMs});
    if(override.rate && calls.length===1)return {kind:'response',status:429};
    if(data.task==='synthesis')return response({observations:[]});
    const observations=override.obs ? [{kind:'thinking',claim:override.obs,support:[data.items[0].ref],counter:[],limits:'本批',suggestion:'核实'}] : [];
    return response({batchId:data.batchId,labels:data.items.map(i=>({ref:i.ref,domain:'code',purpose:'explain',reason:'测试'})),uncertain:[],observations});
  };
  const code=await runAiCli(argv,{env,io,transport,simulated:true,clock:{sleep:async()=>{}},shouldStop:()=>override.stop?.(calls)??false});
  return {code,calls,log:printed.join('\n')};
}
const preview=await run(['--source',source,'--archive',archive,'--preview','--conversation','D']);
check('preview offline',preview.code===0&&!preview.calls.length&&!preview.log.includes('IMG_SENTINEL'));
const red=await run(options('red','D'));
const leaked=['IMG_SENTINEL','DOC_SENTINEL','PATH_SENTINEL'].filter(x=>JSON.stringify(red.calls[0]?.data||{}).includes(x));
check('redaction',red.calls.length>0&&!leaked.length,{leaked,code:red.code});
const two=await run(options('two','A'),{obs:'每天都要求解释原理'});
const synth=two.calls.find(c=>c.data.task==='synthesis')?.data;
check('timeout',two.calls.length===2&&two.calls.every(c=>c.timeout===1234),two.calls.map(c=>c.timeout));
check('metrics',!!synth?.localMetrics&&Object.keys(synth.localMetrics).length>0,Object.keys(synth||{}));
check('evidence before synthesis',!!synth&&!JSON.stringify(synth).includes('每天都要求解释原理'),{rejectedInReport:JSON.parse(fs.readFileSync(path.join(dir,'two','summary.json'))).rejectedObservations});
check('policy in preview',/数据政策|留存政策|政策未核实|数据留存|政策链接|政策.{0,6}未核实/.test(two.log),{code:two.code});
for(const [name,extra] of [['scope',['--exclude','U01']],['cost',['--max-cost','0']]]) {
  const paused=await run(options(name,'A'),{stop:()=>true});
  const resumed=await run(['--resume',path.join(dir,'.'+name+'.ai-state'),'--send',...extra]);
  check('resume '+name,paused.code===5&&resumed.code!==0&&resumed.calls.length===0,
    {pause:paused.code,resume:resumed.code,calls:resumed.calls.length,refs:resumed.calls[0]?.data.items?.map(i=>i.ref),showsTarget:resumed.log.includes(url)});
}
const opt=parseCliOptions({'base-url':url,model:'fictional'});
const selection=selectMessages(ctx,parseFilters({conversation:'E'}));
const whole=buildPlan({context:ctx,selection,options:opt});
const cap=whole.batches[0].bodyBytes-100;
const splitArgs=['--max-input-bytes',String(cap),'--max-requests','6'];
const split=await run(options('split','E',splitArgs),{obs:'讨论排序'});
const splitReport=JSON.parse(fs.readFileSync(path.join(dir,'split','summary.json')));
const parts=split.calls.map(c=>c.data).filter(x=>x.items);
const misplaced=splitReport.observations.filter(o=>o.batchId&&!o.supportEvidence.every(e=>
  parts.find(b=>b.batchId===o.batchId)?.items.some(i=>i.ref===e.ref&&i.text.includes(e.quote))));
check('per-batch quote',parts.length>=2&&!misplaced.length,{batches:parts.length,wrong:misplaced.map(o=>o.batchId),cap});
const paused=await run(options('budget','E',splitArgs),{stop:c=>c.length>0});
const sd=path.join(dir,'.budget.ai-state'),sf=path.join(sd,'state.json');
const state=JSON.parse(fs.readFileSync(sf));
const spent=state.ledger.tokensActual;
state.ledger.tokensActual=0;
fs.writeFileSync(sf,JSON.stringify(state));
const revisit=await run(['--resume',sd,'--send']);
check('ledger',paused.code===5&&spent>0&&revisit.code!==0&&!revisit.calls.length,
  {spent,resume:revisit.code,calls:revisit.calls.length});
const retry=await run(options('retry','A'),{rate:true,stop:c=>c.length>0});
check('stop after 429',retry.calls.length===1&&retry.code!==0,{calls:retry.calls.length,code:retry.code});
console.log(JSON.stringify({pass:checks.filter(c=>c.ok).length,total:checks.length,dir}));
if(checks.some(c=>!c.ok))process.exitCode=1;
```
