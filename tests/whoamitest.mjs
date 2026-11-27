// A charmed enemy wonders "who am i?" (Max, 2026-11-26), as rarely as the core's "not yet": on about one
// phase in five, never twice within 30 s of play, one of those just charmed. Shown with labels off too.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9390, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390 });
const { evaluate, shot, check, sleep, G } = t;
await evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.stats.maxHp = s.hp = 1e9; s.xpToNext = () => 1e9;
  s.enemies.getChildren().forEach(e => e.disableBody(true, true)); s.traits = { hard: 0, calm: 2, rage: 0 }; s.lastTrait = 'calm';
  for (let i = 0; i < 3; i++) s.spawnEnemy(); return true; })()`);
await sleep(1200);

// Three enemies just inside the charm's reach, then a phase's charm with Math.random fixed for it (0: the one in five; 0.5: the other four).
const phase = (roll, elapsed) => evaluate(`(() => { const s = ${G}; s.elapsed = ${elapsed};
  const es = s.enemies.getChildren().filter(e => e.active); const r0 = s.charmRadius() * 0.6;
  es.forEach((e, i) => { s.forget(e); s.uncharm(e); e.setData('lost', 0); e.setPosition(s.player.x + Math.cos(i * 2.1) * r0, s.player.y + Math.sin(i * 2.1) * r0); });
  const r = Math.random; Math.random = () => ${roll}; try { s.loseEnemies(); } finally { Math.random = r; }
  const said = es.map(e => s.thoughts.find(x => x.on === e)).filter(Boolean).map(x => ({ words: x.text.text, left: +x.left.toFixed(1) }));
  return { charmed: es.filter(e => e.getData('charmed')).length, said }; })()`);
const asks = (r) => r.said.filter((x) => x.words === 'who am i?');
const labels = await evaluate(`import('/src/storage.ts').then(m => m.labelsOn())`);

let r = await phase(0, 100);
check('labels off, the one in five: one of the charmed says "who am i?", the rest "?"', labels === false && r.charmed === 3 && asks(r).length === 1 && r.said.filter((x) => x.words === '?').length === 2, { ...r, labels });
check('long enough to read: 2.5 s', asks(r).length === 1 && asks(r)[0].left === 2.5, r);
await sleep(150);
await shot('whoami.png');

r = await phase(0, 120);
check('within 30 s, no one asks', asks(r).length === 0 && r.charmed === 3, r);
r = await phase(0.5, 131);
check('after 30 s, four phases in five: no one asks', asks(r).length === 0, r);
r = await phase(0, 131);
check('and the fifth asks again', asks(r).length === 1, r);
t.done();
