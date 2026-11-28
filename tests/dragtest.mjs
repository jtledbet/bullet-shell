// The power button can be dragged on the pause menu (Max, 2026-11-27): paused, it shows over the menu's dim; a drag by
// touch moves it, kept on screen inside the margin, and never presses another button (resume, sound, the corner,
// fullscreen) or resumes the game; the menu stays as it was; in play the power fires from its new spot; the spot
// outlives a reload, and holds through a resize and a turn of the phone. On a phone it stays on the right half, its
// press area clear of the middle, where the move thumb lands (Max, 2026-11-28). Phones at 844x390 and 667x375 here;
// the desktop (1280x720, by mouse) runs in dragdesk.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9398, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390, dsf: 1, mobile: true, touch: true });
const { evaluate, send, shot, check, sleep, touchEv, tap, ready, G, U, uiPoint } = t;
const PAD = 32;
const RIM = 22 + 7;
const HIT = 22 + 10;
const KEY = 'bullet-shell:save:v1';

// A steady (brace) core in the run, nothing arriving, nothing firing, the power ready. Fullscreen requests are counted.
const startRun = async () => {
  await evaluate(`(() => { const s = ${G}; s.traits = { hard: 2, calm: 0, rage: 0 }; s.lastTrait = 'hard'; s.endTutorial('absorbed'); s.traits = { hard: 2, calm: 0, rage: 0 }; s.lastTrait = 'hard';
    s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.rescued = true; s.stats.maxHp = s.hp = 1e9; s.xpToNext = () => 1e9; s.abilityCooldown = 0;
    window.fsAsked = 0; document.documentElement.requestFullscreen = () => { window.fsAsked++; return Promise.reject(new Error('test')); }; return true; })()`);
  await sleep(700);
};
// The button: shown, where (UI px and page px), its depth against the open menu's, and its name beside it.
const power = async () => {
  const b = await evaluate(`(() => { const u = ${U}, a = u.ability, c = u.abilityCaption; return { vis: a.visible, x: +a.x.toFixed(1), y: +a.y.toFixed(1), depth: a.depth, menuDepth: u.menu?.depth ?? null,
    w: u.w, h: u.h, name: c.visible ? { text: c.text, x: +c.getBounds().x.toFixed(1), r: +c.getBounds().right.toFixed(1), depth: c.depth } : null }; })()`);
  const p = await uiPoint(`${U}.ability`);
  return { ...b, px: p.x, py: p.y };
};
const state = () => evaluate(`(() => { const s = ${G}, u = ${U}; return { paused: s.paused, frozen: s.frozen, menu: !!u.menu, muted: (JSON.parse(localStorage.getItem('${KEY}') || '{}') || {}).muted === true,
  fsAsked: window.fsAsked, saved: (JSON.parse(localStorage.getItem('${KEY}') || '{}') || {}).power ?? null, cd: s.abilityCooldown, left: !!u.sticks?.left, right: !!u.sticks?.right }; })()`);
// Everything on the open menu: its words and buttons, as boxes.
// (Images by their centre only: the build orb breathes.) Which button has the focus too.
const menuLayout = () => evaluate(`(() => { const u = ${U}; return [...u.menu.list.map(o => { const b = o.getBounds ? o.getBounds() : null;
  const box = !b ? null : o.type === 'Image' ? [+b.centerX.toFixed(1), +b.centerY.toFixed(1)] : [+b.x.toFixed(1), +b.y.toFixed(1), +b.width.toFixed(1), +b.height.toFixed(1)];
  return [o.type, o.text ?? '', o.visible, box].join('|'); }), 'focus ' + u.focused]; })()`);
