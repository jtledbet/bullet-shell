// The crowd's rare words (Max, 2026-11-25): "you again...". Only on a run started with the death screen's
// "resume" (the same core, straight back in), about one such run in two, once, at a random moment 60 to 150 s in, from an
// enemy close to the core. Shown with labels off too.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9382, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390, dsf: 2 });
const { evaluate, shot, check, sleep, G, U } = t;
// No waves: jumping the run's clock ahead would otherwise open the offers screen, which holds the run.
const calm = `s.waves = () => {}; s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.stats.maxHp = s.hp = 1e9; s.xpToNext = () => 1e9; s.enemies.getChildren().forEach(e => e.disableBody(true, true))`;
await evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); ${calm}; return true; })()`);
await sleep(800);
const first = await evaluate(`${G}.youAgainAt`);
check('the first run after orientation: no "you again..."', first === null, { first });

// The death screen's "resume": the same core, straight back in. Its power's card is marked seen so it doesn't hold the run.
const again = `(() => { const u = ${U}; u.introduced.add('rage'); ${G}.scene.restart({ resume: { mode: 'heaven', traits: { hard: 0, calm: 0, rage: 2 }, lastTrait: 'rage' } }); return true; })()`;
const draws = [];
for (let i = 0; i < 12; i++) {
  await evaluate(again);
  await sleep(700);
  draws.push(await evaluate(`${G}.youAgainAt`));
}
const some = draws.filter((x) => x !== null);
check('"resume" runs: some get it, some don\'t, each at a moment 60 to 150 s in', some.length > 0 && some.length < draws.length && some.every((x) => x >= 60 && x <= 150), draws.map((x) => (x === null ? null : Math.round(x))));

// One "resume" run, its moment set by hand. An enemy placed by the core, or far off.
// `then` runs in the same frame, after the enemy is placed (a frame between them could let an old placement speak).
const place = (dx, then = '') => `(() => { const s = ${G}; s.enemies.getChildren().forEach(e => e.disableBody(true, true)); const e = s.enemies.get(); s.forget(e); e.enableBody(true, s.player.x + ${dx}, s.player.y - 30, true, true); e.setScale(0.25).setCircle(48, 16, 16).setAlpha(1).setTexture('enemy').clearTint();
  e.setData({ hp: 99, speed: 0, knock: 0, mood: 'chase', absorb: 0, shootCd: 99, charmed: false }); ${then}; return true; })()`;
const words = await evaluate(`import('/src/scenes/GameScene.ts').then(m => [...m.YOU_AGAIN_WORDS])`);
const said = () => evaluate(`(() => { const s = ${G}, words = ${JSON.stringify(words)}; const th = s.thoughts.find(x => x.on && words.includes(x.text.text)); return { said: !!th, on: th ? Math.round(th.on.x - s.player.x) : null, at: s.youAgainAt }; })()`);
await evaluate(`(() => { const s = ${G}; ${calm}; s.lulling = false; s.elapsed = 69; s.youAgainAt = 70; return true; })()`);
await evaluate(place(150));
await sleep(300);
let r = await said();
check('before its moment: nothing', !r.said && r.at === 70, r);
await evaluate(place(500, 's.elapsed = 80'));
await sleep(300);
r = await said();
check('its moment, but no enemy close: it waits', !r.said && r.at === 70, r);
const labels = await evaluate(`import('/src/storage.ts').then(m => m.labelsOn())`);
await evaluate(place(150));
await sleep(300);
r = await said();
check('then an enemy comes close: it says "you again..." (labels off too)', labels === false && r.said && r.on === 150 && r.at === null, { ...r, labels });
await shot('youagain.png');
await sleep(3000);
await evaluate(place(120, 's.elapsed = 140'));
await sleep(500);
r = await said();
check('once only: later in the run, nothing more', !r.said && r.at === null, r);

// Its words: several languages, each about as likely as the others (so English needn't come first).
const counts = await evaluate(`(() => { const s = ${G}, n = {}; s.lulling = false; s.enemies.getChildren().forEach(e => e.disableBody(true, true));
  const e = s.enemies.get(); e.enableBody(true, s.player.x + 100, s.player.y, true, true); e.setData({ charmed: false });
  for (let i = 0; i < 1000; i++) { s.forget(e); s.youAgainAt = 0; s.youAgain(); const th = s.thoughts.find(x => x.on === e); n[th.text.text] = (n[th.text.text] || 0) + 1; }
  s.forget(e); s.youAgainAt = null; return n; })()`);
const share = Object.values(counts).map((c) => c / 1000);
check(`${words.length} languages, English among them, each between half and one and a half times its fair share of 1000 draws`, words.length >= 6 && words.includes('you again...') && Object.keys(counts).length === words.length && share.every((x) => x > 0.5 / words.length && x < 1.5 / words.length), counts);

// The lull between waves: it holds off.
await evaluate(place(150, 's.youAgainAt = 70; s.lulling = true'));
await sleep(300);
r = await said();
check('not in the lull between waves', !r.said && r.at === 70, r);
await evaluate(`(() => { const s = ${G}; s.lulling = false; return true; })()`);

// Reorient: back to the beginning, a new run, no "you again...".
await evaluate(`${G}.scene.restart({})`);
await sleep(800);
await evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); return true; })()`);
await sleep(300);
check('after reorient: no "you again..."', (await evaluate(`${G}.youAgainAt`)) === null);
t.done();
