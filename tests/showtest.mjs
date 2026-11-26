// Three looks from Max (2026-11-25): gems spin as they land and wear the core's class colour; the pause
// menu's background option (the grid, or stars behind the run); and bullet time, once a run, on the first
// blast three minutes in: the world slows, the camera cuts in, then it all eases back.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9385, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390, dsf: 2 });
const { evaluate, shot, check, sleep, click, G, U } = t;
await evaluate(`import('/src/storage.ts').then(m => { m.setStars(false); return true; })`);
const calm = `s.waves = () => {}; s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.shotgunCooldown = 1e9; s.flareCooldown = 1e9; s.stats.maxHp = s.hp = 1e9; s.xpToNext = () => 1e9; s.stats.magnet = 0; s.enemies.getChildren().forEach(e => e.disableBody(true, true))`;
await evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); ${calm}; return true; })()`);
await sleep(800);

// ---- Gems: green with no class, a quick spin as they land, then the class colour once the core has one.
const gem = `${G}.gems.getChildren().filter(g => g.active).pop()`;
await evaluate(`(() => { const s = ${G}; s.gems.getChildren().forEach(g => g.disableBody(true, true)); s.dropGem(s.player.x + 200, s.player.y); return true; })()`);
// The headless clock runs slow, so set the gem's age: a quarter of the way through its spin it is edge-on.
const spin = [await evaluate(`(() => { const s = ${G}, g = ${gem}; g.setData('born', s.elapsed - 0.1125); s.spinGems(); return +(g.scaleX / g.scaleY).toFixed(2); })()`)];
await evaluate(`(() => { const g = ${gem}; g.setData('born', ${G}.elapsed - 5); return true; })()`);
const green = await evaluate(`({ colour: ${G}.gemColour, tint: ${gem}.tintTopLeft })`);
check('no class yet: gems are green', green.colour === 0x4ade80 && green.tint !== 0xffffff, green);
check('a new gem spins as it lands (edge-on a quarter of the way through)', spin[0] < 0.2, spin);
await sleep(300);
const settled = await evaluate(`(() => { const g = ${gem}; return { x: g.scaleX, y: g.scaleY }; })()`);
check('then it rests, square on', settled.x === settled.y, settled);
await evaluate(`(() => { const s = ${G}; s.traits.rage = 2; s.lastTrait = 'rage'; return true; })()`);
await sleep(300);
const red = await evaluate(`({ colour: ${G}.gemColour, tint: ${gem}.tintTopLeft })`);
check('rage: the gems on the ground turn its red', red.colour === 0xf43f5e && red.tint !== green.tint, red);
await evaluate(`(() => { const s = ${G}; s.traits = { hard: 0, calm: 3, rage: 2 }; s.lastTrait = 'calm'; s.dropGem(s.player.x + 240, s.player.y); return true; })()`);
await sleep(300);
const blue = await evaluate(`(() => { const s = ${G}; const g = s.gems.getChildren().filter(g => g.active); return { colour: s.gemColour, same: new Set(g.map(x => x.tintTopLeft)).size }; })()`);
check('calm leads: every gem, old and new, wears its blue', blue.colour === 0x7dd3fc && blue.same === 1, blue);
await shot('gems.png');

// ---- Bullet time: not before three minutes; then the first blast slows the world and the camera cuts in.
const bt = () => evaluate(`(() => { const s = ${G}, c = s.cameras.main; return { left: +s.bulletLeft.toFixed(2), at: s.bulletTimeAt, physics: +s.physics.world.timeScale.toFixed(2), timers: +s.time.timeScale.toFixed(2), zoomUp: +(c.zoom / (s.baseZoom * s.zoomFactor)).toFixed(2), lean: Math.round(Math.hypot(c.followOffset.x, c.followOffset.y)), ring: s.grid.rings.length ? s.grid.rings[s.grid.rings.length - 1].strength : null }; })()`);
await evaluate(`(() => { const s = ${G}; s.grid.clear(); s.elapsed = 170; s.blastImpact(1, s.player.x + 90, s.player.y); s.hitStop = 0; s.physics.resume(); return true; })()`);
await sleep(100);
let b = await bt();
check('a blast before three minutes: no bullet time', b.left === 0 && b.at === 180 && b.physics === 1, b);
await sleep(1500);
await evaluate(`(() => { const s = ${G}; s.grid.clear(); s.elapsed = 181; s.impactBlast = -1; s.blastImpact(2, s.player.x + 120, s.player.y - 40); s.hitStop = 0; s.physics.resume(); return true; })()`);
await sleep(150);
b = await bt();
check('the first blast after three minutes (a shotgun hit here): the world slows to a fifth, the camera cuts in and leans toward it', b.left > 0.5 && b.at === null && b.physics >= 4.5 && b.timers <= 0.25 && b.zoomUp >= 1.4 && b.lean > 30, b);
check('its ring is as big as rage\'s burst, so it shows', b.ring >= 10, b);
await shot('bullettime.png');
// Its clock is real seconds, but this browser's frames are slow and Phaser caps each one's step: wait for it to end.
for (let i = 0; i < 80 && (await evaluate(`${G}.bulletLeft`)) > 0; i++) await sleep(250);
await sleep(200);
b = await bt();
check('then it eases back: normal speed, normal framing', b.left === 0 && b.physics === 1 && b.timers === 1 && b.zoomUp === 1 && b.lean === 0, b);
await evaluate(`(() => { const s = ${G}; s.elapsed = 300; s.burst(); return true; })()`);
await sleep(150);
b = await bt();
check('once a run: the next blast is just a blast', b.left === 0 && b.physics === 1, b);

// Game over in the middle of it: everything back to normal speed.
await evaluate(`(() => { const s = ${G}; s.bulletTimeAt = 0; s.burst(); return true; })()`);
await sleep(100);
const mid = await bt();
await evaluate(`${G}.gameOver()`);
await sleep(300);
b = await bt();
check('game over mid-way: back to normal at once', mid.left > 0 && b.left === 0 && b.physics === 1 && b.timers === 1 && b.lean === 0, { mid, b });

// ---- The background option: pause menu, top left. Stars: no grid, black space, stars; no waves, no bullet time.
await evaluate(`(() => { const u = ${U}; u.introduced.add('rage'); u.introduced.add('calm'); ${G}.scene.restart({ resume: { mode: 'heaven', traits: { hard: 0, calm: 0, rage: 2 }, lastTrait: 'rage' } }); return true; })()`);
await sleep(1200);
await evaluate(`(() => { const s = ${G}; ${calm}; return true; })()`);
const look = () => evaluate(`(() => { const s = ${G}; return { space: s.space, lines: s.grid.lines.visible, stars: s.stars.commandBuffer.length > 0, black: game.config.backgroundColor.color === 0 }; })()`);
let l = await look();
check('by default: the grid, no stars', !l.space && l.lines && !l.stars && !l.black, l);
await evaluate(`${G}.pauseGame()`);
await sleep(500);
const texts = () => evaluate(`${U}.menu.list.filter(o => o.type === 'Text').map(o => o.text)`);
check('the pause menu offers "background: grid"', (await texts()).includes('background: grid'), await texts());
const spot = await evaluate(`(() => { const u = ${U}, o = u.menu.list.find(o => o.type === 'Text' && o.text === 'background: grid'), r = game.canvas.getBoundingClientRect(), k = u.cameras.main.zoom * r.width / game.canvas.width; return { x: r.left + o.x * k, y: r.top + o.y * k }; })()`);
await click(spot.x, spot.y);
await sleep(400);
const saved = await evaluate(`import('/src/storage.ts').then(m => m.starsOn())`);
check('tap it: "background: stars", saved', (await texts()).includes('background: stars') && saved === true, { texts: await texts(), saved });
await evaluate(`${G}.resumeGame()`);
await sleep(400);
l = await look();
check('the run: black space and stars, no grid', l.space && !l.lines && l.stars && l.black, l);
await shot('stars.png');
const ringsWithStars = await evaluate(`(() => { const s = ${G}; s.elapsed = 400; s.bulletTimeAt = 0; s.burst(); return { rings: s.grid.rings.length, left: s.bulletLeft }; })()`);
check('with stars: no waves and no bullet time', ringsWithStars.rings === 0 && ringsWithStars.left === 0, ringsWithStars);
await evaluate(`${G}.scene.restart({})`);
await sleep(1000);
l = await look();
check('orientation keeps the grid, stars or not', !l.space && l.lines && !l.black, l);
await evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); return true; })()`);
await sleep(300);
l = await look();
check('and once it ends, the stars come in', l.space && !l.lines && l.stars, l);
await evaluate(`(() => { ${G}.setSpace(false); return import('/src/storage.ts').then(m => { m.setStars(false); return true; }); })()`);
await sleep(200);
l = await look();
check('back to the grid: lines and navy again', !l.space && l.lines && !l.stars && !l.black, l);
t.done();
