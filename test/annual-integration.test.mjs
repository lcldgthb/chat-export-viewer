import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tempRoot, runOk, writeExport, handoffFixture } from './_helpers.mjs';
import { directoryFingerprint } from '../src/ai/selection.mjs';
import { runAiCli } from '../src/ai/cli.mjs';
import { verifyArchive } from '../src/verify.mjs';
import { annualFixture } from '../scripts/annual-fixture.mjs';

function setup(chats=handoffFixture()){
  const root=tempRoot(),source=join(root,'源 目录'),archive=join(root,'年报 #一');
  writeExport(source,{'conversations.json':chats});
  runOk('build-archive.mjs',['--source',source,'--output',archive,'--annual','--timezone','Asia/Shanghai']);
  const year=JSON.parse(readFileSync(join(archive,'annual','summary.json'))).years.at(-1)?.year;
  const args=['--source',source,'--archive',archive,'--annual-year',year,'--base-url','https://gateway.example/v1','--model','annual-test'];
  return {root,source,archive,args};
}
function mock(response,lines=[]) {
  const log=[], calls=[];
  const env={LOCALCHAT_KEY_FOR:'https://gateway.example/v1', LOCALCHAT_API_KEY:'mock-only-v3'};
  const io={isTTY:true,write:s=>log.push(s),writeErr:s=>log.push(s),
    async readLine(prompt){return lines.length?lines.shift():prompt.match(/确认-[A-F0-9]{8}/)?.[0]||'';},close(){}};
  return {calls,log,io,env,simulated:true,transport:async req=>{
    const content=JSON.parse(JSON.parse(req.body).messages[1].content);
    calls.push(content);
    if(response)return response(content);
    const entries=[{kind:'letter',text:'这是给好奇的你的模拟回信。',refs:[content.items[0].ref]}];
    return {kind:'response',status:200,bodyText:JSON.stringify({choices:[{message:{content:JSON.stringify({entries})}}]})};
  }};
}
test('annual files, evidence, full links, unknowns and tamper checks',()=>{
  const {archive,source}=setup();
  const check=()=>verifyArchive({source,output:archive,requireAnnual:true});
  assert.ok(check().passed);
  const read=name=>readFileSync(join(archive,name),'utf8');
  assert.ok(read('index.html').includes('annual/index.html'));
  assert.ok(read('insights/index.html').includes('../annual/index.html'));
  assert.doesNotMatch(read('insights/index.html'),/<script/i);
  for(const name of ['index.html','insights/index.html']) {
    assert.match(read(name),/class="guide"[^>]*ZipZipPipe/);
    assert.match(read(name),/<img src="data:image\/webp;base64,/);
  }
  assert.match(read('第三方许可.txt'),/ZipZipPipe/);
  const {art}=JSON.parse(read('annual/index.html').match(/id="payload">([\s\S]+?)<\/script>/)[1]);
  assert.deepEqual(Object.keys(art).sort(),['atlas','chatting','cinema','dragon','dream','journal','orbit','original','quest','reading']);
  for(const uri of Object.values(art)) assert.match(uri,/^data:image\/webp;base64,UklGR/);
  const data=JSON.parse(read('annual/summary.json'));
  assert.equal(data.unknownTime,1);
  assert.equal(data.dated,6);
  const e=data.years[0].first;
  assert.ok(read(e.page).includes('id="'+e.anchor+'"'));
  writeFileSync(join(archive,'annual','index.html'),'changed');
  assert.equal(check().passed,false);
});
test('annual content stays inert, private quotes do not leak into script or Markdown',()=>{
  const chats=handoffFixture();
  const marker='特别私密的字样';
  chats[1].mapping.u2.message.content.parts=[marker+'</script><script>alert(2)</script> 编译报错怎么排查？'];
  const {archive}=setup(chats);
  const page=readFileSync(join(archive,'annual/index.html'),'utf8');
  assert.doesNotMatch(page,/<script>alert\(2\)/);
  assert.doesNotMatch(readFileSync(join(archive,'annual/report.md'),'utf8'),new RegExp(marker));
  assert.match(page,/connect-src 'none'/);
  // Count closing tags. The share template contains an inert opening tag in a JS string.
  assert.equal((page.match(/<\/script>/gi)||[]).length,3);
  const payload=page.match(/id="payload">([\s\S]+?)<\/script>/)[1];
  assert.ok(!payload.includes('<'));
  assert.doesNotThrow(()=>JSON.parse(payload));
});

test('annual single confirmed request, exclusions, coverage, independent output and raw data unchanged',async()=>{
  const {root,archive,source,args}=setup(annualFixture());
  const out=join(root,'增强 AI');
  const before=[directoryFingerprint(archive),directoryFingerprint(source)];
  const preview=mock(null,['q']);
  assert.equal(await runAiCli(args,preview),0);
  assert.equal(preview.calls.length,0);
  const ref=/选中编号：(U\d+)/.exec(preview.log.join(''))[1];
  const m=mock(null,['x '+ref]);
  assert.equal(await runAiCli([...args,'--send','--output',out],m),0,m.log.join('').slice(-420));
  assert.equal(m.calls.length,1);
  const payload=m.calls[0];
  assert.equal(payload.items.length,12);
  assert.equal(payload.metrics.count,346);
  assert.ok(payload.items.every(it=>it.ref!==ref && Array.from(it.text).length<=80));
  assert.doesNotMatch(JSON.stringify(payload),/demo-node|sample-|2026-|@/);
  const ai=JSON.parse(readFileSync(join(out,'annual-ai.json')));
  assert.equal(ai.simulated,true);
  assert.equal(ai.entries[0].evidence[0].quote,payload.items[0].text);
  assert.deepEqual(before,[directoryFingerprint(archive),directoryFingerprint(source)]);
  assert.ok(!readFileSync(join(out,'index.html'),'utf8').includes(m.env.LOCALCHAT_API_KEY));
});
test('annual bad year, empty selection, ambiguous filters, fee cap and cancel never send',async()=>{
  const {root,args}=setup();
  for(const [j,params] of [['--all'],['--domain','code'],['--max-cost','0.1'],['--max-input-bytes','256'],['--max-total-tokens','1'],[]].entries()) {
    const m=mock(null,['']);
    const out=join(root,'fail'+j);
    assert.notEqual(await runAiCli([...args,...params,'--send','--output',out],m),0);
    assert.equal(m.calls.length,0);
    assert.equal(existsSync(out),false);
  }
  for(const year of ['2020','2026-01','xyz']){
    const override=args.slice();override[override.indexOf('--annual-year')+1]=year;
    const m=mock();
    assert.notEqual(await runAiCli(override,m),0);
    assert.equal(m.calls.length,0);
  }
});
test('annual interruption resumes the same plan, successful request is not repeated',async()=>{
  const {root,args}=setup();
  const out=join(root,'resumed'),resume=['--resume',join(root,'.resumed.ai-state'),'--send'];
  const m=mock();
  m.shouldStop=()=>m.calls.length>0;
  assert.equal(await runAiCli([...args,'--send','--output',out],m),5);
  assert.equal(m.calls.length,1);
  m.shouldStop=()=>false;
  assert.equal(await runAiCli(resume,m),0,m.log.join('').slice(-420));
  assert.equal(m.calls.length,1);
  assert.notEqual(await runAiCli(resume,m),0);
  assert.equal(m.calls.length,1);
});
test('annual invalid evidence and transport failures leave the local report readable',async()=>{
  const {root,archive,args,source}=setup();
  for(const [i,res] of [{kind:'timeout'},{kind:'response',status:503},{kind:'response',status:200,
    bodyText:JSON.stringify({choices:[{message:{content:JSON.stringify({entries:[{kind:'letter',text:'伪证据',refs:['U9999']}]})}}]})}].entries()){
    const out=join(root,'failure'+i);
    const m=mock(()=>res);
    assert.equal(await runAiCli([...args,'--send','--output',out],m),5);
    assert.equal(m.calls.length,1);assert.ok(!existsSync(out));
    assert.ok(verifyArchive({source,output:archive,requireAnnual:true}).passed);
  }
});
