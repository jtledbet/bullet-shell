// The big pause (Max, 2026-11-26: "Yeah, I want to go ahead with that"). Levels bank while you fight, with no
// card and no freeze, a pip each by the experience strip. At 3 banked, or 25 s after the first, once no power,
// bullet time or pause is on, the core booms: every enemy not charmed is pushed away and stunned (no damage),
// every enemy shot is gone, in the class's own way and colour, inside the flash limits. The world slows to 1/20,
// dimmed lightly, the camera puts the core low, and a thought bubble rises from its head: the class's line and
// three choices as bubbles in their trees' colours, one pick per banked level. Phone: nothing lit at first, a tap
// lights a choice (filled, bigger, the rest fade) and shows its words, a tap on the lit one takes it. Desktop:
// hover or the keys light one and show its words, a click or Enter takes. Then the world
// comes back up to speed and the stunned stay so 1.5 s more.
import { open } from './cdp.mjs';

const t = await open({ out: process.argv[2], port: 9397, url: 'http://127.0.0.1:5173/?fullres', width: 844, height: 390, mobile: true, touch: true });
const { send, evaluate, sleep, check, shot, press, click, mouse, tap, G, U, uiPoint } = t;

// The dim behind each class's bubble.
const DIM = { hard: 0x0f141c, calm: 0x06142a, rage: 0x1c0610 };
const COLOURS = await evaluate(`import('/src/traits.ts').then(m => m.TRAIT_COLOURS)`);
// The lines each class may think, from the game's own list.
const LINES = await evaluate(`import('/src/thinklines.ts').then(m => ({ hard: m.thinkLines('hard'), calm: m.thinkLines('calm'), rage: m.thinkLines('rage') }))`);
const CARD_PLAIN = 0x5eead4;

const waitFor = async (expr, ms = 3000) => {
  for (let i = 0; i < ms / 50; i++) {
    if (await evaluate(expr)) return true;
    await sleep(50);
  }
  return false;
};
const think = () => evaluate(`(() => { const s = ${G}, u = ${U}, th = s.thinking, t = u.thought;
  return { thinking: !!th, trait: th?.trait ?? null, open: !!th?.open, speed: th ? +th.speed.toFixed(3) : 1, ts: s.time.timeScale, tws: s.tweens.timeScale, phys: s.physics.world.isPaused,
    banked: s.pendingLevels, level: s.level, hudBanked: s.hudState().banked, menu: !!u.menu, frozen: s.frozen, thought: !!t, done: t?.done ?? 0, picks: t?.spec.picks ?? 0, stack: t?.stack ?? null, line: t?.line?.text ?? null,
    focused: u.focused, tip: t?.tip?.text ?? null, choices: t?.choices.map(c => ({ name: c.name, tip: c.tip.toLowerCase(), trait: c.trait ?? null })) ?? [] }; })()`);
// The HUD's pips for banked levels: its circles of radius 3 on the line y = 13.
const pips = () => evaluate(`(() => { const b = ${U}.hud.commandBuffer; let n = 0; for (let i = 0; i + 3 < b.length; i++) if (b[i] === 0 && b[i + 2] === 13 && b[i + 3] === 3) n++; return n; })()`);
// A choice's middle, on screen.
const bubbleAt = (i) => uiPoint(`(() => { const b = ${U}.thought.bubbles[${i}].list[0].getBounds(); return { x: b.centerX, y: b.centerY }; })()`);
// Open, and the bubble done rising (so it's where it'll stay, and taps are armed).
const risen = () => waitFor(`(() => { const t = ${U}.thought; return !!t?.cloud && t.cloud.scale === 1 && t.cloud.alpha === 1 && ${U}.time.now - ${U}.menuOpenedAt > 450; })()`);
const ended = () => waitFor(`!${G}.thinking`, 4000);

