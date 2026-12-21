import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { repoRoot, tempRoot, cleanEnv, handoffFixture, writeExport, runOk } from './_helpers.mjs';

function runLauncher(input) {
  const r = spawnSync(process.execPath, ['launcher.mjs'], {
    cwd: repoRoot, env: cleanEnv(), encoding: 'utf8', timeout: 120000, input,
  });
  if (r.error) throw r.error;
  return r;
}

test('launcher: pressing Enter on the analysis question only restores the reader', () => {
  const root = tempRoot();
  const input = join(root, '输入 导出');
  writeExport(input, { 'conversations.json': handoffFixture() });
  const out = join(root, '仅还原 输出');
  const r = runLauncher(`${input}\n${out}\n\n`);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(existsSync(join(out, 'index.html')));
  assert.ok(!existsSync(join(out, 'insights')), 'default Enter must not generate insights');
  assert.ok(!readFileSync(join(out, 'index.html'), 'utf8').includes('insights/index.html'));
  runOk('verify-archive.mjs', ['--source', input, '--output', out]);
});

test('launcher: explicit y adds insights, and existing output directories are never overwritten', () => {
  const root = tempRoot();
  const input = join(root, 'in');
  writeExport(input, { 'conversations.json': handoffFixture() });
  const existing = join(root, 'existing');
  mkdirSync(existing);
  writeFileSync(join(existing, 'keep.txt'), 'keep');
  const out = join(root, 'full 输出');
  const r = runLauncher(`${input}\n${existing}\n${out}\ny\n`);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(readFileSync(join(existing, 'keep.txt'), 'utf8'), 'keep');
  assert.ok(!existsSync(join(existing, 'index.html')));
  assert.ok(existsSync(join(out, 'insights', 'summary.json')));
  runOk('verify-archive.mjs', ['--source', input, '--output', out, '--require-analysis']);
});
