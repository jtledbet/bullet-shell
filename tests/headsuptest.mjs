// A photosensitivity heads-up (Max approved the words, 2026-11-26): once per device, a card before anything
// moves, held until a click (or tap, Enter, Space); never again on that device; and always on the pause menu.
import { open } from './cdp.mjs';

const WORDS = 'heads up: bright flashes and moving patterns. if light affects you, play with care and stop if you feel unwell.';
const t = await open({ out: process.argv[2], port: 9393, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390, warned: false });
const { evaluate, sleep, check, shot, click, ready, menuTexts, G, U } = t;
// Every text the UI shows, cards (containers) included.
const uiTexts = () => evaluate(`${U}.children.list.flatMap(o => o.type === 'Container' ? o.list.map(c => ({ c, a: o.alpha * c.alpha, v: o.visible })) : [{ c: o, a: o.alpha, v: o.visible }])
  .filter(x => x.c.type === 'Text' && x.v && x.c.visible && x.a > 0.05).map(x => x.c.text)`);

const state = () => evaluate(`(() => { const s = ${G}; return { frozen: s.frozen, warning: s.warning, paused: !s.physics.world.enabled || s.physics.world.isPaused,
  saved: (JSON.parse(localStorage.getItem('bullet-shell:save:v1') || '{}') || {}).warned === true }; })()`);
let ui = await uiTexts(); let s = await state();
check('a fresh device: the heads-up, word for word, with how to go on', ui.includes(WORDS) && ui.includes('click to begin'), ui);
check('and the game holds still under it', s.frozen && s.warning, s);
await shot('headsup.png');

await sleep(700);
await click(422, 195);
await sleep(500);
ui = await uiTexts(); s = await state();
check('a click: the card goes and the game goes on', !ui.includes(WORDS) && !s.frozen && !s.warning, { ui, s });
check('the device remembers it', s.saved, s);

await evaluate(`location.reload(), true`).catch(() => true);
await sleep(4000); await ready(); await sleep(500);
ui = await uiTexts(); s = await state();
check('next load: no card', !ui.includes(WORDS) && !s.frozen, { ui, s });

await evaluate(`(() => { ${G}.pauseGame(); return true; })()`); await sleep(400);
const menu = await menuTexts();
check('the pause menu always says it', menu.includes(WORDS), menu);
await shot('pause-headsup.png');
t.done();
