#!/usr/bin/env node
// Independent repeatable V2 end-to-end script (npm run test:ai).
// Uses only fictional demo data, a fake in-memory transport, fake terminal input and a fixed clock.
// It exercises the same production CLI flow (runAiCli) without any network, real key or paid API.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runAiCli } from '../src/ai/cli.mjs';

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const runId = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14) + '-' + crypto.randomBytes(3).toString('hex');
const base = path.join(repoRoot, 'local-output', `ai-e2e-${runId}`);
const archive = path.join(base, 'reader');
const output = path.join(base, 'insights-ai', 'run-01');
const fakeKey = ['sk-', 'e2e-FAKEKEY0123456789abcdef'].join('');
const failures = [];
const checks = [];
const check = (cond, name, detail = '') => { checks.push({ name, passed: !!cond, detail }); if (!cond) failures.push(name + (detail ? '：' + detail : '')); };

function run(cmd, args) {
  const r = spawnSync(process.execPath, [cmd, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) throw new Error(`${cmd} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
}

try {
  // 1. Build and verify the V1 reader-only archive from fictional demo data.
  run('build-archive.mjs', ['--source', './examples/demo-export', '--output', archive, '--timezone', 'Asia/Shanghai']);
  const verifyBefore = JSON.parse(run('verify-archive.mjs', ['--source', './examples/demo-export', '--output', archive]));
  check(verifyBefore.passed === true, 'V1 reader archive builds and verifies');
  const archiveHashBefore = crypto.createHash('sha256').update(JSON.stringify(fs.readdirSync(archive).sort())).digest('hex');

  // 2. Fake transport: returns valid JSON content for batch and synthesis requests, records every request.
  const calls = [];
  const transport = async req => {
    const body = JSON.parse(req.body);
    const content = JSON.parse(body.messages[1].content);
    calls.push({ url: req.url, headers: req.headers, body, content });
    let result;
    if (content.task === 'classify_and_extract') {
      result = {
        batchId: content.batchId,
        labels: content.items.map((it, i) => ({ ref: it.ref, domain: 'code', purpose: i === 0 ? 'explain' : 'debug', reason: '端到端模拟标签' })),
        uncertain: [],
        observations: [{ kind: 'thinking', claim: '模拟观察：提问时先追问原理', support: [content.items[0].ref], counter: [], limits: '仅本次虚构选区', suggestion: '下次先写下原因假设' }],
      };
    } else {
      result = { observations: [{ kind: 'learning', claim: '模拟综合观察：先问原理再排查', support: content.allowedRefs.slice(0, 2), counter: [], limits: '仅本次虚构选区', suggestion: '继续保持并记录错题' }] };
    }
    return { kind: 'response', status: 200, bodyText: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(result) } }], usage: { prompt_tokens: 60, completion_tokens: 25 } }) };
  };
  const out = [];
  const io = {
    isTTY: true,
    write(s) { out.push(String(s)); },
    writeErr(s) { out.push(String(s)); },
    async readLine(prompt) {
      out.push(String(prompt));
      const phrase = /确认-[0-9A-F]{8}/.exec(prompt);
      return phrase ? phrase[0] : '';
    },
    close() {},
  };
  const env = { LOCALCHAT_API_KEY: fakeKey, LOCALCHAT_KEY_FOR: 'https://gateway.example/v1' };
  const code = await runAiCli([
    '--source', './examples/demo-export', '--archive', archive, '--send', '--output', output,
    '--conversation', 'demo-algo', '--from', '2026-11-02', '--to', '2026-11-02',
    '--base-url', 'https://gateway.example/v1', '--model', 'demo-model',
  ], { io, env, transport, clock: { now: () => Date.parse('2026-12-21T12:00:00Z'), sleep: async () => {} }, simulated: true });
  check(code === 0, 'simulated send exits 0', 'exit=' + code);
  check(calls.length === 2, 'request sequence is batch then synthesis', 'calls=' + calls.length);
  check(calls[0]?.content.task === 'classify_and_extract' && calls[1]?.content.task === 'synthesis', 'request order');
  check(calls.every(c => c.url === 'https://gateway.example/v1/chat/completions' && c.headers.authorization === 'Bearer ' + fakeKey), 'exact endpoint and auth header');
  check(calls.every(c => !('tools' in c.body) && !('response_format' in c.body)), 'no tools or response_format fields');
  check(calls[0].content.items.every(it => it.conversation === 'C1' && it.period === 'D1' && !/2026-11-02/.test(JSON.stringify(it))), 'redacted codenames and relative period');
  check(!JSON.stringify(calls).includes('demo-algo'), 'real conversation id never sent');

  // 3. Output files, coverage, evidence links and offline report.
  const files = fs.readdirSync(output).sort();
  check(JSON.stringify(files) === JSON.stringify(['coverage.json', 'index.html', 'report.md', 'summary.json']), 'exact report files', files.join(','));
  const summary = JSON.parse(fs.readFileSync(path.join(output, 'summary.json'), 'utf8'));
  const coverage = JSON.parse(fs.readFileSync(path.join(output, 'coverage.json'), 'utf8'));
  const html = fs.readFileSync(path.join(output, 'index.html'), 'utf8');
  const md = fs.readFileSync(path.join(output, 'report.md'), 'utf8');
  check(summary.simulated === true && html.includes('模拟传输测试报告') && md.includes('模拟传输测试报告'), 'simulated banner present');
  check(coverage.totals.equationHolds === true && coverage.totals.selected === 2 && coverage.totals.classified === 2, 'coverage equation and counts');
  check(summary.synthesis.status === 'done' && summary.partial === false, 'synthesis completed and full report');
  let linksOk = true, links = [];
  for (const o of summary.observations) for (const ev of o.supportEvidence) {
    links.push(ev.link);
    const [rel, hash] = [ev.link.slice(0, ev.link.lastIndexOf('#')), ev.link.slice(ev.link.lastIndexOf('#') + 1)];
    const target = path.resolve(output, rel.split('/').map(s => decodeURIComponent(s)).join('/'));
    if (!target.startsWith(path.resolve(archive)) || !fs.existsSync(target)) { linksOk = false; continue; }
    const page = fs.readFileSync(target, 'utf8');
    if (!new RegExp(`id="${hash}"[^>]*data-node-id="${ev.nodeId}"`).test(page)) linksOk = false;
  }
  check(linksOk && links.includes('../../reader/pages/demo-algo.html#m0'), 'all evidence links resolve to archive anchors', links.join(', '));
  check(!/<script\b/i.test(html) && html.includes("connect-src 'none'") && !/(?:src|href)="https?:\/\//i.test(html), 'report HTML has no scripts/remote resources');
  const secretScan = [html, md, JSON.stringify(summary), JSON.stringify(coverage), fs.readFileSync(path.join(base, 'insights-ai', '.run-01.ai-state', 'state.json'), 'utf8'), out.join('')].join('\n');
  check(!secretScan.includes(fakeKey), 'fake key appears nowhere except the auth header');
  const verifyAfter = JSON.parse(run('verify-archive.mjs', ['--source', './examples/demo-export', '--output', archive]));
  check(verifyAfter.passed === true && crypto.createHash('sha256').update(JSON.stringify(fs.readdirSync(archive).sort())).digest('hex') === archiveHashBefore, 'V1 archive unchanged after AI run');
} catch (e) {
  failures.push('exception: ' + (e && e.message || e));
}

const result = { passed: failures.length === 0, runId, simulated: true, output, checks: checks.length, failures, checksDetail: checks };
console.log(JSON.stringify(result, null, 2));
process.exitCode = result.passed ? 0 : 1;