// Enemies and enemy shots put where the checks want them, held still until a boom moves them.
await evaluate(`import('/src/display.ts').then(m => { const s = ${G};
  window.__put = (dx, dy) => { const before = new Set(s.enemies.getChildren().filter(o => o.active)); s.spawnEnemy();
    const e = s.enemies.getChildren().find(o => o.active && !before.has(o)); e.setPosition(s.player.x + dx, s.player.y + dy); e.body.reset(e.x, e.y); e.setData('hp', 1e6); __hold(e); return e; };
  window.__hold = (e) => { e.body.setVelocity(0, 0); e.setData('knock', 1e9); };
  window.__shoot = (dx, dy) => { const b = s.enemyBullets.get(); b.enableBody(true, s.player.x + dx, s.player.y + dy, true, true); b.setScale(1 / m.TEX_SCALE).setCircle(5 * m.TEX_SCALE, 3 * m.TEX_SCALE, 3 * m.TEX_SCALE).setDepth(5); b.body.setVelocity(0, 0); b.setData('life', 1e9); return b; };
  window.__clear = () => { s.enemies.getChildren().forEach(e => e.disableBody(true, true)); s.enemyBullets.getChildren().forEach(b => b.disableBody(true, true)); };
  window.__class = (trait) => { s.traits = { hard: 0, calm: 0, rage: 0, [trait]: 9 }; s.lastTrait = trait; };
  // Each frame: the biggest glow at the core and any camera flash during a think, and how things stood the frame each think began.
  window.__rec = { glow: 0, glowAlpha: 0, flash: false, starts: [], was: false };
  s.events.on('postupdate', () => { const r = __rec;
    for (const o of s.children.list) if (o.type === 'Image' && o.texture?.key === 'flare' && o.depth === 6) { r.glow = Math.max(r.glow, o.displayWidth / 2); r.glowAlpha = Math.max(r.glowAlpha, o.alpha); }
    if (s.thinking && s.cameras.main.flashEffect.isRunning) r.flash = true;
    if (s.thinking && !r.was) { const shots = s.enemyBullets.getChildren().filter(b => b.active);
      r.starts.push({ phase: s.phaseLeft, bullet: s.bulletLeft, brace: s.braceLeft, frozen: s.frozen, banked: s.pendingLevels, sinceBank: s.elapsed - s.bankedAt, ghost: s.ghostBeat,
        ring: s.boomRing && { trait: s.boomRing.trait, colour: s.boomRing.colour }, ripple: s.grid.rings.at(-1)?.kind ?? null, shake: s.cameras.main.shakeEffect.isRunning,
        shots: shots.length, shotsFull: shots.filter(b => b.alpha === 1).length }); }
    r.was = !!s.thinking; });
  return true; })`);

// Orientation: levels can't bank into a think there.
await evaluate(`(() => { ${G}.pendingLevels = 3; return true; })()`);
await sleep(700);
check('no big pause during orientation', !(await think()).thinking);

// A brace core in the run: nothing arriving, no auto-fire, can't die.
await evaluate(`(() => { const s = ${G}; s.pendingLevels = 0; __class('hard'); s.endTutorial('absorbed'); __class('hard');
  s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.rescued = true; s.stats.maxHp = s.hp = 1e9; __clear(); return true; })()`);
await sleep(1200);

// ---- Banking: a level gained is banked, with no card and no freeze. ----
const lv0 = (await think()).level;
await evaluate(`(() => { const s = ${G}; s.gainXp(s.xpToNext()); return true; })()`);
await sleep(300);
const b1 = await think();
check('a level gained is banked: no card, no freeze, no think yet', b1.level === lv0 + 1 && b1.banked === 1 && !b1.menu && !b1.thinking && b1.ts === 1 && !b1.phys, b1);
check('the heads-up shows a pip for it', b1.hudBanked === 1 && (await pips()) === 1, { pips: await pips() });
await sleep(1500);
check('one banked: still no think a moment later', !(await think()).thinking);
await evaluate(`(() => { const s = ${G}; s.gainXp(s.xpToNext()); return true; })()`);
await sleep(600);
const b2 = await think();
check('two banked, two pips, still fighting', b2.banked === 2 && !b2.thinking && (await pips()) === 2, { ...b2, pips: await pips() });

// ---- 25 s after the first banked level, the think comes even with fewer than 3. ----
await evaluate(`(() => { const s = ${G}; s.bankedAt = s.elapsed - 24; return true; })()`);
await sleep(500);
check('not before 25 s', !(await think()).thinking);

