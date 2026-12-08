// Menus for the mouse and the keyboard (Max, 2026-11-26: "this should be playable for anybody"). One
// button has the focus and is the teal one; pointing at a button moves the focus there; WASD or the arrows
// move it to the nearest button that way; Enter presses it. Cards keep their colour and thicken.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9386, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390, dsf: 1 });
const { evaluate, shot, check, sleep, press, mouse, G, U } = t;
const TEAL = 0x5eead4, GREY = 0x475569;
await evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); s.waves = () => {}; s.spawnTimer = 1e9; s.stats.maxHp = s.hp = 1e9; s.xpToNext = () => 1e9; s.enemies.getChildren().forEach(e => e.disableBody(true, true)); return true; })()`);
await sleep(800);

// The pause menu's three words: which is teal, and which the menu says has the focus.
const look = () => evaluate(`(() => { const u = ${U}, l = u.menu.list; const edge = (w) => { const t = l.find(o => o.type === 'Text' && o.text === w); const b = l.find(o => o.type === 'Rectangle' && o.x === t.x && o.y === t.y); return b.strokeColor; };
  const f = u.focusables[u.focused]; const t = f && l.find(o => o.type === 'Text' && o.x === f.target.x && o.y === f.target.y);
  return { resume: edge('resume'), reorient: edge('reorient'), retire: edge('retire'), focus: t ? t.text : null, teal: u.focusables.filter(f => f.target.strokeColor === ${TEAL}).length }; })()`);
const D = ['d', 'KeyD', 68], S = ['s', 'KeyS', 83], A = ['a', 'KeyA', 65], W = ['w', 'KeyW', 87], UP = ['ArrowUp', 'ArrowUp', 38], ENTER = ['Enter', 'Enter', 13];

await evaluate(`${G}.pauseGame()`);
await sleep(600);
let p = await look();
check('pause opens with resume focused: the one teal button', p.focus === 'resume' && p.resume === TEAL && p.reorient === GREY && p.retire === GREY && p.teal === 1, p);
await press(...S);
await sleep(150);
p = await look();
check('S: down to reorient, now the teal one', p.focus === 'reorient' && p.reorient === TEAL && p.resume === GREY && p.teal === 1, p);
await press(...D);
await sleep(150);
p = await look();
check('D: across to retire', p.focus === 'retire' && p.retire === TEAL && p.teal === 1, p);
await press(...A);
await sleep(150);
await press(...UP);
await sleep(150);
p = await look();
check('A then the up arrow: back to reorient, then resume', p.focus === 'resume' && p.resume === TEAL, p);

// The mouse: pointing at retire moves the focus (and the teal) there.
const at = (w) => evaluate(`(() => { const u = ${U}, o = u.menu.list.find(o => o.type === 'Text' && o.text === '${w}'), r = game.canvas.getBoundingClientRect(), k = u.cameras.main.zoom * r.width / game.canvas.width; return { x: r.left + o.x * k, y: r.top + o.y * k }; })()`);
const r = await at('retire');
await mouse('mouseMoved', r.x, r.y, 'none');
await sleep(200);
p = await look();
check('the mouse over retire: retire is teal, resume grey', p.focus === 'retire' && p.retire === TEAL && p.resume === GREY && p.teal === 1, p);
await shot('pause-hover.png');
await mouse('mouseMoved', 5, 380, 'none');
await press(...W);
await sleep(150);
p = await look();
check('W from retire: up to resume', p.focus === 'resume', p);
await sleep(300);
await press(...ENTER);
await sleep(400);
check('Enter on resume: back to the game', !(await evaluate(`${G}.paused`)) && !(await evaluate(`!!${U}.menu`)));

// A toggle keeps the focus where it was when the menu rebuilds.
await evaluate(`${G}.pauseGame()`);
await sleep(600);
const sound = await at('sound: on');
await mouse('mouseMoved', sound.x, sound.y, 'none');
await sleep(150);
await sleep(300);
await press(...ENTER);
await sleep(300);
const after = await evaluate(`(() => { const u = ${U}, f = u.focusables[u.focused], l = u.menu.list, t = l.find(o => o.type === 'Text' && o.x === f.target.x && o.y === f.target.y); return t ? t.text : null; })()`);
check('Enter on sound: it flips, and the focus stays on it', after === 'sound: off', after);
await press(...ENTER);
await sleep(300);
await mouse('mouseMoved', 5, 380, 'none');
await evaluate(`${G}.resumeGame()`);
await sleep(300);

// The big pause's choices from the keyboard: the first has the focus (thicker, its own colour), D moves it, Enter takes it.
const picks = await evaluate(`import('/src/upgrades.ts').then(m => { const s = ${G}; const c = m.rollUpgrades(3, s.stats); window.__picked = null; s.frozen = true; s.physics.pause();
  s.ui.showThink({ trait: null, line: 'now what', picks: 1, roll: () => c, core: () => ({ x: 0.5, y: 0.79, r: 0.04 }), pick: (u) => { window.__picked = u.name; }, done: () => {} }); return c.map(u => u.name); })`);
await sleep(700);
const cards = () => evaluate(`(() => { const u = ${U}; return { focused: u.focused, widths: u.focusables.filter(f => !f.plain).map(f => f.target.lineWidth), colours: u.focusables.filter(f => !f.plain).map(f => f.target.strokeColor === f.colour) }; })()`);
let c = await cards();
check('think: the first choice has the focus, a thicker edge in its own colour', c.widths.length === 3 && c.widths[0] > c.widths[1] && c.colours.every(Boolean), c);
await press(...D);
await sleep(150);
c = await cards();
check('D: the second choice', c.widths[1] > c.widths[0] && c.widths[1] > c.widths[2], c);
await shot('cards-focus.png');
await sleep(300);
await press(...ENTER);
await sleep(400);
check('Enter: takes the second choice', (await evaluate(`window.__picked`)) === picks[1], { picked: await evaluate(`window.__picked`), picks });
t.done();
