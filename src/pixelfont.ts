/**
 * The score board's lettering: a blocky 5x7 font of our own, drawn pixel by pixel, for the old arcade look
 * (Max, 2026-12-08: "make it old school aesthetic"). Capitals, digits and a few marks; other letters show as
 * their capitals, and anything else as a space.
 */

export const GLYPH_W = 5;
export const GLYPH_H = 7;

const ROWS: Record<string, string> = {
  A: '.###. #...# #...# ##### #...# #...# #...#',
  B: '####. #...# #...# ####. #...# #...# ####.',
  C: '.###. #...# #.... #.... #.... #...# .###.',
  D: '###.. #..#. #...# #...# #...# #..#. ###..',
  E: '##### #.... #.... ####. #.... #.... #####',
  F: '##### #.... #.... ####. #.... #.... #....',
  G: '.###. #...# #.... #.### #...# #...# .####',
  H: '#...# #...# #...# ##### #...# #...# #...#',
  I: '.###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.',
  J: '..### ...#. ...#. ...#. ...#. #..#. .##..',
  K: '#...# #..#. #.#.. ##... #.#.. #..#. #...#',
  L: '#.... #.... #.... #.... #.... #.... #####',
  M: '#...# ##.## #.#.# #.#.# #...# #...# #...#',
  N: '#...# #...# ##..# #.#.# #..## #...# #...#',
  O: '.###. #...# #...# #...# #...# #...# .###.',
  P: '####. #...# #...# ####. #.... #.... #....',
  Q: '.###. #...# #...# #...# #.#.# #..#. .##.#',
  R: '####. #...# #...# ####. #.#.. #..#. #...#',
  S: '.#### #.... #.... .###. ....# ....# ####.',
  T: '##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..',
  U: '#...# #...# #...# #...# #...# #...# .###.',
  V: '#...# #...# #...# #...# #...# .#.#. ..#..',
  W: '#...# #...# #...# #.#.# #.#.# #.#.# .#.#.',
  X: '#...# #...# .#.#. ..#.. .#.#. #...# #...#',
  Y: '#...# #...# .#.#. ..#.. ..#.. ..#.. ..#..',
  Z: '##### ....# ...#. ..#.. .#... #.... #####',
  0: '.###. #...# #..## #.#.# ##..# #...# .###.',
  1: '..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.',
  2: '.###. #...# ....# ...#. ..#.. .#... #####',
  3: '##### ...#. ..#.. ...#. ....# #...# .###.',
  4: '...#. ..##. .#.#. #..#. ##### ...#. ...#.',
  5: '##### #.... ####. ....# ....# #...# .###.',
  6: '..##. .#... #.... ####. #...# #...# .###.',
  7: '##### ....# ...#. ..#.. .#... .#... .#...',
  8: '.###. #...# #...# .###. #...# #...# .###.',
  9: '.###. #...# #...# .#### ....# ...#. .##..',
  ':': '..... .##.. .##.. ..... .##.. .##.. .....',
  '.': '..... ..... ..... ..... ..... .##.. .##..',
  '-': '..... ..... ..... ##### ..... ..... .....',
  '!': '..#.. ..#.. ..#.. ..#.. ..#.. ..... ..#..',
  '?': '.###. #...# ....# ...#. ..#.. ..... ..#..',
  '/': '..... ....# ...#. ..#.. .#... #.... .....',
  "'": '..#.. ..#.. .#... ..... ..... ..... .....',
  '#': '.#.#. .#.#. ##### .#.#. ##### .#.#. .#.#.',
  '<': '...#. ..#.. .#... #.... .#... ..#.. ...#.',
  '>': '.#... ..#.. ...#. ....# ...#. ..#.. .#...',
  '^': '..... ..#.. .###. ##### ..... ..... .....',
  v: '..... ..... ..... ##### .###. ..#.. .....',
  _: '..... ..... ..... ..... ..... ..... #####',
};

/** Each glyph as its lit pixels, [column, row]. */
const GLYPHS = new Map<string, [number, number][]>(
  Object.entries(ROWS).map(([ch, rows]) => [
    ch,
    rows.split(' ').flatMap((row, y) => [...row].flatMap((c, x) => (c === '#' ? [[x, y] as [number, number]] : []))),
  ]),
);

/** The glyph a character is drawn with: '^' and 'v' are the up and down arrows; letters show as capitals. */
function glyph(ch: string) {
  if (ch === '^' || ch === 'v') return GLYPHS.get(ch);
  return GLYPHS.get(ch.toUpperCase());
}

/** How wide a line of it is, in screen pixels, at `px` screen pixels to a font pixel (one font pixel between letters). */
export function pixelWidth(text: string, px: number) {
  return text.length ? (text.length * (GLYPH_W + 1) - 1) * px : 0;
}

/** Draws a line of it with its top left at (x, y), each font pixel a `px`-wide square. */
export function drawPixelText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, colour: string) {
  ctx.fillStyle = colour;
  [...text].forEach((ch, i) => {
    for (const [gx, gy] of glyph(ch) ?? []) ctx.fillRect(x + (i * (GLYPH_W + 1) + gx) * px, y + gy * px, px, px);
  });
}
