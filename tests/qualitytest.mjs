// The speed watch (Max, 2026-12-03: the words went soft and stayed that way). Slow frames lower the
// render size a step at a time; quick ones raise it again, though not back to a size that was too slow
// in the last minute; and words made while it drew small are redrawn sharp once it draws bigger.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9433, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390, dsf: 1 });
const { evaluate, sleep, check, G, U } = t;

// The steps, on a copy of the module of its own (the game's isn't touched): a run of 3 s spells, each
// its average frame time (ms) and when it ended (ms).
const judge = (spells) => evaluate(`import('/src/display.ts?t=' + Date.now() + Math.floor(Math.random() * 1e6)).then(m => [${spells.map(([ms, at]) => `[${ms}, ${at}]`).join(',')}]
  .map(([ms, at]) => { const v = m.judgeSpeed(ms, at); return v && v + ' ' + m.pixelRatio().toFixed(2); }).filter(v => v))`);
const SLOW = 40, QUICK = 16, OK = 24;
const slow = (from, n) => Array.from({ length: n }, (_, i) => [SLOW, from + i * 3000]);
const quick = (from, n) => Array.from({ length: n }, (_, i) => [QUICK, from + i * 3000]);

const down = await judge(slow(0, 8));
check('slow spells, two at a time, lower it a step each down to the floor (0.6 here)', JSON.stringify(down) === JSON.stringify(['lower 0.80', 'lower 0.64', 'lower 0.60']), down);
const steady = await judge([...slow(0, 1), [OK, 3000], ...slow(6000, 1), [OK, 9000]]);
check('one slow spell at a time, or in-between frames, change nothing', steady.length === 0, steady);
const soon = await judge([...slow(0, 6), ...quick(18000, 6)]);
check('quick again within the minute: it waits rather than go back to a size that was too slow', JSON.stringify(soon) === JSON.stringify(['lower 0.80', 'lower 0.64', 'lower 0.60']), soon);
const back = await judge([...slow(0, 6), ...quick(80000, 9), ...quick(110000, 3)]);
check('after the minute, quick spells, three at a time, raise it a step each, back to full', JSON.stringify(back) === JSON.stringify(['lower 0.80', 'lower 0.64', 'lower 0.60', 'raise 0.75', 'raise 0.94', 'raise 1.00']), back);
const swing = await judge([...slow(0, 2), ...quick(9000, 3), ...quick(70000, 3)]);
check("too slow at full: it doesn't swing straight back, then tries again after the minute", JSON.stringify(swing) === JSON.stringify(['lower 0.80', 'raise 1.00']), swing);

// In the game: drawn small, the pause menu's words are made soft; drawn full again, they're sharpened.
await evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.stats.maxHp = s.hp = 1e9; return true; })()`);
await sleep(800);
const full = await evaluate(`game.scale.width`);
await evaluate(`import('/src/display.ts').then(m => { m.lowerQuality(); m.lowerQuality(); m.lowerQuality(); return true; })`);
await sleep(300);
await evaluate(`${G}.pauseGame()`); await sleep(600);
const words = `(${U}.menu.list.filter(o => o.type === 'Text').map(o => +o.style.resolution.toFixed(2)))`;
const small = { width: await evaluate(`game.scale.width`), res: await evaluate(words) };
check('drawn small: a smaller canvas, and the menu words made at 0.6', small.width < full * 0.65 && small.res.every((r) => r === 0.6), { full, small });
await evaluate(`import('/src/display.ts').then(m => { m.raiseQuality(); m.raiseQuality(); m.raiseQuality(); m.sharpenText(game); return true; })`);
await sleep(300);
const big = { width: await evaluate(`game.scale.width`), res: await evaluate(words) };
check('drawn full again: the canvas back to full, and those words redrawn sharp', big.width === full && big.res.every((r) => r === 1), { full, big });
t.done();
