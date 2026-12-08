// Every shot of yours passes through a charmed enemy, aimed or not, and so do flares (Max, 2026-11-26:
// "Yes, all shots"). A bolt or a spark flies through one and hits the enemy behind it; a flare doesn't
// burst on one; a flare's blast spares charmed ones in its reach and hurts the rest.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9395, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390 });
const { evaluate, sleep, check, G } = t;

// A calm core in the run: nothing arriving, no auto-fire, no level-up cards, can't die.
await evaluate(`(() => { const s = ${G}; s.traits = { hard: 0, calm: 3, rage: 0 }; s.lastTrait = 'calm'; s.endTutorial('absorbed'); s.traits = { hard: 0, calm: 3, rage: 0 }; s.lastTrait = 'calm';
  s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.rescued = true; s.stats.maxHp = s.hp = 1e9; s.xpToNext = () => 1e9; s.enemies.getChildren().forEach(e => e.disableBody(true, true)); return true; })()`);
await sleep(1200);

// Enemies held where they're put: a knock that never ends, with no speed, keeps them still (and a charm from wearing off).
await evaluate(`(() => { const s = ${G};
  window.__put = (dx, dy, hp) => { const before = new Set(s.enemies.getChildren().filter(o => o.active)); s.spawnEnemy();
    const e = s.enemies.getChildren().find(o => o.active && !before.has(o)); e.setPosition(s.player.x + dx, s.player.y + dy); e.body.reset(e.x, e.y); e.setData('hp', hp); return e; };
  window.__hold = (e) => { e.body.setVelocity(0, 0); e.setData('knock', 1e9); };
  // A: close by, to be charmed. B: in line behind it, too far to be charmed.
  window.__a = __put(120, 0, 50); window.__b = __put(600, 0, 1e6);
  s.loseEnemies(); __hold(__a); __hold(__b); return true; })()`);
const state = () => evaluate(`(() => { const a = __a, b = __b; return { aCharmed: !!a.getData('charmed'), aHp: a.getData('hp'), aActive: a.active, bCharmed: !!b.getData('charmed'), bHp: b.getData('hp') }; })()`);
const s0 = await state();
check('set-up: the near one is charmed, the far one behind it is not', s0.aCharmed && !s0.bCharmed && s0.aHp === 50, s0);

// A bolt straight through the charmed one, at the one behind.
await evaluate(`(() => { const s = ${G}; window.__bolt = s.bullets.getFirstDead(); s.shoot(0, 520, 2, false); return true; })()`);
for (let i = 0; i < 40 && (await evaluate(`__b.getData('hp')`)) === 1e6; i++) await sleep(100);
const s1 = await state();
check('a bolt passes through a charmed enemy: still charmed, not hurt', s1.aCharmed && s1.aHp === 50, s1);
check('and hits the enemy behind it', s1.bHp < 1e6, s1);

// A shotgun spark, the same way.
await evaluate(`(() => { const s = ${G}; const b = __b; b.setPosition(s.player.x + 400, s.player.y); b.body.reset(b.x, b.y); __hold(b); b.setData('hp', 1e6); s.blastId++; s.shoot(0, 620, 2, true); return true; })()`);
for (let i = 0; i < 40 && (await evaluate(`__b.getData('hp')`)) === 1e6; i++) await sleep(100);
const s2 = await state();
check('a shotgun spark passes through a charmed enemy too', s2.aCharmed && s2.aHp === 50, s2);
check('and hits the one behind it', s2.bHp < 1e6, s2);

// A flare sitting on the charmed one: it doesn't burst there. A third enemy, not charmed, is inside the blast's reach but not touching the flare.
const fl = await evaluate(`import('/src/display.ts').then(m => { const s = ${G}, T = m.TEX_SCALE, a = __a;
  window.__c = __put(a.x - s.player.x, a.y - s.player.y + 55, 1e6); __hold(__c);
  const f = window.__f = s.flares.get(); f.enableBody(true, a.x, a.y, true, true);
  f.setScale(1 / T).setCircle(7 * T, 5 * T, 5 * T).setDepth(5); f.body.setVelocity(0, 0); f.setData('life', 0.8);
  return { c: !!__c.getData('charmed'), gap: Math.round(Math.hypot(__c.x - a.x, __c.y - a.y)) }; })`);
await sleep(300);
const onA = await evaluate(`(() => ({ flare: __f.active, overlap: Math.hypot(__f.x - __a.x, __f.y - __a.y) < 4 }))()`);
check('a flare touching a charmed enemy does not burst on it', onA.flare && onA.overlap && !fl.c, { ...onA, ...fl });

// When its life runs out it bursts where it is: the charmed one in reach is spared, the other is hit.
for (let i = 0; i < 40 && (await evaluate(`__f.active`)); i++) await sleep(100);
const s3 = await evaluate(`(() => ({ burst: !__f.active, aCharmed: !!__a.getData('charmed'), aHp: __a.getData('hp'), cHp: __c.getData('hp') }))()`);
check("a flare's blast spares a charmed enemy in its reach", s3.burst && s3.aCharmed && s3.aHp === 50, s3);
check('and hurts the uncharmed one beside it', s3.cHp < 1e6, s3);
t.done();
