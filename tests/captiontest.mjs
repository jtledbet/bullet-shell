// Captions under resume, reorient and retire, always shown, so a phone can read them (Max, 2026-11-26: "am I
// starting over or am I starting over"; "Yes, as captions"). His approved words, on the pause menu and on the
// death screen (with and without resume), at phone sizes: each under its own button, inside its width, on screen,
// and clear of every other word and button (the heads-up line and the version too). On a big screen the pause
// menu's buttons keep their old places.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9396, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390, dsf: 1, mobile: true, touch: true });
const { evaluate, send, shot, check, sleep, G, U } = t;

const PAUSE = {
  resume: 'back to this run.',
  reorient: 'give up this run and start over from orientation.',
  retire: 'end this run and leave for the games page.',
};
const OVER = {
  resume: 'a new run as the same core. your class stays and orientation is skipped. levels, upgrades and gems start over.',
  reorient: 'a new run from orientation. you choose your class again. everything starts over.',
  retire: 'leave the game for the games page.',
};

// A calm core in the run, nothing arriving, nothing firing.
await evaluate(`(() => { const s = ${G}; s.traits = { hard: 0, calm: 2, rage: 0 }; s.lastTrait = 'calm'; s.endTutorial('absorbed'); s.traits = { hard: 0, calm: 2, rage: 0 }; s.lastTrait = 'calm';
  s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.rescued = true; s.stats.maxHp = s.hp = 1e9; s.xpToNext = () => 1e9; return true; })()`);
await sleep(600);

// Every word and button in the open menu, as boxes in the UI's own pixels.
const layout = () => evaluate(`(() => { const u = ${U}, list = u.menu.list;
  const box = (o) => { const b = o.getBounds(); return { x: +b.x.toFixed(1), y: +b.y.toFixed(1), r: +b.right.toFixed(1), b: +b.bottom.toFixed(1) }; };
  const texts = list.filter(o => o.type === 'Text' && o.visible && o.text).map(o => ({ text: o.text, size: parseFloat(o.style.fontSize), ...box(o) }));
  const buttons = list.filter(o => o.type === 'Rectangle' && o.input && o.isStroked).map(o => ({ label: (list.find(t => t.type === 'Text' && Math.abs(t.x - o.x) < 2 && Math.abs(t.y - o.y) < 2) || {}).text, cy: +o.y.toFixed(1), ...box(o) }));
  return { w: u.w, h: u.h, texts, buttons }; })()`);
const meets = (a, b) => a.x < b.r - 1 && b.x < a.r - 1 && a.y < b.b - 1 && b.y < a.b - 1;

// Each caption: the approved words, under its own button (centred, just below), no wider than it, on screen,
// readable, and touching nothing else.
function checkCaptions(tag, l, words) {
  for (const [button, text] of Object.entries(words)) {
    const cap = l.texts.find((x) => x.text === text);
    const btn = l.buttons.find((b) => b.label === button);
    check(`${tag}: "${button}" has its caption, word for word`, !!cap && !!btn, { button, found: !!cap, buttons: l.buttons.map((b) => b.label) });
    if (!cap || !btn) continue;
    const mid = (o) => (o.x + o.r) / 2;
    check(`${tag}: "${button}"'s caption sits just under it, centred`, Math.abs(mid(cap) - mid(btn)) < 2 && cap.y >= btn.b - 0.5 && cap.y - btn.b <= 8, { cap, btn });
    check(`${tag}: "${button}"'s caption is no wider than its button`, cap.r - cap.x <= btn.r - btn.x + 0.5, { cap: +(cap.r - cap.x).toFixed(1), btn: +(btn.r - btn.x).toFixed(1) });
    check(`${tag}: "${button}"'s caption is on screen and at least 12 px`, cap.x >= 0 && cap.r <= l.w && cap.y >= 0 && cap.b <= l.h && cap.size >= 12, { cap, w: l.w, h: l.h });
    const others = [...l.texts.filter((x) => x !== cap), ...l.buttons.filter((b) => b !== btn)];
    const hit = others.filter((o) => meets(cap, o));
    check(`${tag}: "${button}"'s caption touches nothing else`, hit.length === 0, hit.map((o) => o.text ?? o.label ?? 'a button'));
  }
}

