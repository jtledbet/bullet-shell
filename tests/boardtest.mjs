// The online score board (Max, 2026-12-08: initials at the very least, each score's class beside it, sorted by
// class, an old-school look). Against a local scores service (scores/, run here with wrangler dev on a throwaway
// database): a run that makes the board asks for initials (typed, or set with the arrows by touch; rude ones are
// refused; M types an M rather than muting), then shows the board with the run in gold, its tabs, and on to the
// death screen. A run that only makes its class's board says so; one that makes neither goes straight to the
// board; and with no board to reach, the death screen comes up as it always did.
import { open } from './cdp.mjs';
import { spawn, spawnSync, execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const scoresDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'scores');
const wrangler = join(scoresDir, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const PORT = 8798;
const SCORES = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' };
const db = mkdtempSync(join(tmpdir(), 'boardtest-'));
const migrate = spawnSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'bullet-shell-scores', '--local', '--persist-to', db], { cwd: scoresDir, env, encoding: 'utf8' });
if (migrate.status !== 0) throw new Error('migration failed: ' + migrate.stderr);
const service = spawn(process.execPath, [wrangler, 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', db], { cwd: scoresDir, env, stdio: 'ignore' });
const stopService = () => {
  if (process.platform === 'win32') { try { execSync(`taskkill /PID ${service.pid} /T /F`, { stdio: 'ignore' }); } catch {} }
  else service.kill();
  try { rmSync(db, { recursive: true, force: true }); } catch {}
};
process.on('exit', stopService);
for (let i = 0; ; i++) {
  try { if ((await fetch(SCORES + '/')).ok) break; } catch {}
  if (i > 120) throw new Error('the scores service never answered');
  await new Promise((r) => setTimeout(r, 500));
}

const t = await open({ out: process.argv[2], port: 9442, url: `http://127.0.0.1:5173/?fullres&scores=${encodeURIComponent(SCORES)}`, width: 844, height: 390, dsf: 2, mobile: true, touch: true });
const { evaluate, sleep, check, G, U, press, tap, uiPoint, shot, menuTexts } = t;

const board = () => evaluate(`(() => { const b = ${U}.board; return b && { stage: b.stage, place: b.place, letters: b.letters.join(''), at: b.at, tab: b.tab, note: b.note, marks: b.marks,
  rows: Object.fromEntries(Object.entries(b.rows).map(([k, v]) => [k, Array.isArray(v) ? v.map(s => s.initials + ' ' + s.class + ' ' + s.time) : v])) }; })()`);
const until = async (test, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { const b = await board(); if (test(b)) return b; await sleep(100); } return board(); };
const die = (time, cls) => evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); s.spawnTimer = 1e9; s.fireCooldown = 1e9;
  s.traits = { hard: 0, calm: 0, rage: 0 }; ${cls === 'none' ? '' : `s.traits.${cls} = 3;`} s.elapsed = ${time}; s.level = 12; s.kills = 50; s.gameOver(); return true; })()`);
const restart = async () => { await evaluate(`(() => { ${G}.scene.restart({}); return true; })()`); await sleep(1500); await t.ready(); };
const type = async (...keys) => { for (const k of keys) { await press(k.length === 1 ? k.toLowerCase() : k, k.length === 1 ? 'Key' + k : k, k.length === 1 ? k.charCodeAt(0) : { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Backspace: 8 }[k]); await sleep(120); } };
const muted = () => evaluate(`JSON.parse(localStorage.getItem('bullet-shell:save:v1') || '{}').muted === true`);
const deathScreen = async () => (await menuTexts()).includes('game over');

// A first death, on an empty board: it makes it, at #1.
await die(754, 'calm');
let b = await until((x) => x?.stage === 'initials');
check('a run that makes the board asks for initials, and says where it places', b?.stage === 'initials' && b.place === '#1' && b.letters === 'AAA', b);
await sleep(500);

await type('F', 'U', 'K', 'Enter');
b = await board();
check('rude initials are refused: still typing, with a word why', b.stage === 'initials' && b.note === 'TRY OTHER LETTERS', b);

const wasMuted = await muted();
await type('ArrowLeft', 'ArrowLeft', 'Z', 'A', 'M', 'ArrowUp', 'ArrowUp', 'ArrowUp');
b = await board();
check('typed letters fill in one by one; M types an M (sound untouched); up steps a letter on (M to P)', b.letters === 'ZAP' && b.at === 2 && (await muted()) === wasMuted && b.note === '', b);

// By touch: the arrow under the first letter steps it back (Z to Y), the one over it on again.
const arrow = (which) => uiPoint(`(() => { const o = ${U}.menu.list.filter(o => o.type === 'Image' && o.texture.key.endsWith(':${which}')).sort((a, c) => a.x - c.x)[0]; return { x: o.x, y: o.y + o.displayHeight / 2 }; })()`);
let p = await arrow('v');
await tap(p.x, p.y); await sleep(250);
const down = (await board()).letters;
p = await arrow('^');
await tap(p.x, p.y); await sleep(250);
b = await board();
check('by touch: the arrow under a letter steps it back, the one over it steps it on', down === 'YAP' && b.letters === 'ZAP' && b.at === 0, { down, b });
await shot('board-1-initials.png');

await type('Enter');
b = await until((x) => x?.stage === 'board' && Array.isArray(x.rows.all));
check('OK: on the board, at the top, in gold (marked), on the ALL tab', b.tab === 'all' && b.rows.all[0] === 'ZAP calm 754' && b.marks.all === 0, b);
check('the initials are kept for next time', (await evaluate(`JSON.parse(localStorage.getItem('bullet-shell:save:v1')).initials`)) === 'ZAP');
await sleep(300);
await shot('board-2-board.png');

await type('ArrowRight');
b = await until((x) => Array.isArray(x?.rows.hard));
check('right: the BRACE tab, empty so far', b.tab === 'hard' && b.rows.hard.length === 0, b);
await type('ArrowRight');
b = await until((x) => Array.isArray(x?.rows.calm));
check('right again: the PHASE tab, the run marked there too', b.tab === 'calm' && b.rows.calm[0] === 'ZAP calm 754' && b.marks.calm === 0, b);
p = await uiPoint(`({ x: ${U}.w / 2, y: ${U}.h - 30 })`);
await tap(p.x, p.y);
await sleep(600);
check('a tap goes on to the death screen', (await board()) === null && (await deathScreen()), await menuTexts());

// Ten long burst runs fill the board (and the burst tab).
for (let i = 0; i < 10; i++)
  await fetch(SCORES + '/scores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ initials: 'RAY', class: 'rage', time: 2000 + i * 100, level: 30, kills: 900, mode: 'hell', version: 'test' }) });

// Short, as brace: below the top ten, but first in brace.
await restart();
await die(100, 'hard');
b = await until((x) => x?.stage === 'initials');
check('a run that makes only its class board says so, and the last initials come back', b?.place === '#1 BRACE' && b.letters === 'ZAP', b);
await sleep(500);
await type('Enter');
b = await until((x) => x?.stage === 'board' && Array.isArray(x.rows.hard));
check('its board opens on its class tab, marked', b.tab === 'hard' && b.rows.hard[0] === 'ZAP hard 100' && b.marks.hard === 0 && b.marks.all === undefined, b);
await sleep(500);
await type('Enter');
await sleep(500);
check('Enter goes on too', (await board()) === null && (await deathScreen()));

// Short, as burst: makes neither, so straight to the board, nothing marked.
await restart();
await die(50, 'rage');
b = await until((x) => x?.stage === 'board' && Array.isArray(x.rows.all));
check("a run that makes neither board doesn't ask for initials: the board, nothing marked", b.stage === 'board' && Object.keys(b.marks).length === 0 && b.rows.all.length === 10, b);
await sleep(300);
await shot('board-3-not-made.png');

// With no board to reach (nothing listening there), the death screen comes up as it always did.
await evaluate(`(() => { location.search = '?fullres&scores=' + encodeURIComponent('http://127.0.0.1:9'); return true; })()`);
await sleep(4000);
await t.ready();
await die(754, 'calm');
await sleep(2500);
check('with no board to reach, the death screen comes up all the same', (await board()) === null && (await deathScreen()), await menuTexts());
t.done();
