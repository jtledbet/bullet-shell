import Phaser from 'phaser';

/** Device pixels per CSS pixel, capped to keep fill cost sane on very dense screens. */
const deviceRatio = () => Math.min(window.devicePixelRatio || 1, 3);

/**
 * Lowered a step at a time when frames stay slow, and raised again once they're quick (see
 * judgeSpeed): a machine that can't keep up draws fewer pixels, trading some sharpness for speed,
 * and gets it back when it can (Max, 2026-12-03: the words went soft and stayed that way). Never
 * below MIN_RATIO pixels per CSS pixel.
 */
let quality = 1;
const MIN_RATIO = 0.6;
const STEP = 0.8;

/** Pixels drawn per CSS pixel. */
export const pixelRatio = () => deviceRatio() * quality;

/** Drops the render size one step. Returns false once it is as low as it goes. */
export function lowerQuality() {
  const next = Math.max(MIN_RATIO / deviceRatio(), quality * STEP);
  if (next >= quality) return false;
  quality = next;
  return true;
}

/** Raises the render size one step, up to full. Returns false once it is full. */
export function raiseQuality() {
  const next = Math.min(1, quality / STEP);
  if (next <= quality) return false;
  quality = next;
  return true;
}

/**
 * The speed watch: main.ts hands in each few seconds' average frame time (ms) and the time (ms).
 * Two slow spells in a row lower the render size a step; three quick ones raise it a step, but
 * not back to a size that was too slow in the last minute, so it doesn't swing back and forth.
 */
const SLOW_FRAME_MS = 28;
const QUICK_FRAME_MS = 20;
const SLOW_SPELLS = 2;
const QUICK_SPELLS = 3;
const TOO_SLOW_MEMORY_MS = 60_000;
let slowSpells = 0;
let quickSpells = 0;
let tooSlow = { quality: Infinity, at: -Infinity };

export function judgeSpeed(frameMs: number, now: number): 'lower' | 'raise' | null {
  slowSpells = frameMs > SLOW_FRAME_MS ? slowSpells + 1 : 0;
  quickSpells = frameMs < QUICK_FRAME_MS ? quickSpells + 1 : 0;
  if (slowSpells >= SLOW_SPELLS) {
    slowSpells = 0;
    const from = quality;
    if (!lowerQuality()) return null;
    tooSlow = { quality: from, at: now };
    return 'lower';
  }
  if (quickSpells < QUICK_SPELLS) return null;
  quickSpells = 0;
  const next = Math.min(1, quality / STEP);
  if (next > tooSlow.quality - 1e-6 && now - tooSlow.at < TOO_SLOW_MEMORY_MS) return null;
  return raiseQuality() ? 'raise' : null;
}

/** Words made while it drew small stay soft; once it draws bigger again, they're redrawn sharp. */
export function sharpenText(game: Phaser.Game) {
  const ratio = pixelRatio();
  const visit = (list: Phaser.GameObjects.GameObject[]) => {
    for (const o of list) {
      if (o instanceof Phaser.GameObjects.Text && o.style.resolution < ratio) o.setResolution(ratio);
      else if (o instanceof Phaser.GameObjects.Container) visit(o.list);
    }
  };
  for (const scene of game.scene.getScenes(true)) visit(scene.children.list);
}

/**
 * Textures are generated this many times larger than their world size, then drawn scaled
 * down, so they stay sharp when the camera zooms in on dense or large screens.
 * Texture sizes are kept power-of-two so mipmaps keep the downscale clean.
 */
export const TEX_SCALE = 4;
