// dragtest's desktop half (1280x720, by mouse): paused, the power button and its name show over the menu; a mouse drag
// moves them, inside the margin, the name flipping to the button's other side where there's no room; letting go on a
// button presses nothing; the left half is open to it (no sticks); in play a click there fires the power; the spot
// outlives a reload.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9399, url: 'http://127.0.0.1:5173/?fullres', width: 1280, height: 720, dsf: 1 });
const { evaluate, send, shot, check, sleep, click, ready, G, U, uiPoint } = t;
const PAD = 32;
const RIM = 22 + 7;
const KEY = 'bullet-shell:save:v1';

// An angry core in the run, nothing arriving, nothing firing, the power ready.
const startRun = async () => {
  await evaluate(`(() => { const s = ${G}; s.traits = { hard: 0, calm: 0, rage: 2 }; s.lastTrait = 'rage'; s.endTutorial('absorbed'); s.traits = { hard: 0, calm: 0, rage: 2 }; s.lastTrait = 'rage';
    s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.rescued = true; s.stats.maxHp = s.hp = 1e9; s.xpToNext = () => 1e9; s.abilityCooldown = 0;
    window.fsAsked = 0; document.documentElement.requestFullscreen = () => { window.fsAsked++; return Promise.reject(new Error('test')); }; return true; })()`);
  await sleep(700);
};
const power = async () => {
  const b = await evaluate(`(() => { const u = ${U}, a = u.ability, c = u.abilityCaption, cb = c.getBounds(); return { vis: a.visible, x: +a.x.toFixed(1), y: +a.y.toFixed(1), depth: a.depth, menuDepth: u.menu?.depth ?? null,
    w: u.w, h: u.h, name: { text: c.text, shown: c.visible, depth: c.depth, x: +cb.x.toFixed(1), r: +cb.right.toFixed(1), cy: +cb.centerY.toFixed(1) } }; })()`);
  const p = await uiPoint(`${U}.ability`);
  return { ...b, px: p.x, py: p.y };
};
const state = () => evaluate(`(() => { const s = ${G}, u = ${U}, save = JSON.parse(localStorage.getItem('${KEY}') || '{}') || {}; return { paused: s.paused, frozen: s.frozen, menu: !!u.menu,
  muted: save.muted === true, saved: save.power ?? null, fsAsked: window.fsAsked, cd: s.abilityCooldown, tip: u.tipBox ? u.tipBox.list.filter(o => o.type === 'Text').map(o => o.text).join(' / ') : null }; })()`);
const fromShares = (s, w, h) => ({ x: PAD + RIM + s.x * (w - 2 * (PAD + RIM)), y: PAD + RIM + s.y * (h - 2 * (PAD + RIM)) });
const inside = (b) => b.x - RIM >= PAD - 0.5 && b.x + RIM <= b.w - PAD + 0.5 && b.y - RIM >= PAD - 0.5 && b.y + RIM <= b.h - PAD + 0.5;
const near = (a, b, tol = 1.5) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;
// A mouse drag with the left button held: down at (x0, y0), a few moves, up at (x1, y1).
const mouseEv = (type, x, y, buttons) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: 1 });
const drag = async (x0, y0, x1, y1, steps = 8) => {
  await mouseEv('mouseMoved', x0, y0, 0); await sleep(60);
  await mouseEv('mousePressed', x0, y0, 1); await sleep(60);
  for (let i = 1; i <= steps; i++) { await mouseEv('mouseMoved', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, 1); await sleep(25); }
  await sleep(60); await mouseEv('mouseReleased', x1, y1, 0); await sleep(150);
};

