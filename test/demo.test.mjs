import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot, tempRoot, runOk, runFail } from './_helpers.mjs';

const demo = join(repoRoot, 'examples', 'demo-export');

test('demo export: default reader-only command from README works and creates no report', () => {
  const root = tempRoot();
  const out = join(root, 'reader');
  runOk('build-archive.mjs', ['--source', './examples/demo-export', '--output', out]);
  const verify = runOk('verify-archive.mjs', ['--source', './examples/demo-export', '--output', out]);
  assert.equal(JSON.parse(verify.stdout).passed, true);
  assert.ok(existsSync(join(out, 'index.html')));
  assert.ok(!existsSync(join(out, 'insights')));
  assert.ok(!readFileSync(join(out, 'index.html'), 'utf8').includes('insights/index.html'));
  runFail('verify-archive.mjs', ['--source', './examples/demo-export', '--output', out, '--require-analysis']);
  const catalog = JSON.parse(readFileSync(join(out, 'catalog.js'), 'utf8').slice(readFileSync(join(out, 'catalog.js'), 'utf8').indexOf('=') + 1).trim().replace(/;$/, ''));
  assert.equal(catalog.conversations.length, 3);
  assert.deepEqual(readdirSync(join(out, 'pages')).sort(), ['demo-algo.html', 'demo-life.html', 'demo-math.html']);
  assert.ok(existsSync(join(out, 'assets', 'media', 'file-demo-diagram.png')));
  assert.ok(existsSync(join(out, 'assets', 'media', 'file-demo-notes.md')));
  assert.ok(existsSync(join(out, 'assets', 'media', 'file-demo-draft.md')));
  assert.ok(existsSync(join(out, '第三方许可.txt')));
});

test('demo export: --analysis generates all five local insights without any API key or network', () => {
  const root = tempRoot();
  const out = join(root, 'full');
  // Deliberately inject a fake key-like environment variable: V1 must ignore it and never echo it.
  const fakeKey = ['sk-', 'test-FAKEKEY0123456789abcdef'].join('');
  const r = runOk('build-archive.mjs', ['--source', './examples/demo-export', '--output', out, '--analysis', '--timezone', 'Asia/Shanghai'], { env: { OPENAI_API_KEY: fakeKey, LOCALCHAT_API_KEY: fakeKey } });
  assert.ok(!(r.stdout + r.stderr).includes(fakeKey), 'build output must not echo fake key');
  const verify = runOk('verify-archive.mjs', ['--source', './examples/demo-export', '--output', out, '--require-analysis']);
  assert.equal(JSON.parse(verify.stdout).passed, true);
  for (const f of ['index.html', 'report.md', 'summary.json', 'daily.csv', 'labels.csv']) {
    assert.ok(existsSync(join(out, 'insights', f)), f);
  }
  const s = JSON.parse(readFileSync(join(out, 'insights', 'summary.json'), 'utf8'));
  assert.equal(s.schemaVersion, 1);
  assert.equal(s.timezone, 'Asia/Shanghai');
  assert.equal(s.generator.modelUsed, false);
  assert.equal(s.quality.conversations, 3);
  assert.equal(s.quality.uniqueUsers, 15);
  assert.equal(s.quality.branchUsers, 1);
  assert.equal(s.quality.unknownTime, 0);
  assert.equal(Object.values(s.domains).reduce((a, b) => a + b, 0), 15);
  assert.equal(Object.values(s.purposes).reduce((a, b) => a + b, 0), 15);
  assert.equal(s.domains.code, 5);
  assert.equal(s.domains.math, 5);
  assert.equal(s.range.days, 13);
  assert.equal(s.range.activeDays, 10);
  assert.equal(s.daily.reduce((a, d) => a + d.count, 0), 15);
  const byId = Object.fromEntries(s.observations.map(o => [o.id, o]));
  for (const id of ['ask_principle', 'ask_check', 'compare_options', 'ask_practice', 'request_review', 'attempt_feedback']) {
    assert.ok(byId[id].count >= 1, id);
    assert.ok(byId[id].evidence.length >= 1, id + ' evidence');
  }
  assert.equal(byId.ask_principle.multiDay, true);
  assert.equal(byId.ask_principle.counterCount, 1, 'counter request in demo is reported separately');
  assert.equal(byId.ask_practice.multiDay, false, 'two conversations on the same date are not multi-day');
  assert.equal(byId.request_review.multiDay, false);
  const html = readFileSync(join(out, 'insights', 'index.html'), 'utf8');
  const md = readFileSync(join(out, 'insights', 'report.md'), 'utf8');
  assert.ok(html.includes('../pages/demo-algo.html#m0') && md.includes('../pages/demo-algo.html#m0'));
  assert.ok(html.includes('id="obs-ask_principle"') && html.includes('情境差异'));
  assert.ok(!/<script\b/i.test(html), 'insights report has no scripts');
  assert.ok(readFileSync(join(out, 'index.html'), 'utf8').includes('insights/index.html'));
  // Demo content itself stays fictional and free of real identifiers.
  for (const f of readdirSync(demo)) {
    const buf = readFileSync(join(demo, f));
    if (/\.json$/.test(f)) {
      const text = buf.toString('utf8');
      const forbidden = new RegExp('cai' + 'ge|财' + '哥|此' + '生|agent' + 'workspace|D:\\\\|C:\\\\Users', 'i');
      assert.ok(!forbidden.test(text), f);
      assert.ok(text.includes('虚构') || f.includes('manifest') || f.includes('asset') || f.includes('library'), f);
    }
  }
});