// Where a spot (shares of the room inside the margin, on a phone its right half) puts the button's centre.
const fromShares = (s, w, h) => { const x0 = Math.max(PAD + RIM, w / 2 + HIT); return { x: x0 + s.x * (w - PAD - RIM - x0), y: PAD + RIM + s.y * (h - 2 * (PAD + RIM)) }; };
const inside = (b) => b.x - RIM >= PAD - 0.5 && b.x + RIM <= b.w - PAD + 0.5 && b.y - RIM >= PAD - 0.5 && b.y + RIM <= b.h - PAD + 0.5;
// All of its press area right of the middle.
const rightHalf = (b) => b.x - HIT >= b.w / 2 - 0.5;
// A touch drag: down at (x0, y0), a few moves, up at (x1, y1).
const drag = async (x0, y0, x1, y1, steps = 8) => {
  await touchEv('touchStart', [[x0, y0, 5]]); await sleep(60);
  for (let i = 1; i <= steps; i++) { await touchEv('touchMove', [[x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, 5]]); await sleep(25); }
  await sleep(60); await touchEv('touchEnd', []); await sleep(150);
};
// A tap on the button, the state read while the finger is still down.
const press = async (b) => {
  await touchEv('touchStart', [[b.px, b.py, 7]]); await sleep(120);
  const s = await state();
  await touchEv('touchEnd', []); await sleep(150);
  return s;
};
const near = (a, b, tol = 1.5) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;

// One phone size: pause, drag (ending over buttons), resume, fire, reload, fire again.
async function phone(tag, target, lands = target) {
  await startRun();
  const play = await power();
  check(`${tag}: in play, the power button shows`, play.vis, play);
  await evaluate(`${G}.pauseGame()`); await sleep(400);
  const before = await menuLayout();
  let b = await power();
  let s = await state();
  check(`${tag}: paused, the button stays up, over the pause menu`, b.vis && s.paused && b.menuDepth !== null && b.depth > b.menuDepth, b);
  check(`${tag}: paused, it sits where it was in play`, near(b, play), { paused: b, play });
  await shot(`${tag}-paused.png`);

  // 1. Dragged onto the resume button (its right end, past the middle) and let go there: it moves; resume isn't pressed.
  const resume = await evaluate(`(() => { const r = ${U}.menu.list.find(o => o.type === 'Rectangle' && o.input && Math.abs(o.x - ${U}.w / 2) < 1 && o.y < ${U}.h * 0.6); return { x: r.x, y: r.y }; })()`);
  const onResume = { x: resume.x + 70, y: resume.y };
  await drag(b.px, b.py, onResume.x, onResume.y);
  let m = await power(); s = await state();
  check(`${tag}: dragged by touch, it follows the finger`, near(m, onResume), { at: m, to: onResume });
  check(`${tag}: let go on resume: still paused, the menu still up`, s.paused && s.frozen && s.menu, s);

  // 2. Over to the top-left corner, past the edge, let go on the sound button: it stops at the middle line and inside
  // the margin; sound unchanged.
  const muted = s.muted;
  await drag(m.px, m.py, 92, 30);
  m = await power(); s = await state();
  check(`${tag}: dragged left, it stops at the middle, its press area clear of the move thumb's half`, rightHalf(m) && Math.abs(m.x - HIT - m.w / 2) < 1, m);
  check(`${tag}: dragged past the top, it stops inside the margin`, inside(m) && Math.abs(m.y - (PAD + RIM)) < 1, m);
  check(`${tag}: let go over the sound button: sound unchanged, still paused`, s.muted === muted && s.paused && s.menu, s);

  // 3. Over to the top right, the finger off the button and on the fullscreen button, then on the resume corner.
  const fs = await evaluate(`${U}.fsBtn ? { x: ${U}.fsBtn.x, y: ${U}.fsBtn.y } : null`);
  if (fs) {
    await drag(m.px, m.py, fs.x + 14, fs.y - 20);
    s = await state();
    check(`${tag}: let go with the finger on the fullscreen button: no fullscreen, still paused`, s.fsAsked === 0 && s.paused && s.menu, s);
  }
  m = await power();
  await drag(m.px, m.py, m.w - PAD - 22 + 10, PAD + 14 - 20);
  m = await power(); s = await state();
  check(`${tag}: let go with the finger on the resume corner: still paused`, s.paused && s.frozen && s.menu, s);
  check(`${tag}: the corner keeps it on screen`, inside(m), m);

  // 4. Down to its spot for play.
  await drag(m.px, m.py, target.x, target.y, 10);
  m = await power(); s = await state();
  const after = await menuLayout();
  check(`${tag}: it lands where it was let go${lands === target ? '' : ', or as near as the middle allows'}`, near(m, lands) && rightHalf(m), { at: m, lands });
  check(`${tag}: the pause menu itself is unchanged`, JSON.stringify(after) === JSON.stringify(before), after.filter((x, i) => x !== before[i]));
  check(`${tag}: the spot is saved, as shares of the room inside the margin`, !!s.saved && near(fromShares(s.saved, m.w, m.h), m, 0.5), { saved: s.saved, at: m });
  await shot(`${tag}-dragged.png`);

  // Resume with the menu's own button: buttons still work after a drag.
  await tap(resume.x, resume.y, 6); await sleep(500);
  s = await state(); b = await power();
  check(`${tag}: resume still resumes`, !s.paused && !s.menu, s);
  check(`${tag}: in play the button is at its new spot, back under the corner buttons`, b.vis && near(b, lands) && b.depth < 150, b);
  await shot(`${tag}-play.png`);
  s = await press(b);
  check(`${tag}: a tap there fires the power`, s.cd > 5, s);
  check(`${tag}: and starts neither stick`, !s.left && !s.right, s);

  // A reload keeps the spot; the power fires from there.
  await evaluate(`location.reload(), true`).catch(() => true);
  await sleep(4000); await ready();
  await startRun();
  b = await power(); s = await state();
  check(`${tag}: after a reload, the button is where it was left`, b.vis && near(b, lands), { b, lands, saved: s.saved });
  s = await press(b);
  check(`${tag}: and fires from there`, s.cd > 5 && !s.left && !s.right, s);
}

