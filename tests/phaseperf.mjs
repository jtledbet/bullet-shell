// Max's slow phase scene (2026-11-27, 34 fps at lv 11): a ball of charmed enemies packed round the
// core, red ones wandering about, gems in the purse. Rebuilds it, then times each part of the frame.
// Not a pass/fail check: it prints numbers to compare before and after a change.
//
//   node tests/phaseperf.mjs <out>      env: CHARMED=150 RED=150 GEMS=0 SECONDS=6 W=1920 H=1080 GAME_URL
import { open } from './cdp.mjs';

const CHARMED = +(process.env.CHARMED ?? 150), RED = +(process.env.RED ?? 150), GEMS = +(process.env.GEMS ?? 0);
const SECONDS = +(process.env.SECONDS ?? 6);
const base = process.env.GAME_URL || 'http://127.0.0.1:5173/';
const t = await open({ out: process.argv[2], port: 9391, url: base + '?fullres', width: +(process.env.W ?? 1920), height: +(process.env.H ?? 1080) });
const { send, evaluate, shot, sleep, G, U, logs } = t;

// A phase core at level 11, nothing new spawning, nothing able to hurt it or level it up mid-measure.
await evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); s.traits = { hard: 0, calm: 5, rage: 0 }; s.lastTrait = 'calm';
  s.rescued = true; s.stats.maxHp = s.hp = 1e9; s.spawnTimer = 1e12; s.elapsed = 600; s.level = 11; s.purse = 542; s.xpToNext = () => 1e12;
  s.phaseLeft = s.powerFull = 1e6; s.abilityCooldown = 1e6;
  // Nothing is taken in, so the ball keeps its size and every window measures the same scene.
  s.takeIn = () => {};
  for (let i = 0; i < ${CHARMED + RED}; i++) s.spawnEnemy();
  const all = s.enemies.getChildren().filter(e => e.active), p = s.player;
  all.forEach((e, i) => {
    e.setData('hp', 1e12);
    if (i < ${CHARMED}) {
      // Packed round the core, as phase leaves them.
      const a = Math.random() * Math.PI * 2, d = 60 + Math.sqrt(Math.random()) * 200;
      e.setPosition(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d);
      e.setData({ lost: 1e6, charmed: true, absorb: 0, caught: 0, spreads: 0 });
      e.setTexture('enemy-charmed').clearTint();
    } else {
      // Lost you: wandering, a screen or so away.
      const a = Math.random() * Math.PI * 2, d = 320 + Math.random() * 600;
      e.setPosition(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d);
      e.setData({ lost: 1e6, charmed: false });
      s.physics.velocityFromRotation(Math.random() * Math.PI * 2, 30, e.body.velocity);
    }
  });
  for (let i = 0; i < ${GEMS}; i++) { const a = Math.random() * Math.PI * 2, d = 400 + Math.random() * 900; s.dropGem(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d); }
  return true; })()`);
await sleep(2500);
await shot('scene.png');

// Timers around each part of a frame, in the page. Each total is divided by the frames counted.
await evaluate(`(() => { const s = ${G}, u = ${U}, w = s.physics.world, acc = window.__acc = {};
  const wrap = (obj, name, label) => { const f = obj[name]; obj[name] = function (...a) { const t0 = performance.now(); try { return f.apply(this, a); } finally { acc[label] = (acc[label] || 0) + performance.now() - t0; } }; };
  wrap(s.sys, 'step', 'game: update + physics');
  wrap(s.sys, 'render', 'game: render');
  wrap(u.sys, 'step', 'ui: update');
  wrap(u.sys, 'render', 'ui: render');
  // The world steps from scene events it subscribed to at boot, so re-subscribe the timed versions.
  for (const [ev, m, label] of [['update', 'update', '  physics: bodies + colliders'], ['postupdate', 'postUpdate', '  physics: after']]) {
    s.sys.events.off(ev, w[m], w); wrap(w, m, label); s.sys.events.on(ev, w[m], w);
  }
  wrap(w.tree, 'load', '    physics: tree rebuild');
  const names = new Map([[s.enemies, 'enemies'], [s.bullets, 'bullets'], [s.enemyBullets, 'enemy shots'], [s.gems, 'gems'], [s.motes, 'motes'], [s.flares, 'flares'], [s.player, 'core']]);
  for (const c of [...w.colliders._active, ...w.colliders._pending]) wrap(c, 'update', '    ' + (c.overlapOnly ? 'overlap ' : 'collide ') + names.get(c.object1) + ' x ' + names.get(c.object2));
  for (const m of ['steerEnemies', 'pullGems', 'spinGems', 'updateThoughts', 'updateCore', 'drawCharmEdge', 'drawPowerArc', 'drawHardEdge', 'shedFlecks', 'followGrid', 'ageBullets', 'fire', 'enemiesShoot', 'drawReticle', 'mapState', 'hudState'])
    wrap(s, m, '  ' + m);
  wrap(u, 'updateHud', '  ui.updateHud');
  wrap(s.sys.displayList, 'depthSort', '  depthSort');
  return true; })()`);

const counts = () => evaluate(`(() => { const s = ${G}, on = (g) => g.getChildren().filter(o => o.active).length;
  return { enemies: on(s.enemies), charmed: s.enemies.getChildren().filter(e => e.active && e.getData('charmed')).length, gems: on(s.gems), bullets: on(s.bullets), shots: on(s.enemyBullets),
    texts: s.children.list.filter(o => o.type === 'Text' && o.visible).length, objects: s.children.list.length }; })()`);
const frames = () => evaluate(`new Promise(r => { const acc = window.__acc; for (const k in acc) acc[k] = 0; const t = []; let last = performance.now(); const end = last + ${SECONDS * 1000};
  const f = (now) => { t.push(now - last); last = now; if (now < end) requestAnimationFrame(f); else { const n = t.length; t.sort((a, b) => a - b);
    const parts = Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, +(v / n).toFixed(2)]));
    r({ frames: n, fps: +(1000 / (t.reduce((a, b) => a + b, 0) / n)).toFixed(1), avg: +(t.reduce((a, b) => a + b, 0) / n).toFixed(2), p95: +t[Math.floor(n * 0.95)].toFixed(2), parts }); } };
  requestAnimationFrame(f); })`);

// One measuring window: frame rate, the parts, and (with profile) self time by function.
const measure = async (label, profile = false) => {
  const before = await counts();
  if (profile) { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 200 }); await send('Profiler.start'); }
  const m = await frames();
  const prof = profile ? (await send('Profiler.stop')).result.profile : null;
  console.log(`
