// The big pause's choices on phone-sized screens, with the three wordiest: each choice's words stay inside its
// bubble, and the one in focus shows its explanation under them, inside the cloud.
import { open } from './cdp.mjs';
const t = await open({ out: process.argv[2], port: 9358, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390, dsf: 2, mobile: true, touch: true });
const { send, evaluate, shot, check, sleep, G, U } = t;
await evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); s.spawnTimer = 1e9; return true; })()`); await sleep(400);
const think = () => evaluate(`import('/src/upgrades.ts').then(m => { const u = ${U}, s = ${G}; const cards = [...m.UPGRADES].sort((a, b) => (b.desc + b.tip).length - (a.desc + a.tip).length).slice(0, 3);
  s.frozen = true; s.physics.pause(); u.showThink({ trait: null, line: 'now what', picks: 1, roll: () => cards, core: () => ({ x: 0.5, y: 0.79, r: 0.04 }), pick: () => {}, done: () => {} });
  return cards.map(c => c.name); })`);
// How far any word's box reaches past its bubble's edge (each line box less 3 px top and bottom, the font's own padding above and below the letters); and, each choice in focus, its explanation and the room left under it in the cloud's body.
const fit = () => evaluate(`(() => { const u = ${U}, t = u.thought, bump = Phaser.Math.Clamp(u.h * 0.035, 9, 20);
  const words = t.bubbles.map(b => { const c = b.list[0].getBounds(), r = c.width / 2;
    return Math.round(Math.max(...b.list.filter(o => o.type === 'Text').map(x => { const q = x.getBounds(), i = 3; return Math.max(...[[q.left, q.top + i], [q.right, q.top + i], [q.left, q.bottom - i], [q.right, q.bottom - i]].map(([x, y]) => Math.hypot(x - c.centerX, y - c.centerY))) - r; }))); });
  const tips = t.choices.map((c, i) => { u.focus(i); const q = t.tip.getBounds(); return { shown: t.tip.text === c.tip.toLowerCase(), room: Math.round(t.at.y - bump - q.bottom) }; });
  u.focus(0); return { words, tips }; })()`);

for (const [w, h] of [[844, 390], [667, 375]]) {
  if (w !== 844) await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
  await sleep(600);
  const names = await think();
  await sleep(600);
  const f = await fit();
  check(`${w}x${h}: each choice's words stay inside its bubble`, f.words.every((over) => over <= 2), { names, words: f.words });
  check(`${w}x${h}: each one in focus shows its explanation under them, inside the cloud`, f.tips.every((x) => x.shown && x.room >= 2), f.tips);
  await shot(`think-wordy-${w}.png`);
  await evaluate(`${U}.closeMenu()`);
}
t.done();