// The boom's set-up: one enemy close by and charmed, three others about, two enemy shots.
const before = await evaluate(`(() => { const s = ${G}; window.__a = __put(120, 0); s.loseEnemies(); __hold(__a);
  window.__others = [__put(0, 150), __put(-300, 80), __put(260, -240)]; __shoot(-200, -60); __shoot(180, 120);
  window.__hp = s.hp; s.bankedAt = s.elapsed - 25.2;
  return { charmed: !!__a.getData('charmed'), others: __others.map(e => ({ d: Math.hypot(e.x - s.player.x, e.y - s.player.y), a: Math.atan2(e.y - s.player.y, e.x - s.player.x), hp: e.getData('hp'), charmed: !!e.getData('charmed') })) }; })()`);
check('set-up: one charmed close by, three others not', before.charmed && before.others.every((o) => !o.charmed), before);
check('25 s after the first banked level, the think begins with 2 banked', await waitFor(`!!${G}.thinking`, 1500), await think());
const st1 = await evaluate(`__rec.starts.at(-1)`);
check('it began with 2 banked, 25 s on', st1?.banked === 2 && st1.sinceBank >= 25, st1);
check("brace's boom clears every enemy shot at once", st1?.shots === 0, st1);
check("brace's ring is brace's colour, with its own wave through the grid", st1?.ring?.trait === 'hard' && st1.ring.colour === COLOURS.hard && st1.ripple === 'thinkHard', st1);
check('the pause menu and the power do nothing during a think', await evaluate(`(() => { const s = ${G}; s.pauseGame(); s.useAbility(); return !s.frozen && !s.paused && s.braceLeft <= 0; })()`));

check('the bubble rises', await risen(), await think());
const o1 = await think();
const near = (a, b) => Math.abs(a - b) < 1e-6;
check('the world runs at 1/20 while the core thinks, physics held', near(o1.speed, 0.05) && near(o1.ts, 0.05) && near(o1.tws, 0.05) && o1.phys, o1);
check("the line is one of brace's", LINES.hard.includes(o1.line), o1.line);
check('two banked: two picks', o1.picks === 2 && o1.done === 0 && o1.choices.length === 3, o1);
check('one cloud behind it: one more pick to come', o1.stack === 1, o1);
const pushed = await evaluate(`(() => { const s = ${G}; return { a: { charmed: !!__a.getData('charmed'), stun: __a.getData('stun') || 0 }, hp: s.hp === __hp,
  others: __others.map(e => ({ d: Math.hypot(e.x - s.player.x, e.y - s.player.y), a: Math.atan2(e.y - s.player.y, e.x - s.player.x), hp: e.getData('hp'), stunned: e.getData('stun') > 0, alpha: e.alpha })) }; })()`);
const outward = pushed.others.every((o, i) => o.d > before.others[i].d + 100 && Math.abs(Phaser_wrap(o.a - before.others[i].a)) < 0.25);
function Phaser_wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
check('every enemy not charmed is thrown straight out, at least 100 px', outward, { before: before.others, after: pushed.others });
check("brace's wall: none left inside its ring (230)", pushed.others.every((o) => o.d > 230), pushed.others.map((o) => Math.round(o.d)));
check('and stunned, dimmed', pushed.others.every((o) => o.stunned && Math.abs(o.alpha - 0.55) < 0.01), pushed.others);
check('the boom does no damage', pushed.others.every((o, i) => o.hp === before.others[i].hp) && pushed.hp);
check('the charmed one is left alone: still charmed, not stunned', pushed.a.charmed && pushed.a.stun === 0, pushed.a);
const dim = await evaluate(`(() => { const r = ${U}.menu.list.find(o => o.type === 'Rectangle'); return { colour: r.fillColor, alpha: r.fillAlpha }; })()`);
check("the fight shows through, lightly dimmed in brace's shade", dim.colour === DIM.hard && Math.abs(dim.alpha - 0.42) < 0.001, dim);
const bubbles = await evaluate(`${U}.thought.bubbles.map(b => b.list[0].strokeColor)`);
check("each choice is a bubble in its tree's colour", bubbles.length === 3 && bubbles.every((c, i) => c === (o1.choices[i].trait ? COLOURS[o1.choices[i].trait] : CARD_PLAIN)), { bubbles, choices: o1.choices });

