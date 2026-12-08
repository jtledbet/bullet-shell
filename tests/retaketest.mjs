// Phasing again while taking an enemy in (Duncan, 2026-11-26: hostile enemies "invisible / spawning on my
// position", more often the more he phased). The take used to drop but not the shrink, so the enemy came back
// hostile beside the core at a third its size. Now one you've started taking in stays yours until it's in.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9391, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390 });
const { evaluate, sleep, check, G } = t;
await evaluate(`(() => { const s = ${G}; s.traits = { hard: 0, calm: 3, rage: 0 }; s.lastTrait = 'calm'; s.endTutorial('absorbed'); s.traits = { hard: 0, calm: 3, rage: 0 }; s.lastTrait = 'calm';
  s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.stats.maxHp = s.hp = 1e9; s.xpToNext = () => 1e9; s.enemies.getChildren().forEach(e => e.disableBody(true, true)); return true; })()`);
await sleep(1200);

// Charm one beside the core, take it a fifth of a second in, then phase again.
const r = await evaluate(`(() => { const s = ${G}; s.spawnEnemy(); const e = s.enemies.getChildren().find(o => o.active); window.__e = e; window.__full = e.scaleX;
  e.setPosition(s.player.x + 40, s.player.y); s.loseEnemies();
  for (let i = 0; i < 12; i++) s.takeIn(e);
  const before = +e.getData('absorb').toFixed(2); s.loseEnemies();
  return { before, after: +e.getData('absorb').toFixed(2), charmed: e.getData('charmed') }; })()`);
check('phasing again keeps the take going: still charmed, still partway in', r.before === 0.8 && r.after === 0.8 && r.charmed, r);

// Its charm runs out while it's still out of reach: it's drawn in all the same, never let go shrunk.
await evaluate(`(() => { const s = ${G}, e = window.__e; e.setPosition(s.player.x + 200, s.player.y); e.setData('lost', 0.001); return true; })()`);
await sleep(1500);
const end = await evaluate(`(() => { const e = window.__e; return { active: e.active, charmed: e.getData('charmed'), scale: +(e.scaleX / window.__full).toFixed(2) }; })()`);
check('it is taken in (or, if it ever comes back, at full size)', !end.active || (!end.charmed && end.scale > 0.95), end);

// Phasing again while a charmed one is out past the charm's reach: it's itself again, so it looks it, not blue
// and safe while it comes for you (review of the live build, 2026-12-08).
const far = await evaluate(`(() => { const s = ${G}; s.enemies.getChildren().forEach(o => o.disableBody(true, true)); s.spawnEnemy(); const e = s.enemies.getChildren().find(o => o.active);
  e.setPosition(s.player.x + 40, s.player.y); s.loseEnemies(); const blue = e.texture.key;
  e.setPosition(s.player.x + s.charmRadius() + 150, s.player.y); s.loseEnemies();
  return { blue, key: e.texture.key, charmed: e.getData('charmed') }; })()`);
check('phasing again with a charmed one out of reach: no longer charmed, and no longer blue', far.blue === 'enemy-charmed' && far.key === 'enemy' && !far.charmed, far);
t.done();
