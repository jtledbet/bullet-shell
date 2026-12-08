import Phaser from 'phaser';
import { TRAIT_COLOURS } from './traits';

/**
 * The ruled background, and the waves that run through it (Max, 2026-11-25: the double-slit idea,
 * step 2, "at least bend"). Explosives send a ring out from where they go off; the lines it crosses
 * bend and settle, and where two rings cross they add up and cancel. Visual only.
 *
 * The class powers make rings too, lit in the power's own colour (Max, 2026-11-26: brace and phase
 * "definitely get one. it's now a key feature"). Each tree moves its own way: rage's burst goes out,
 * phase closes in on the core from the reach of its charm, brace holds still around the core while
 * it lasts. Only the powers light the lines ("sparingly").
 *
 * WebGL: while rings are out, one shader over the grid's square draws the ruling itself (one pass
 * over the screen however many rings there are); the rest of the time it's the plain lines. Canvas
 * (or `?plaingrid`, for tests): the plain lines only, no waves. See docs/wave-grid-2026-11-25.md.
 */

type Move = 'out' | 'in' | 'stand';
interface RippleSpec {
  /** How far the lines move at the ring's strongest (world px). */
  strength: number;
  /** Outward rings: how fast they fade (per second). */
  fade: number;
  /** Out from the centre (the explosives, rage), in toward it (phase), or held in place (brace). */
  move: Move;
  /** The power's colour, for rings that light the lines; none for the explosives. */
  light?: number;
}

/** Each kind of ring. */
export const RIPPLES = {
  flare: { strength: 8, fade: 1.1, move: 'out' },
  burst: { strength: 10, fade: 0.9, move: 'out', light: TRAIT_COLOURS.rage },
  clear: { strength: 13, fade: 0.7, move: 'out' },
  // Shotgun hits come several a second, so theirs are small and brief ("sparingly").
  shot: { strength: 3, fade: 2.8, move: 'out' },
  phase: { strength: 9, fade: 0, move: 'in', light: TRAIT_COLOURS.calm },
  brace: { strength: 6, fade: 0, move: 'stand', light: TRAIT_COLOURS.hard },
  // The big pause's boom out of the core, one per class, lit in its colour. Phase's is the gentlest and lingers.
  thinkHard: { strength: 9, fade: 0.8, move: 'out', light: TRAIT_COLOURS.hard },
  thinkCalm: { strength: 7, fade: 0.45, move: 'out', light: TRAIT_COLOURS.calm },
  thinkRage: { strength: 13, fade: 0.8, move: 'out', light: TRAIT_COLOURS.rage },
} as const satisfies Record<string, RippleSpec>;
export type RippleKind = keyof typeof RIPPLES;

/** Rings out at once; a new one replaces the oldest. */
export const MAX_RINGS = 8;
/** World px a second. */
const RING_SPEED = 320;
const RING_WAVELENGTH = 84;
const K = (2 * Math.PI) / RING_WAVELENGTH;
/** How wide the band of crests is (world px): a crest or two either side of the front. */
const RING_SPREAD = 45;
/** A ring is dropped once its lines move less than this (world px). */
const RING_GONE = 0.25;
/** Phase's ring: where it starts if the caller doesn't say (the charm's reach), and how it fades in and out. */
const IN_FROM = 280;
const IN_RISE = 0.12;
const IN_FADE_PX = 120;
const IN_PAST = 40;
/** Brace's ring: how far out it stands, how tight its band is, and how it eases in and out. */
const STAND_RADIUS = 70;
const STAND_SPREAD = RING_SPREAD * 0.6;
const STAND_RISE = 0.15;
const STAND_FALL = 0.35;
/** A standing ring sways at the rate a moving one would pass a point. */
const STAND_SWAY = K * RING_SPEED;

const VERT = `
precision highp float;
uniform mat4 uProjectionMatrix;
uniform mat4 uViewMatrix;
attribute vec2 inPosition;
varying vec2 vLocal;
void main () {
  gl_Position = uProjectionMatrix * uViewMatrix * vec4(inPosition, 1.0, 1.0);
  vLocal = inPosition;
}`;

/** Every ring's part in the shader, one line each. */
const RING_CALLS = Array.from({ length: MAX_RINGS }, (_, i) => `  ring(p, uRings[${i}], uShape[${i}], h, dh, lit);`).join('\n');

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vLocal;
// Each ring: centre x, y, the radius of its front, and how far it moves the lines (signed).
uniform vec4 uRings[${MAX_RINGS}];
// Each ring's shape, worked out once a frame: how strongly it lights the lines (0 for none),
// 1 / (2 spread^2), how far out it reaches (3 spreads), and 1 / spread^2.
uniform vec4 uShape[${MAX_RINGS}];
// The light's colour: the power's (one power runs at a time).
uniform vec3 uLightColour;
uniform float uPix;
uniform float uTile;
uniform vec3 uColour;
const float K = ${K.toFixed(6)};