// Phone-size layout: on screen, the core low, the bubble above its head, the choices apart and big enough.
const layout = async () => evaluate(`(() => { const u = ${U}, t = u.thought, at = t.at, core = t.spec.core(), head = (core.y - core.r) * u.h;
  const bs = t.bubbles.map(b => b.getBounds()), arcs = t.bubbles.map(b => b.list[0].getBounds()), line = t.line.getBounds(), tip = t.tip.getBounds();
  const texts = [t.line, t.tip, ...t.bubbles.flatMap(b => b.list.filter(o => o.type === 'Text'))];
  return { w: u.w, h: u.h, coreY: +core.y.toFixed(3), head: Math.round(head), bottom: Math.round(at.y), lineTop: Math.round(line.top), tipBottom: Math.round(tip.bottom),
    boxes: bs.map(b => ({ l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) })),
    arcs: arcs.map(b => ({ x: b.centerX, y: b.centerY, d: b.width })), minFont: Math.min(...texts.map(o => parseFloat(o.style.fontSize))) }; })()`);
const fits = (l) => {
  const on = l.boxes.every((b) => b.l >= 0 && b.r <= l.w && b.t >= 0 && b.b <= l.h) && l.lineTop >= 8 && l.tipBottom <= l.bottom;
  const apart = l.arcs.every((a, i) => l.arcs.every((b, j) => i >= j || Math.hypot(a.x - b.x, a.y - b.y) >= (a.d + b.d) / 2));
  return on && apart && l.bottom < l.head && l.arcs.every((a) => a.d >= 95) && l.minFont >= 12 && Math.abs(l.coreY - 0.79) < 0.05;
};
const l1 = await layout();
check('844x390: the bubble fits on screen above the core (low on screen), choices apart and readable', fits(l1), l1);
await shot('think-hard-844.png');

// Phone: nothing lit at first. A tap on a choice lights it and shows its words; a tap on the lit one takes it.
// Each choice's look: its bubble's fill and edge, and its group's size and fade.
const looks = () => evaluate(`${U}.thought.bubbles.map(b => ({ fill: b.list[0].fillColor, edge: b.list[0].lineWidth, scale: +b.scale.toFixed(2), alpha: +b.alpha.toFixed(2) }))`);
const p1 = await bubbleAt(1);
const tap0 = await think();
const look0 = await looks();
check('phone: nothing lit at first, no words under the choices', tap0.focused === -1 && tap0.tip === '' && tap0.done === 0 && tap0.banked === 2 && look0.every((l) => l.edge === 2 && l.scale === 1 && l.alpha === 1), { tap0, look0 });
await tap(p1.x, p1.y);
await sleep(400);
const tap1 = await think();
const look1 = await looks();
check('the first tap on a choice lights it and shows its words, and takes nothing', tap1.focused === 1 && tap1.tip === tap0.choices[1].tip && tap1.done === 0 && tap1.banked === 2, tap1);
check('lit: filled with its colour, a thicker edge, bigger; the others fade', look1[1].fill !== look0[1].fill && look1[1].edge === 5 && look1[1].scale > 1.05 && look1[1].alpha === 1 && [0, 2].every((j) => look1[j].alpha < 0.6 && look1[j].scale === 1), look1);
await tap(p1.x, p1.y);
await sleep(300);
const tap2 = await think();
check('and a second tap on it takes it: one pick made, three new choices, none lit', tap2.done === 1 && tap2.banked === 1 && tap2.thinking && tap2.choices.length === 3 && tap2.focused === -1, tap2);
check('the last pick: no cloud behind', tap2.stack === 0, tap2);
await risen();
const p2 = await bubbleAt(2);
await tap(p2.x, p2.y);
await sleep(250);
await tap(p2.x, p2.y);
check('the last pick: the bubble sinks and the world comes back up to speed', await ended(), await think());
const e1 = await think();
check('back to the fight: full speed, physics on, nothing banked, no menu', e1.ts === 1 && e1.tws === 1 && !e1.phys && e1.banked === 0 && !e1.menu && !e1.thought && (await pips()) === 0, e1);
const g1 = await evaluate(`(() => { const s = ${G}; const grace = s.invuln, hp = s.hp; s.onPlayerHit(); return { grace: +grace.toFixed(2), hurt: s.hp !== hp }; })()`);
check("back from the think: a moment's grace, nothing hits", g1.grace > 0.8 && g1.grace <= 1.5 && !g1.hurt, g1);

