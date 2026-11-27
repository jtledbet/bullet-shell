// Level-up cards lean toward the core's class, as the shop does (Max, 2026-11-26, as phase: "i didn't see a
// single blue one on my first level up"): at least one card from its own tree, about 60% for the others.
// Without a class, all alike. (Since the big pause, its choices are dealt the same way.) And the version shows on
// the think and the shop, not only the pause menu.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9394, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390, dsf: 2 });
const { evaluate, sleep, check, shot, G, U } = t;
await evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.stats.maxHp = s.hp = 1e9;
  s.enemies.getChildren().forEach(e => e.disableBody(true, true)); s.traits = { hard: 0, calm: 3, rage: 0 }; s.lastTrait = 'calm'; return true; })()`);
await sleep(1200);

// 400 deals each way: how many of each deal's three cards are calm's.
const deals = (lean) => evaluate(`import('/src/upgrades.ts').then(m => { const n = []; for (let i = 0; i < 400; i++) n.push(m.rollUpgrades(3, m.baseStats(), ${lean}).filter(u => u.trait === 'calm').length);
  return { least: Math.min(...n), mean: +(n.reduce((a, b) => a + b, 0) / n.length).toFixed(2), none: n.filter(x => x === 0).length }; })`);
const leaning = await deals(`'calm'`);
check('as phase, every level-up has at least one calm card', leaning.least >= 1, leaning);
check('and calm cards are most of the deal (about two of three)', leaning.mean >= 1.8 && leaning.mean <= 2.6, leaning);
const plain = await deals('null');
check('without a class, no lean: about one in three cards is calm\'s, as before', plain.mean > 0.65 && plain.mean < 1.15 && plain.none > 60, plain);

// The game's own big pause uses the core's class: one level banked 30 s ago brings it.
await evaluate(`(() => { const s = ${G}; s.pendingLevels = 1; s.bankedAt = s.elapsed - 30; return true; })()`);
for (let i = 0; i < 60 && !(await evaluate(`(() => { const t = ${U}.thought; return !!t?.cloud && t.cloud.scale === 1; })()`)); i++) await sleep(100);
const offered = await evaluate(`(${U}.thought?.bubbles ?? []).filter(b => b.list[0].strokeColor === 0x7dd3fc).length`);
check('a real big pause as phase offers at least one blue choice', offered >= 1, offered);
const version = await evaluate(`(${U}.menu?.list ?? []).find(o => o.type === 'Text' && o.text.startsWith('v') && o.text.includes(' · '))?.text ?? null`);
check('the think shows the version', !!version, version);
await shot('think-lean.png');
// Its one pick, and the fight back.
await sleep(500);
await evaluate(`${U}.focusables[0].press()`);
for (let i = 0; i < 40 && (await evaluate(`!!${G}.thinking`)); i++) await sleep(100);

// The shop shows it too, at the bottom edge, clear of the next-wave button on a phone-sized screen.
await evaluate(`(() => { const s = ${G}; ${U}.closeMenu?.(); s.frozen = false; s.openShop(); return true; })()`);
await sleep(600);
const shop = await evaluate(`(() => { const u = ${U}; const list = u.menu?.list ?? []; const v = list.find(o => o.type === 'Text' && o.text.startsWith('v') && o.text.includes(' · '));
  const next = list.find(o => o.type === 'Text' && o.text === 'next wave'); const bg = next && list.filter(o => o.type === 'Rectangle' && Math.abs(o.y - next.y) < 2 && Math.abs(o.x - next.x) < 2)[0];
  if (!v) return { version: null }; const vb = v.getBounds(), nb = bg ? bg.getBounds() : null;
  return { version: v.text, clear: !nb || !Phaser.Geom.Intersects.RectangleToRectangle(vb, nb), vBottom: Math.round(vb.bottom), h: Math.round(u.h) }; })()`);
check('the shop shows the version too', !!shop.version, shop);
check('clear of the next-wave button, and on screen', shop.clear && shop.vBottom <= shop.h, shop);
await shot('shop-version.png');
t.done();