// Box-filtered coverage of a line w wide by a pixel uPix wide, at distance d from the line's middle.
float cover (float d, float w) {
  float lo = max(d - 0.5 * uPix, -0.5 * w);
  float hi = min(d + 0.5 * uPix, 0.5 * w);
  return clamp((hi - lo) / uPix, 0.0, 1.0);
}

// One ring's part in how far the lines move (h), how that changes across the screen (dh), and the light (lit).
void ring (vec2 p, vec4 r, vec4 q, inout float h, inout vec2 dh, inout float lit) {
  if (r.w == 0.0 && q.x <= 0.0) return;
  vec2 off = p - r.xy;
  float dist = length(off);
  float d = dist - r.z;
  if (abs(d) > q.z) return;
  float e = exp(-d * d * q.y);
  float g = r.w * e;
  float s = sin(K * d);
  h += g * s;
  float slope = g * (K * cos(K * d) - d * q.w * s);
  dh += slope * off / max(dist, 0.001);
  lit += q.x * e;
}

void main () {
  vec2 p = vLocal;
  // h: how far the lines here have moved. dh: how that changes across the screen, to keep lines 1 px wide where they bend.
  float h = 0.0;
  vec2 dh = vec2(0.0);
  float lit = 0.0;
  // Written out once per ring (no loop), so every ring's data is read at a fixed place.
${RING_CALLS}
  // Up-and-down lines move sideways by h; across lines move down by h. The 0.5: Phaser's plain
  // 1 px lines sit half a pixel right of and below their coordinate, so these match them.
  float fx = p.x - 0.5 - h;
  float fy = p.y - 0.5 - h;
  float dx = abs(fx - uTile * floor(fx / uTile + 0.5)) / max(length(vec2(1.0 - dh.x, -dh.y)), 0.25);
  float dy = abs(fy - uTile * floor(fy / uTile + 0.5)) / max(length(vec2(-dh.x, 1.0 - dh.y)), 0.25);
  // Where a power's ring lights them, the lines take its colour and thicken a little (up to 1.8 px).
  float L = clamp(lit, 0.0, 1.0);
  float w = 1.0 + 0.8 * L;
  float a = max(cover(dx, w), cover(dy, w));
  vec3 colour = mix(uColour, uLightColour, 0.9 * L);
  gl_FragColor = vec4(colour * a, a);
}`;

/** What a ring follows (the core), if it moves with it. */
interface Anchor { x: number; y: number; }

export interface Ring {
  x: number;
  y: number;
  age: number;
  kind: RippleKind;
  /** How far it moves the lines at its strongest (world px). */
  strength: number;
  fade: number;
  /** Phase's: where its front starts. Brace's: how long it holds (seconds). */
  from: number;
  life: number;
  follow: Anchor | null;
}

/** Where a ring is right now: the radius of its front, how far it moves the lines (signed), its band's width and how brightly it lights. */
interface RingNow { front: number; move: number; spread: number; glow: number; }

export interface RippleOptions {
  /** Moves with this (the core) instead of staying where it started. */
  follow?: Anchor;
  /** Phase: where the ring's front starts (world px from the centre). */
  from?: number;
  /** Brace: how long the ring holds (seconds). */
  life?: number;
}

export class WaveGrid {
  /** The plain lines: always there, and what's shown while no ring is out. */
  readonly lines: Phaser.GameObjects.Graphics;
  /** The wave shader (WebGL only), shown instead of the lines while rings are out. */
  readonly shader: Phaser.GameObjects.Shader | null = null;
  /** False on the plain-lines fallback: ripples are ignored. */
  readonly waves: boolean;
  /** Rings in world coordinates, newest last. */
  readonly rings: Ring[] = [];
  private readonly packed = new Float32Array(MAX_RINGS * 4);
  private readonly shape = new Float32Array(MAX_RINGS * 4);
  private readonly lightColour = { x: 1, y: 1, z: 1 };
  /** True while the run shows stars instead (Max's option): no lines, no rings. */
  private hidden = false;

  constructor(scene: Phaser.Scene, tile: number, size: number, colour: number) {
    const plain = new URLSearchParams(window.location.search).has('plaingrid');
    this.waves = scene.game.renderer.type === Phaser.WEBGL && !plain;
    this.lines = scene.add.graphics();
    this.lines.lineStyle(1, colour);
    for (let p = 0; p <= size; p += tile) this.lines.lineBetween(p, 0, p, size).lineBetween(0, p, size, p);
    if (!this.waves) return;
    const rgb = Phaser.Display.Color.IntegerToRGB(colour);
    const base = new Phaser.Display.BaseShader('wave-grid', FRAG, VERT, {
      uRings: { type: '4fv', value: this.packed },
      uShape: { type: '4fv', value: this.shape },
      uLightColour: { type: '3f', value: this.lightColour },
      uPix: { type: '1f', value: 1 },
      uTile: { type: '1f', value: tile },
      uColour: { type: '3f', value: { x: rgb.r / 255, y: rgb.g / 255, z: rgb.b / 255 } },
    });
    // One px past the last line, as the plain lines reach to `size` inclusive.
    this.shader = scene.add.shader(base, 0, 0, size + 1, size + 1).setOrigin(0).setVisible(false);
  }

  /** Whichever is showing: the shader while rings are out, otherwise the plain lines. */
  get view(): Phaser.GameObjects.Shader | Phaser.GameObjects.Graphics {
    return this.shader?.visible ? this.shader : this.lines;
  }

  /** Hides the grid (stars behind the run instead), or shows it again. */
  setHidden(hidden: boolean) {
    this.hidden = hidden;
    if (hidden) this.clear();
    this.lines.setVisible(!hidden);
    this.shader?.setVisible(false);
  }

  /** Starts a ring at a world point. */
  ripple(x: number, y: number, kind: RippleKind, opts: RippleOptions = {}) {
    if (!this.waves || this.hidden) return;
    const { strength, fade } = RIPPLES[kind];
    if (this.rings.length >= MAX_RINGS) this.rings.shift();
    this.rings.push({ x, y, age: 0, kind, strength, fade, from: opts.from ?? IN_FROM, life: opts.life ?? 1, follow: opts.follow ?? null });
  }

  clear() {
    this.rings.length = 0;
  }

  /**
   * Places the grid's square (top-left, world px) and ages the rings by dt seconds. The shader is a
   * pass over the whole screen, so it only runs while a ring is out; the rest of the time it's the
   * plain lines, which cost what they always did.
   */
  place(x: number, y: number, dt: number, zoom: number) {
    this.lines.setPosition(x, y);
    if (this.hidden) return;
    const shader = this.shader;
    if (!shader) return;
    for (const r of this.rings) {
      r.age += dt;
      if (r.follow) {
        r.x = r.follow.x;
        r.y = r.follow.y;
      }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) if (!this.now(this.rings[i])) this.rings.splice(i, 1);
    const on = this.rings.length > 0;
    shader.setVisible(on);
    this.lines.setVisible(!on);
    if (!on) return;
    shader.setPosition(x, y);
    const out = this.packed;
    const shape = this.shape;
    out.fill(0);
    shape.fill(0);
    let lightColour: number | undefined;
    this.rings.forEach((r, i) => {
      const now = this.now(r)!;
      // The shader works in the square's own coordinates.
      out[i * 4] = r.x - x;
      out[i * 4 + 1] = r.y - y;
      out[i * 4 + 2] = now.front;
      out[i * 4 + 3] = now.move;
      shape[i * 4] = now.glow;
      shape[i * 4 + 1] = 1 / (2 * now.spread * now.spread);
      shape[i * 4 + 2] = 3 * now.spread;
      shape[i * 4 + 3] = 1 / (now.spread * now.spread);
      // The newest lit ring sets the colour (only one power runs at a time).
      const spec = RIPPLES[r.kind] as RippleSpec;
      if (spec.light !== undefined && now.glow > 0) lightColour = spec.light;
    });
    if (lightColour !== undefined) {
      const rgb = Phaser.Display.Color.IntegerToRGB(lightColour);
      this.lightColour.x = rgb.r / 255;
      this.lightColour.y = rgb.g / 255;
      this.lightColour.z = rgb.b / 255;
    }
    shader.setUniform('uRings.value', out);
    shader.setUniform('uShape.value', shape);
    shader.setUniform('uLightColour.value', this.lightColour);
    shader.setUniform('uPix.value', 1 / zoom);
  }

  /** How far a ring moves the lines right now (world px). */
  strength(r: Ring) {
    return Math.abs(this.now(r)?.move ?? 0);
  }

  /** Where a ring is right now, or null once it's done. */
  now(r: Ring): RingNow | null {
    const spec = RIPPLES[r.kind] as RippleSpec;
    const lit = spec.light !== undefined;
    const t = r.age;
    if (spec.move === 'in') {
      // From the edge of the charm in to the core, fading in quickly and fading out as it arrives.
      const front = r.from - t * RING_SPEED;
      if (front < -IN_PAST) return null;
      const level = Math.min(1, t / IN_RISE) * Phaser.Math.Clamp((front + IN_PAST) / IN_FADE_PX, 0, 1);
      return { front: Math.max(0, front), move: r.strength * level, spread: RING_SPREAD, glow: lit ? level : 0 };
    }
    if (spec.move === 'stand') {
      // Holds around the core for as long as the brace lasts, swaying in place.
      if (t > r.life) return null;
      const level = Math.min(1, t / STAND_RISE) * Phaser.Math.Clamp((r.life - t) / STAND_FALL, 0, 1);
      const sway = Math.cos(STAND_SWAY * t);
      return { front: STAND_RADIUS, move: r.strength * level * sway, spread: STAND_SPREAD, glow: lit ? level * (0.4 + 0.6 * Math.abs(sway)) : 0 };
    }
    const move = r.strength * Math.exp(-r.fade * t);
    if (move < RING_GONE) return null;
    return { front: t * RING_SPEED, move, spread: RING_SPREAD, glow: lit ? move / r.strength : 0 };
  }
}
