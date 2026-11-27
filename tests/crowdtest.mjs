// The crowd speaks, one line per class (Max, 2026-11-26), as rarely as the core's "not yet": on about one use
// of the power in five, never twice within 30 s of play. Phase: one just charmed asks "who am i?". Burst: one
// thrown off but alive says "i'm scared". Brace: the first knocked back says "i could have sworn i'd hit him".
// Shown with labels off too.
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
// Burst: enemies in reach that live through it are thrown off; one of them is scared.
const tough = `s.enemies.getChildren().filter(e => e.active).forEach((e, i) => { s.forget(e); s.uncharm(e); e.setData({ lost: 0, hp: 1e9, knock: 0 }); e.setPosition(s.player.x + Math.cos(i * 2.1) * 50, s.player.y + Math.sin(i * 2.1) * 50); })`;
const said = (words) => `s.thoughts.filter(x => x.on && x.on.active && x.text.text === ${JSON.stringify(words)}).length`;
const burst = (roll, elapsed) => evaluate(`(() => { const s = ${G}; s.elapsed = ${elapsed}; ${tough};
  const r = Math.random; Math.random = () => ${roll}; try { s.burst(); } finally { Math.random = r; } return { scared: ${said("i'm scared")}, alive: s.enemies.getChildren().filter(e => e.active).length }; })()`);
r = await burst(0, 300);
check('burst, the one in five: one it threw off says "i\'m scared"', r.scared === 1 && r.alive === 3, r);
r = await burst(0, 310);
check('within 30 s, no one does', r.scared === 0, r);

// Brace: whether it speaks is rolled when the brace goes up; then the first it knocks back says it, only that one.
const brace = (roll, elapsed) => evaluate(`(() => { const s = ${G}; s.elapsed = ${elapsed}; ${tough}; s.thoughts.forEach(x => s.forget(x.on || s.player));
  const r = Math.random; Math.random = () => ${roll}; try { s.braceSays = s.crowdMay(); } finally { Math.random = r; }
  const held = s.frozen; s.frozen = false; s.braceLeft = 2; const es = s.enemies.getChildren().filter(e => e.active); es.forEach(e => e.setData('shoved', -1)); s.braceShove(es[0]); s.braceShove(es[1]); s.braceLeft = 0; s.frozen = held;
  return { held, sworn: ${said("i could have sworn i'd hit him")}, first: s.thoughts.find(x => x.on === es[0])?.text.text ?? null }; })()`);
r = await brace(0.5, 400);
check('brace, four in five: no words', r.sworn === 0, r);
r = await brace(0, 400);
check('brace, the one in five: the first it knocks back says "i could have sworn i\'d hit him", only that one', r.sworn === 1 && r.first === "i could have sworn i'd hit him", r);
await sleep(150);
await shot('sworn.png');
t.done();