== ${label}`);
  console.log('scene:', JSON.stringify(before));
  console.log(`frames: ${m.frames} in ${SECONDS} s, ${m.fps} fps, avg ${m.avg} ms, p95 ${m.p95} ms`);
  console.log('ms per frame, by part:');
  for (const [k, v] of Object.entries(m.parts)) if (v >= 0.05 || /:/.test(k)) console.log('  ' + String(v).padStart(7) + '  ' + k);
  if (!prof) return m;
  const self = new Map(); const byId = new Map(prof.nodes.map((n) => [n.id, n]));
  let total = 0;
  prof.samples.forEach((id, i) => { const f = byId.get(id).callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`; self.set(k, (self.get(k) ?? 0) + prof.timeDeltas[i]); total += prof.timeDeltas[i]; });
  console.log('self time, top 20 (% of all samples):');
  for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log((v / total * 100).toFixed(1).padStart(6) + '%  ' + k);
  return m;
};

await measure('as is', !!process.env.PROFILE);
// EXPERIMENTS=1: switch one part off at a time, to see what each costs. Diagnosis only: these change the game.
if (process.env.EXPERIMENTS) {
  await evaluate(`${G}.charmRings.forEach(r => r.setAlpha(0)); ${G}.charmRing = () => {}`);
  await measure('experiment: no blue rings drawn round charmed enemies');
  await evaluate(`delete ${G}.charmRing`);
  await evaluate(`(() => { const s = ${G}; s.physics.world.colliders.getActive().find(c => c.object1 === s.enemies && c.object2 === s.enemies).active = false; })()`);
  await measure('experiment: enemies pass through each other');
  await evaluate(`(() => { const s = ${G}; s.physics.world.colliders.getActive().find(c => c.object1 === s.enemies && c.object2 === s.enemies).active = true; })()`);
  await sleep(1500);
  await measure('as is, again');
}
await shot('after.png');
t.done();
