#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { runAiCli } from '../src/ai/cli.mjs';
import { annualFixture } from './annual-fixture.mjs';

const project=fileURLToPath(new URL('../',import.meta.url));
const parent=path.join(project,'local-output');
fs.mkdirSync(parent,{recursive:true});
const base=fs.mkdtempSync(path.join(parent,'annual-demo-'));
const source=path.join(base,'fiction'), archive=path.join(base,'archive');
fs.mkdirSync(source);
fs.writeFileSync(path.join(source,'conversations.json'),JSON.stringify(annualFixture()));
execFileSync(process.execPath,['build-archive.mjs','--source',source,'--output',archive,'--annual','--timezone','Asia/Shanghai'],{cwd:project,stdio:'inherit'});
// The fake gateway receives only this script's own fixture. It never makes a network request.
const ai=path.join(base,'ai');
const url='https://demo.invalid/v1';
const code=await runAiCli(['--archive',archive,'--source',source,'--annual-year','2026',
  '--base-url',url,'--model','fictional','--send','--output',ai],{
  simulated:true,env:{LOCALCHAT_API_KEY:'demo-only-v3',LOCALCHAT_KEY_FOR:url},
  io:{isTTY:true,write(){},writeErr:console.error,readLine:async prompt=>prompt.match(/确认-[A-F0-9]{8}/)?.[0]||'',close(){}},
  transport:async req=>{
    const {items}=JSON.parse(JSON.parse(req.body).messages[1].content);
    const ref=s=>items.find(m=>m.text.includes(s)).ref;
    const entries=[
      {kind:'theme',text:'从海风的节奏，到星光抵达眼睛之前走过的路，你把感受和原理放在了一起。',refs:[ref('海风'),ref('星星')]},
      {kind:'memory',text:'这次带回来的，是一份自己用条件变量改写过的线程池。',refs:[ref('线程池')]},
      {kind:'change',text:'选摘里，最早那次调试在问如何排查。到了后面，你已经带着改写过的代码来请人检查。',refs:[ref('编译报错'),ref('线程池')]},
      {kind:'letter',text:'你问，看星星为什么是在看过去。现在翻开这本年鉴，你也在看过去。那时你还在排查编译错误。后来，你捧着自己改过的线程池回来，让人再看一眼。愿下一次翻到这里时，你还记得程序第一次跑通时的心情。',refs:[ref('星星'),ref('编译报错'),ref('线程池')]},
    ];
    return {kind:'response',status:200,bodyText:JSON.stringify({choices:[{message:{content:JSON.stringify({entries})}}]})};
  },
});
if(code!==0)throw Error('模拟 AI 年报生成失败');
console.log('虚构数据试玩 · 用浏览器打开以下文件\n'+path.join(archive,'annual','index.html'));
console.log('模拟 AI 年报（未联网）\n'+path.join(ai,'index.html'));