// ---- The pause menu, on a phone.
await evaluate(`${G}.pauseGame()`); await sleep(400);
let l = await layout();
checkCaptions('pause, 844x390', l, PAUSE);
const headsUp = l.texts.find((x) => x.text.startsWith('heads up:'));
const caps = Object.values(PAUSE).map((text) => l.texts.find((x) => x.text === text)).filter(Boolean);
check('pause, 844x390: the heads-up line stays where it was (h x 0.8), below every caption', !!headsUp && Math.abs(headsUp.y - l.h * 0.8) < 3 && caps.every((c) => c.b <= headsUp.y), { headsUp: headsUp?.y, bottoms: caps.map((c) => c.b) });
check('pause, 844x390: the version shows', l.texts.some((x) => /^v\d+\.\d+\.\d+/.test(x.text)), l.texts.map((x) => x.text));
await shot('pause-844.png');

// ---- The death screen after a run (resume is offered), then one with no core to resume as.
await evaluate(`(() => { ${G}.resumeGame(); ${G}.gameOver(); return true; })()`); await sleep(500);
l = await layout();
checkCaptions('death screen, 844x390', l, OVER);
check('death screen: the version shows there too', l.texts.some((x) => /^v\d+\.\d+\.\d+/.test(x.text)), l.texts.map((x) => x.text));
await shot('over-844.png');
await evaluate(`(() => { ${U}.showGameOver(${G}.hudState(), false, null, () => {}); return true; })()`); await sleep(300);
l = await layout();
checkCaptions('death screen without resume, 844x390', l, { reorient: OVER.reorient, retire: OVER.retire });
check('death screen without resume: no resume caption', !l.texts.some((x) => x.text === OVER.resume));
await shot('over-noresume-844.png');

// ---- A smaller phone: every screen again.
await send('Emulation.setDeviceMetricsOverride', { width: 667, height: 375, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
await sleep(900);
l = await layout();
check('667x375: the menu took the new size', l.w === 667 && l.h === 375, { w: l.w, h: l.h });
checkCaptions('death screen without resume, 667x375', l, { reorient: OVER.reorient, retire: OVER.retire });
await evaluate(`(() => { ${U}.showGameOver(${G}.hudState(), false, () => {}, () => {}); return true; })()`); await sleep(300);
checkCaptions('death screen, 667x375', await layout(), OVER);
await shot('over-667.png');
await evaluate(`(() => { ${U}.showPause(() => {}, () => {}); return true; })()`); await sleep(300);
l = await layout();
checkCaptions('pause, 667x375', l, PAUSE);
const hu = l.texts.find((x) => x.text.startsWith('heads up:'));
check('pause, 667x375: every caption above the heads-up line', !!hu && Object.values(PAUSE).every((text) => (l.texts.find((x) => x.text === text)?.b ?? 1e9) <= hu.y), { hu: hu?.y });
await shot('pause-667.png');

// ---- A big screen: the pause menu's buttons keep their old places and size.
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await sleep(900);
await evaluate(`(() => { ${U}.showPause(() => {}, () => {}); return true; })()`); await sleep(300);
l = await layout();
checkCaptions('pause, 1280x720', l, PAUSE);
const at = (label) => l.buttons.find((b) => b.label === label);
check('pause, 1280x720: resume at h x 0.47, reorient and retire at h x 0.68, full height', Math.abs(at('resume')?.cy - l.h * 0.47) < 1 && Math.abs(at('reorient')?.cy - l.h * 0.68) < 1 && Math.abs(at('retire')?.cy - l.h * 0.68) < 1 && Math.abs(at("resume").b - at("resume").y - 56) < 2.5,
  l.buttons.filter((b) => ['resume', 'reorient', 'retire'].includes(b.label)).map((b) => [b.label, b.cy, +(b.b - b.y).toFixed(1)]));
await shot('pause-1280.png');
t.done();