await phone('844', { x: 600, y: 150 });

// ---- A resize to a smaller phone: the spot keeps its shares, on screen.
const saved844 = (await state()).saved;
await send('Emulation.setDeviceMetricsOverride', { width: 667, height: 375, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
await sleep(900);
let b = await power();
check('resized to 667x375: the button keeps its shares, on screen, on the right half', b.w === 667 && near(b, fromShares(saved844, 667, 375)) && inside(b) && rightHalf(b), { b, saved844 });

// ---- A turn to portrait (the game pauses under its "turn your phone" screen) and back: the same spot.
const landscape = { x: b.x, y: b.y };
await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'portraitPrimary', angle: 0 } });
await sleep(900);
b = await power();
check('turned to portrait: paused, the button on the menu, inside the margin, on the right half', b.vis && (await state()).paused && b.w === 375 && inside(b) && rightHalf(b), b);
await send('Emulation.setDeviceMetricsOverride', { width: 667, height: 375, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
await sleep(900);
b = await power();
check('turned back: the button is where it was', b.w === 667 && near(b, landscape), { b, landscape });
await evaluate(`${G}.resumeGame()`); await sleep(300);

// ---- The smaller phone, fresh from a reload: the same again, let go on the left (the move thumb's half): it stays at the middle.
await evaluate(`location.reload(), true`).catch(() => true);
await sleep(4000); await ready();
await phone('667', { x: 160, y: 250 }, { x: 667 / 2 + HIT, y: 250 });

// ---- The desktop, by mouse, in its own process (each harness ends its own process when done).
const { spawnSync } = await import('node:child_process');
const r = spawnSync(process.execPath, [new URL('./dragdesk.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), process.argv[2] + '-desk'], { encoding: 'utf-8' });
process.stdout.write(r.stdout + r.stderr);
t.done();
