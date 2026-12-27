// Test the exact distribution archive, including the rule files, with clean profiles.
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const stage = mkdtempSync(join(tmpdir(), 'clearleaf-check-'));
const archive = process.argv[2] ? resolve(process.argv[2]) : join(stage, 'test.zip');
const env = { ...process.env, EXTENSION_PATH: join(stage, 'Clearleaf'), OUT: join(stage, 'fixed') };
const run = (script, ...args) =>
  execFileSync(process.execPath, [script, ...args], { env, stdio: 'inherit' });
try {
  if (!process.argv[2]) {
    run('tools/build.mjs');
    run('tools/package.mjs', archive);
  }
  execFileSync('unzip', ['-tq', archive], { stdio: 'inherit' });
  execFileSync('unzip', ['-q', archive, '-d', stage]);
  assert(!existsSync(join(env.EXTENSION_PATH, '_metadata')));
  const manifest = JSON.parse(readFileSync(join(env.EXTENSION_PATH, 'manifest.json')));
  for (const file of ['worker.js', 'activity.js', 'quiet.js', 'page.js', 'about.js', 'popup.js'])
    run('--check', join(env.EXTENSION_PATH, file));
  run('tests/quality.cjs');
  run('tests/quiet.cjs');
  run('tests/browser.cjs');
  run('tests/activity.cjs');
  run('tests/scenarios.cjs', 'clean', 'leaf');
  const results = (key) => JSON.parse(readFileSync(join(env.OUT, key + '.json')));
  const baseline = results('clean'),
    leaf = results('leaf');
  assert.equal(leaf.config.version, manifest.version);
  assert.equal(baseline.requests.length, 15);
  assert(baseline.requests.every((r) => r.arrived));
  assert.deepEqual(
    leaf.requests.map((r) => r.url),
    baseline.requests.map((r) => r.url),
  );
  for (const req of leaf.requests) assert.equal(req.arrived, req.kind === 'keep', req.url);
  assert.deepEqual(
    leaf.css['news.example.org'].map((x) => x.shown),
    [false, false, false, false, false, true, true, true, true, true, false],
  );
  for (const h of ['www.bilibili.com', 'www.zhihu.com'])
    assert.deepEqual(
      leaf.css[h].map((x) => x.shown),
      [false, true],
    );
  assert(leaf.css['www.spanishdict.com'][0].shown);
  console.log(
    'PASS archive v' +
      manifest.version +
      ', clean baseline, 15 network requests and simulated site checks',
  );
} finally {
  rmSync(stage, { recursive: true, force: true });
}
