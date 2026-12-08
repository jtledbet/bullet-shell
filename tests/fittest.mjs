// The canvas fills its box whatever the pixel ratio does (Max, DuckDuckGo on Windows, 2026-12-08: the
// game "cut into the top left quadrant", enlarged and blurry; then, going fullscreen, the whole game stayed
// in a box in the top-left corner). Phaser leaves the canvas's CSS size alone when its zoom is 1, so a
// canvas resized at a ratio of exactly 1 kept its old CSS size: bigger than its box, it showed only its
// top-left part; smaller, the whole game sat squeezed in a corner. That ratio comes up when the screen's
// ratio drops to 1 (a move to a 100% screen,
// browser zoom, a browser reporting another ratio for a moment), when the speed watch lowers a 125%
// screen one step (1.25 x 0.8), or when it raises a 100% screen back to full.
import { open } from './cdp.mjs';

const W = 1000, H = 600;
const t = await open({ out: process.argv[2], port: 9434, url: 'http://127.0.0.1:5173/?fullres', width: W, height: H, dsf: 2 });
const { evaluate, send, sleep, check, shot, G, U } = t;

await evaluate(`(() => { const s = ${G}; s.endTutorial('absorbed'); s.spawnTimer = 1e9; s.fireCooldown = 1e9; s.stats.maxHp = s.hp = 1e9; return true; })()`);
await sleep(600);

const screen = (width, height, dsf) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dsf, mobile: false });
const quality = (step) => evaluate(`import('/src/display.ts').then(m => m.${step}Quality())`);
const full = () => evaluate(`import('/src/display.ts').then(m => { while (m.raiseQuality()); return true; })`);
// The canvas's box on the page against its container's, its pixels against the ratio it should draw at,
// the UI camera's zoom and Phaser's pointer scale.
const fits = async (name) => {
  await sleep(500);
  const s = await evaluate(`import('/src/display.ts').then(m => { const c = game.canvas, r = c.getBoundingClientRect(), p = document.getElementById('game'), ratio = m.pixelRatio();
    return { ratio: +ratio.toFixed(3), box: [p.clientWidth, p.clientHeight], css: [+r.width.toFixed(1), +r.height.toFixed(1)], pixels: [c.width, c.height],
      ui: +${U}.cameras.main.zoom.toFixed(3), pointer: +game.scale.displayScale.x.toFixed(3) }; })`);
  const near = (a, b, d) => Math.abs(a - b) <= d;
  const ok = near(s.css[0], s.box[0], 1) && near(s.css[1], s.box[1], 1)
    && near(s.pixels[0], s.box[0] * s.ratio, 1) && near(s.pixels[1], s.box[1] * s.ratio, 1)
    && near(s.ui, s.ratio, 0.001) && near(s.pointer, s.ratio, 0.01);
  check(name, ok, s);
  return ok;
};

await fits('at 200%: the canvas fills its box, drawn at 2');
await screen(W, H, 1);
if (!(await fits('the screen drops from 200% to 100% mid-run: the canvas fills its box, drawn at 1'))) await shot('dropped.png');
await screen(760, 480, 1);
await fits('then the box shrinks at 100% (as leaving fullscreen): the canvas follows it');
await screen(760, 480, 1.25);
await fits('at 125%: drawn at 1.25');
await quality('lower');
if (!(await fits('at 125%, the speed watch lowers it a step (to exactly 1): the canvas fills its box'))) await shot('lowered.png');
await full();
await screen(W, H, 1);
await quality('lower');
await fits('at 100%, lowered a step (0.8): the canvas fills its box');
await quality('raise');
await fits('at 100%, raised back to full (1): the canvas fills its box');
await screen(1600, 900, 1);
if (!(await fits('then the box grows at 100% (as entering fullscreen): the canvas fills it, not left in its old corner'))) await shot('fullscreen.png');
await screen(W, H, 1);
await fits('and shrinks again (as leaving it): the canvas follows');
await screen(W, H, 2);
await fits('back at 200%: the canvas fills its box, drawn at 2');
// The size is read every frame, not from resize events: a box that changes with none (a browser that sends
// it late, or not at all) is still followed.
await evaluate(`(() => { let n = 0; window.addEventListener('resize', () => n++); window.__resizes = () => n; Object.assign(document.getElementById('game').style, { right: 'auto', bottom: 'auto', width: '700px', height: '450px' }); return true; })()`);
const quiet = await evaluate(`window.__resizes()`);
await fits(`the box changes with no resize event (${quiet} sent): the canvas follows it`);
await shot('end.png');
t.done();
