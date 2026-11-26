// Looks from Max (2026-11-25 and 26): gems spin as they land and wear the core's class colour, and the
// shop shows the same gem turning beside the purse; the pause menu's background option (the grid, or stars
// behind the run); and bullet time: every blast slows the world a little, the first one a device ever sees
// gets the full cut (the camera in close, leaning toward it), and a shotgun hit, the barest hitch.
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

// ---- The shop: beside the purse, the gem as it lies in the world, in its colour, turning (Max, 2026-11-26).
const worldTint = await evaluate(`${gem}.tintTopLeft`);
await evaluate(`(() => { ${G}.openShop(); return true; })()`);
await sleep(500);
const purseGem = () => evaluate(`(() => { const u = ${U}, s = ${G}, l = u.menu.list, g = l.find(o => o.type === 'Image' && o.texture.key === 'gem'); if (!g) return null; const t = l.find(o => o.type === 'Text' && o.text === s.purse + ' gems' && Math.abs(o.y - g.y) < 2); return { tint: g.tintTopLeft, turn: +(g.scaleX / g.scaleY).toFixed(2), right: !!t && g.x > t.x + t.width }; })()`);
const pg = [await purseGem()];
await sleep(350);
pg.push(await purseGem());
check('the shop: the gem beside the purse, in the gems\' colour, turning', !!pg[0] && pg[0].right && pg[0].tint === worldTint && pg[0].turn !== pg[1].turn, { pg, worldTint });
await shot('shop-gem.png');
await evaluate(`(() => { const u = ${U}, l = u.menu.list, t = l.find(o => o.type === 'Text' && o.text === 'next wave'), f = u.focusables.find(f => f.target.x === t.x && f.target.y === t.y); f.press(); return true; })()`);
await sleep(300);
check('and it goes with the shop', (await evaluate(`${U}.spinners.length`)) === 0 && !(await evaluate(`!!${U}.menu`)));

// ---- Bullet time (Max, 2026-11-26): "i want it to happen all the time, but the FIRST time it happens should
// pay special attention to it." A shotgun hit gets the barest hitch.
const bt = () => evaluate(`(() => { const s = ${G}, c = s.cameras.main; return { kind: s.bulletKind, left: +s.bulletLeft.toFixed(2), physics: +s.physics.world.timeScale.toFixed(2), timers: +s.time.timeScale.toFixed(2), zoomUp: +(c.zoom / (s.baseZoom * s.zoomFactor)).toFixed(2), lean: Math.round(Math.hypot(c.followOffset.x, c.followOffset.y)) }; })()`);
// Its first moment, read in the same breath as the blast: the headless frames are slow, and a shot's hitch is short.
const peak = (blast) => evaluate(`(() => { const s = ${G}, c = s.cameras.main; s.grid.clear(); ${blast}; s.hitStop = 0; s.physics.resume(); s.bulletTime(0); return { kind: s.bulletKind, left: +s.bulletLeft.toFixed(2), physics: +s.physics.world.timeScale.toFixed(2), timers: +s.time.timeScale.toFixed(2), zoom: +s.bulletZoom.toFixed(2), lean: Math.round(Math.hypot(c.followOffset.x, c.followOffset.y)), ring: s.grid.rings.length ? s.grid.rings[s.grid.rings.length - 1].strength : null }; })()`);
const seen = () => evaluate(`import('/src/storage.ts').then(m => m.bulletSeen())`);
// Its clock is real seconds, but this browser's frames are slow and Phaser caps each one's step: wait for it to end.
const settle = async () => { for (let i = 0; i < 80 && (await evaluate(`${G}.bulletLeft`)) > 0; i++) await sleep(250); await sleep(200); };
const shotHit = `s.impactBlast = -1; s.blastImpact(2, s.player.x + 90, s.player.y)`;
const flare = `s.burstFlare({ active: true, x: s.player.x + 150, y: s.player.y - 40, disableBody() {} })`;
await evaluate(`import('/src/storage.ts').then(m => { m.setBulletSeen(false); return true; })`);
let b = await peak(shotHit);
check('a shotgun hit: the barest hitch, no cut-in', b.kind === 'shot' && b.left > 0 && b.left <= 0.12 && b.physics > 1.2 && b.physics < 1.5 && b.zoom === 1 && b.lean === 0, b);
check('and it is not the first one', (await seen()) === false);
await settle();
b = await peak(flare);
check('the first blast this device sees: a fifth speed, the camera cuts in and leans toward it', b.kind === 'first' && b.left > 1.5 && b.physics >= 4.5 && b.timers <= 0.25 && b.zoom >= 1.45 && b.lean > 30, b);
check('its ring is as big as rage\'s burst, and the device remembers it', b.ring >= 10 && (await seen()) === true, b);
await sleep(150);
const close = await bt();
check('the camera is in close', close.zoomUp >= 1.4, close);
await shot('bullettime.png');
b = await peak(shotHit);
check('a shotgun hit during it does not cut it short', b.kind === 'first' && b.left > 0.5, b);
await settle();
b = await bt();
check('then it eases back: normal speed, normal framing', b.left === 0 && b.physics === 1 && b.timers === 1 && b.zoomUp === 1 && b.lean === 0, b);
b = await peak(flare);
check('every blast after: a lighter, shorter slow-down', b.kind === 'blast' && b.left > 0.3 && b.left <= 0.5 && b.physics > 1.5 && b.physics < 2 && b.zoom <= 1.1 && b.lean < 30, b);
await settle();

// Game over in the middle of one: everything back to normal at once.
const mid = await peak(flare);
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
const ringsWithStars = await evaluate(`(() => { const s = ${G}; s.burst(); return { rings: s.grid.rings.length, left: s.bulletLeft }; })()`);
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

// `?dev`: the device forgets the first one on each load, so it can be seen again.
await evaluate(`import('/src/storage.ts').then(m => { m.setBulletSeen(true); return true; })`);
await evaluate(`(location.href = '/?fullres&dev', true)`);
await sleep(1500);
for (let i = 0; i < 40 && !(await evaluate(`typeof game !== 'undefined' && !!game.scene.getScene('GameScene')?.player`).catch(() => false)); i++) await sleep(250);
await sleep(500);
check('with ?dev the first one shows again on each load', (await seen()) === false);
t.done();
