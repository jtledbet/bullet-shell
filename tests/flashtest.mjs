// A flare's flash stays easy on the eyes however strong the flare (Max, 2026-11-26, at level 24: "i'm also blind"):
// one at a time (at most one every 0.4 s), half bright at most, and no wider than 150 world px across the radius.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9388, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390 });
const { evaluate, sleep, check, shot, G } = t;
await evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.stats.maxHp = s.hp = 1e9; s.enemies.getChildren().forEach(e => e.disableBody(true, true)); return true; })()`);
await sleep(1200);

const flashes = `${G}.children.list.filter(o => o.type === 'Image' && o.texture && o.texture.key === 'flare' && o.depth === 6 && o.active)`;
const burst = (dx) => `${G}.burstFlare({ active: true, x: ${G}.player.x + ${dx}, y: ${G}.player.y, disableBody() {} })`;
// Bursts flares at these offsets from the core and returns only the flashes they made, read before the game
// moves on: brightness, and the radius it swells to in world px (each starts at 0.35 of its widest).
const fire = (dxs, setup = '') => evaluate(`(() => { const s = ${G}; ${setup}; const before = new Set(${flashes});
  ${dxs.map(burst).join('; ')};
  return ${flashes}.filter(f => !before.has(f)).map(f => ({ alpha: +f.alpha.toFixed(2), widest: +((f.scaleX / 0.35) * f.width / 2).toFixed(1) })); })()`);

// Twelve Brighter Flares: about level 24 with flares taken early. Its blast reaches far past the screen's middle.
const reach = Math.round(80 * Math.sqrt(Math.pow(1.4, 12)));
let f = await fire([200, -200, 0], 's.stats.flarePower = Math.pow(1.4, 12); s.flashAt = -1e9');
await shot('strong-flares.png');
check(`three strong flares at once (reach ${reach} px): one flash`, f.length === 1, f);
check('half bright at most', f.length === 1 && f[0].alpha <= 0.5, f);
check('no wider than 150 px across the radius, however far the blast reaches', f.length === 1 && f[0].widest <= 150.5, { f, reach });

// A weak flare's glow still swells a little past its 80 px reach, as before (1.4 times it).
f = await fire([150], 's.stats.flarePower = 1; s.flashAt = -1e9');
check('a first flare\'s glow: a little past its 80 px reach', f.length === 1 && f[0].widest > 80 && f[0].widest <= 112.5, f);

// Spaced: another flash only once 0.4 s have passed (real time, so bullet time doesn't stretch it).
const soon = (await fire([-150])).length;
await sleep(500);
const later = (await fire([-150])).length;
check('another flare 0 s later: no new flash; 0.5 s later: a new one', soon === 0 && later === 1, { soon, later });
t.done();