// The stunned stay so 1.5 s more: they can't hurt you, then it wears off.
const after = await evaluate(`(() => { const s = ${G}; const c = __others[1]; s.stats.maxHp = s.hp = 100; s.invuln = 0;
  c.setPosition(s.player.x, s.player.y); c.body.reset(c.x, c.y);
  return __others.map(e => +(e.getData('stun')).toFixed(2)); })()`);
check('the stun runs on 1.5 s after the think', after.every((v) => v > 1.2 && v <= 1.5), after);
await sleep(500);
const still = await evaluate(`(() => { const s = ${G}; return { hp: s.hp, stunned: __others.every(e => e.getData('stun') > 0 && Math.abs(e.alpha - 0.55) < 0.01) }; })()`);
check('a stunned enemy on top of you does not hurt', still.hp === 100 && still.stunned, still);
// (Headless frames are slow, so wait for the stun's own clock rather than the wall's.)
await waitFor(`__others.every(e => e.getData('stun') <= 0)`, 5000);
await sleep(300);
// (Out of the stun its angle is its own again: an aggro one trembles.)
const woke = await evaluate(`(() => { const s = ${G}; const r = { hp: s.hp, woke: __others.every(e => e.getData('stun') <= 0 && e.alpha === 1),
  them: __others.map(e => ({ stun: +(+e.getData('stun')).toFixed(2), alpha: e.alpha, angle: Math.round(e.angle), mood: e.getData('mood'), d: Math.round(Math.hypot(e.x - s.player.x, e.y - s.player.y)) })), invuln: s.invuln }; s.stats.maxHp = s.hp = 1e9; return r; })()`);
check('then it wears off: back to full colour, and touching one hurts again', woke.woke && woke.hp < 100, woke);

// ---- Desktop, phase: 3 banked brings it at once, but not during a pause, phase or bullet time. ----
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await sleep(800);
await evaluate(`(() => { const s = ${G}; __clear(); __class('calm'); s.pauseGame(); s.pendingLevels = 3; return true; })()`);
await sleep(700);
check('three banked during the pause menu: no think', await evaluate(`(() => { const s = ${G}; return s.frozen && !s.thinking; })()`));
// The pause closed, and straight away phase.
await evaluate(`(() => { const s = ${G}; s.resumeGame(); s.useAbility(); __put(-150, 40); __put(200, 160); __shoot(0, -220); __shoot(-240, 0); return true; })()`);
await sleep(300);
check('nor while phase is on', await evaluate(`(() => { const s = ${G}; return s.phaseLeft > 0 && !s.thinking; })()`));
check('then it comes, with 3 banked, once phase is over', await waitFor(`!!${G}.thinking`, 6000), await think());
const st2 = await evaluate(`__rec.starts.at(-1)`);
check('it began after phase, not paused', st2?.phase <= 0 && !st2.frozen && st2.banked === 3, st2);
check("phase's boom: the core goes ghostly a beat, the shots fade out rather than pop", st2?.ghost > 0.5 && st2.shots === 2, st2);
check("phase's ring and wave are phase's colour", st2?.ring?.trait === 'calm' && st2.ring.colour === COLOURS.calm && st2.ripple === 'thinkCalm', st2);
await risen();
const o2 = await think();
check('the shots have faded and gone', await evaluate(`${G}.enemyBullets.getChildren().every(b => !b.active)`));
check("the line is one of phase's", LINES.calm.includes(o2.line), o2.line);
check("phase's shade behind it", (await evaluate(`${U}.menu.list.find(o => o.type === 'Rectangle').fillColor`)) === DIM.calm);
check('three banked: three picks, two clouds behind', o2.picks === 3 && o2.banked === 3 && o2.stack === 2, o2);
await shot('think-calm-1280.png');

