// The scores service, run locally (wrangler dev, on a throwaway database): what it keeps, how it ranks,
// its class tabs, the initials it refuses, and which pages may call it. Run: npm test (in scores/).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = join(dirname(fileURLToPath(import.meta.url)), '..');
const wrangler = join(here, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const PORT = 8799;
const URL_ = `http://127.0.0.1:${PORT}`;
const GAME = 'https://ledsec.dev';
const env = { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' };
let dir, dev;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'scores-'));
  const m = spawnSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'bullet-shell-scores', '--local', '--persist-to', dir], { cwd: here, env, encoding: 'utf8' });
  assert.equal(m.status, 0, m.stdout + m.stderr);
  dev = spawn(process.execPath, [wrangler, 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', dir], { cwd: here, env, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(URL_ + '/')).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('wrangler dev never answered');
});

after(() => {
  if (dev?.pid) {
    if (process.platform === 'win32') { try { execSync(`taskkill /PID ${dev.pid} /T /F`, { stdio: 'ignore' }); } catch {} }
    else dev.kill();
  }
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
});

const get = (tab = 'all', origin = GAME) => fetch(`${URL_}/scores?class=${tab}`, { headers: { Origin: origin } });
const post = (score, origin = GAME) =>
  fetch(`${URL_}/scores`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(score) });
const run = (initials, cls, time, extra = {}) => ({ initials, class: cls, time, level: 10, kills: 100, mode: 'heaven', version: '0.37.0-shop', ...extra });
const board = async (tab) => (await (await get(tab)).json()).scores;

test('an empty board, then a first score: kept at #1 overall and in its class', async () => {
  assert.deepEqual(await board('all'), []);
  const r = await post(run('zap', 'calm', 754.26));
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), { rank: 1, classRank: 1 });
  const all = await board('all');
  assert.equal(all.length, 1);
  assert.deepEqual(all[0], { initials: 'ZAP', class: 'calm', time: 754.3, level: 10, kills: 100, mode: 'heaven' });
});

test('initials: three letters only, and rude ones refused', async () => {
  for (const initials of ['AB', 'ABCD', 'A1C', 'FUK', 'kkk', '']) assert.equal((await post(run(initials, 'calm', 900))).status, 400, initials);
});

test('the rest of a score is checked too', async () => {
  for (const bad of [{ class: 'wizard' }, { time: 0 }, { time: 99999 }, { level: 0 }, { level: 2.5 }, { kills: -1 }, { mode: 'purgatory' }, { version: 7 }])
    assert.equal((await post(run('ACE', 'rage', 900, bad))).status, 400, JSON.stringify(bad));
  const notJson = await fetch(`${URL_}/scores`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'hi' });
  assert.equal(notJson.status, 415);
});

test('ranked by time, best first; each tab holds only its class', async () => {
  await post(run('ACE', 'rage', 2292));
  await post(run('ORB', 'hard', 718));
  const r = await post(run('JET', 'calm', 2020));
  assert.deepEqual(await r.json(), { rank: 2, classRank: 1 });
  assert.deepEqual((await board('all')).map((s) => s.initials), ['ACE', 'JET', 'ZAP', 'ORB']);
  assert.deepEqual((await board('calm')).map((s) => s.initials), ['JET', 'ZAP']);
  assert.deepEqual((await board('hard')).map((s) => s.initials), ['ORB']);
  assert.equal((await get('wizard')).status, 400);
});

test('only ten show; a run that makes neither its class nor the top ten is turned away', async () => {
  // Nine more burst runs: ten in the rage tab (with ACE), thirteen in all.
  for (let i = 0; i < 9; i++) assert.equal((await post(run('RAY', 'rage', 3000 + i))).status, 201);
  const all = await board('all');
  assert.equal(all.length, 10);
  assert.equal(all[0].time, 3008);
  // 100 s: below all ten, and below the rage tab's ten.
  assert.equal((await post(run('LOW', 'rage', 100))).status, 409);
  // 100 s as brace: below the top ten, but brace has room, so it's kept, at #2 in brace.
  const kept = await post(run('LOW', 'hard', 100));
  assert.equal(kept.status, 201);
  assert.deepEqual(await kept.json(), { rank: 14, classRank: 2 });
  // Classless: only the top ten overall counts.
  assert.equal((await post(run('NUL', 'none', 100))).status, 409);
});

test('a tie for a place goes to the earlier score', async () => {
  const r = await post(run('TIE', 'calm', 2020));
  assert.deepEqual(await r.json(), { rank: 12, classRank: 2 });
  assert.deepEqual((await board('calm')).slice(0, 2).map((s) => s.initials), ['JET', 'TIE']);
});

test('the game\'s pages may call it; other sites get no go-ahead', async () => {
  assert.equal((await get('all', 'https://ledsec.dev')).headers.get('access-control-allow-origin'), 'https://ledsec.dev');
  assert.equal((await get('all', 'http://127.0.0.1:5173')).headers.get('access-control-allow-origin'), 'http://127.0.0.1:5173');
  assert.equal((await get('all', 'https://evil.example')).headers.get('access-control-allow-origin'), null);
  const pre = await fetch(`${URL_}/scores`, { method: 'OPTIONS', headers: { Origin: GAME, 'Access-Control-Request-Method': 'POST' } });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-methods'), /POST/);
});