await startRun();
const play = await power();
check('desktop: in play, the button top left with its name on its right', play.vis && play.x < 80 && play.name.shown && play.name.text === 'burst' && play.name.x > play.x, play);
await evaluate(`${G}.pauseGame()`); await sleep(400);
let b = await power();
let s = await state();
check('desktop: paused, the button and its name stay up, over the pause menu', b.vis && s.paused && b.depth > b.menuDepth && b.name.shown && b.name.depth > b.menuDepth, b);
check('desktop: paused, they sit where they were in play', near(b, play, 1) && Math.abs(b.name.x - play.name.x) < 2, { paused: b, play });
await shot('desk-paused.png');

// Onto the resume button, let go there: it moves; resume isn't pressed; no explanation follows it around.
const focusBefore = await evaluate(`${U}.focused`);
const resume = await evaluate(`(() => { const r = ${U}.menu.list.find(o => o.type === 'Rectangle' && o.input && Math.abs(o.x - ${U}.w / 2) < 1 && o.y < ${U}.h * 0.6); return { x: r.x, y: r.y }; })()`);
await drag(b.px, b.py, resume.x, resume.y);
let m = await power(); s = await state();
check('desktop: dragged by mouse, it follows the pointer', near(m, resume), { at: m, to: resume });
check('desktop: let go on resume: still paused, the menu still up', s.paused && s.frozen && s.menu, s);
check('desktop: no explanation box left from the drag', !s.tip, s);
check('desktop: the focus stayed where it was', (await evaluate(`${U}.focused`)) === focusBefore, { focusBefore });

// Hard against the right edge, past it, let go on the fullscreen button: inside the margin, its name flips to its left, on screen.
const fs = await evaluate(`${U}.fsBtn ? { x: ${U}.fsBtn.x, y: ${U}.fsBtn.y } : null`);
// (Just inside the window's edge: the page hears no mouse past it.)
await drag(m.px, m.py, 1278, fs ? fs.y : 120);
m = await power(); s = await state();
check('desktop: dragged past the right edge, it stops inside the margin', inside(m) && Math.abs(m.x - (m.w - PAD - RIM)) < 1, m);
check('desktop: there its name sits on its left, on screen', m.name.r < m.x && m.name.x >= PAD && m.name.r <= m.w - PAD, m.name);
if (fs) {
  await drag(m.px, m.py, fs.x + 14, fs.y - 20);
  s = await state();
  check('desktop: let go with the pointer on the fullscreen button: no fullscreen, still paused', s.fsAsked === 0 && s.paused && s.menu, s);
}
await shot('desk-right-edge.png');

// No sticks on desktop: the left half is open to it too.
m = await power();
await drag(m.px, m.py, 200, 400);
m = await power();
check('desktop: the left half is open to it', near(m, { x: 200, y: 400 }), m);

// To its spot for play.
const target = { x: 980, y: 560 };
m = await power();
await drag(m.px, m.py, target.x, target.y, 10);
m = await power(); s = await state();
check('desktop: it lands where it was let go', near(m, target), { at: m, target });
check('desktop: the spot is saved as shares of the room inside the margin', !!s.saved && near(fromShares(s.saved, m.w, m.h), m, 0.5), { saved: s.saved, at: m });
await shot('desk-dragged.png');

// Resume by the menu's own button: in play there, a click fires the power.
await click(resume.x, resume.y); await sleep(500);
s = await state(); b = await power();
check('desktop: resume still resumes', !s.paused && !s.menu, s);
check('desktop: in play the button is at its new spot, its name beside it', b.vis && near(b, target, 2) && b.name.shown && Math.abs(b.name.cy - b.y) < 4, b);
await shot('desk-play.png');
await click(b.px, b.py); await sleep(250);
check('desktop: a click there fires the power', (await state()).cd > 5, await state());

// A reload keeps the spot.
await evaluate(`location.reload(), true`).catch(() => true);
await sleep(4000); await ready();
await startRun();
b = await power();
check('desktop: after a reload, the button is where it was left', b.vis && near(b, target, 2), b);
await click(b.px, b.py); await sleep(250);
check('desktop: and a click there fires it', (await state()).cd > 5, await state());
t.done();