// Keys: D moves to the next choice and shows its words, Enter takes it.
const f0 = o2.focused;
await press('d', 'KeyD', 68);
await sleep(200);
const k1 = await think();
check('desktop: a key moves to the next choice and shows its words', k1.focused === f0 + 1 && k1.tip === o2.choices[f0 + 1].tip, k1);
const stats0 = await evaluate(`JSON.stringify(${G}.stats)`);
await press('Enter', 'Enter', 13);
await sleep(300);
const k2 = await think();
const took = o2.choices[f0 + 1].name;
check('and Enter takes it', k2.done === 1 && k2.banked === 2, k2);
check(`the pick (${took}) is applied`, took === 'Field Medic' || (await evaluate(`JSON.stringify(${G}.stats)`)) !== stats0);
// The mouse: hovering a choice shows its words, a click takes it.
await risen();
const m0 = await bubbleAt(0);
await mouse('mouseMoved', m0.x, m0.y, 'none');
await sleep(200);
const h0 = await think();
check('hovering a choice shows its words', h0.focused === 0 && h0.tip === h0.choices[0].tip, h0);
const m2 = await bubbleAt(2);
await click(m2.x, m2.y);
await sleep(300);
check('a click takes one', (await think()).done === 2);
await risen();
const m1 = await bubbleAt(1);
await click(m1.x, m1.y);
check('three picks in one think, then back to the fight', await ended(), await think());
check('all three spent', (await think()).banked === 0);

// ---- Rage, and bullet time holding it off. ----
await evaluate(`(() => { const s = ${G}; __clear(); __class('rage'); s.bulletKind = 'blast'; s.bulletLeft = 1; s.bulletAt = { x: s.player.x, y: s.player.y };
  s.pendingLevels = 1; s.bankedAt = s.elapsed - 30; __put(130, -60); __shoot(160, 160); return true; })()`);
await sleep(200);
check('not during bullet time', await evaluate(`(() => { const s = ${G}; return s.bulletLeft > 0 && !s.thinking; })()`));
check('then it comes once bullet time is over', await waitFor(`!!${G}.thinking`, 3000));
const st3 = await evaluate(`__rec.starts.at(-1)`);
check("rage's boom: it began after bullet time, shots gone at once, the camera shakes", st3?.bullet <= 0 && st3.shots === 0 && st3.shake, st3);
check("rage's ring and wave are rage's colour", st3?.ring?.trait === 'rage' && st3.ring.colour === COLOURS.rage && st3.ripple === 'thinkRage', st3);
await risen();
const o3 = await think();
check("the line is one of rage's", LINES.rage.includes(o3.line), o3.line);
check("rage's shade behind it; one pick", (await evaluate(`${U}.menu.list.find(o => o.type === 'Rectangle').fillColor`)) === DIM.rage && o3.picks === 1, o3);
await shot('think-rage-1280.png');
const r0 = await bubbleAt(0);
await click(r0.x, r0.y);
check('one pick and back to the fight', await ended(), await think());

// ---- The smallest phone: 667x375. ----
await send('Emulation.setDeviceMetricsOverride', { width: 667, height: 375, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
await sleep(800);
await evaluate(`(() => { const s = ${G}; __clear(); __class('hard'); s.pendingLevels = 3; return true; })()`);
check('667x375: it comes', await waitFor(`!!${G}.thinking`, 2000));
await risen();
const l2 = await layout();
check('667x375: the bubble fits on screen above the core, choices apart and readable', fits(l2), l2);
await shot('think-hard-667.png');
for (let k = 0; k < 3; k++) {
  await risen();
  const p = await bubbleAt(k % 3);
  await tap(p.x, p.y);
  await sleep(200);
  await tap(p.x, p.y);
  await sleep(200);
}
check('667x375: three picks by tapping, then back to the fight', await ended(), await think());

// The flash limits, over every boom above: no camera flash, one glow at most 150 px across its radius and half bright.
const rec = await evaluate(`({ glow: __rec.glow, alpha: __rec.glowAlpha, flash: __rec.flash, thinks: __rec.starts.length })`);
check('flash limits: no camera flash in any think; the glow stays within 150 px and half brightness', !rec.flash && rec.glow > 0 && rec.glow <= 150.5 && rec.alpha <= 0.501 && rec.thinks === 4, rec);
t.done();
