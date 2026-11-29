// No build orb (Max, 2026-11-29: "get rid of the NEXT button with the orange orb"). The pause menu has no
// orb and no "next" caption, on the live game or on /next/, even with labels on.
import { open } from './cdp.mjs';
const t = await open({ out: process.argv[2], port: 9347, url: 'http://127.0.0.1:5173/?fullres', dsf: 2 });
const { evaluate, shot, check, sleep, G, U, menuTexts } = t;
await evaluate(`import('/src/storage.ts').then(m => { m.setLabels(true); return true; })`);
const look = () => evaluate(`(() => { const u = ${U}; return { orbs: u.menu.list.filter(o => o.texture?.key === 'orb').length, texture: u.textures.exists('orb') }; })()`);
for (const [where, path] of [['live', '/?fullres'], ['/next/', '/next/?fullres']]) {
  await evaluate(`history.replaceState(null, '', '${path}')`);
  await evaluate(`${G}.pauseGame()`); await sleep(600);
  const o = await look();
  const texts = await menuTexts();
  check(`${where}: no orb in the pause menu`, o.orbs === 0 && !o.texture, o);
  check(`${where}: no "next" caption, labels on`, !texts.includes('next'), texts);
  await shot(`orb-${where === 'live' ? 'live' : 'next'}.png`);
  await evaluate(`${G}.resumeGame()`); await sleep(400);
}
await evaluate(`import('/src/storage.ts').then(m => { m.setLabels(false); return true; })`).catch(() => {});
t.done();
