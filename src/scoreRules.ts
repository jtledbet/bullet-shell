/**
 * The online score board's rules, shared by the game and the scores service (scores/): who a score is,
 * what counts as one, and what makes the board (Max, 2026-12-08: initials at the very least, each score's
 * class beside it, and the board sorted by class). Ranked by time survived, as the device's best run is.
 */

/** A run's class: its strongest trait when it ended, or none if it never leaned any way. */
export type ScoreClass = 'hard' | 'calm' | 'rage' | 'none';
export const SCORE_CLASSES: readonly ScoreClass[] = ['hard', 'calm', 'rage', 'none'];

/** The board's tabs: everyone, or one class. */
export type BoardTab = 'all' | 'hard' | 'calm' | 'rage';
export const BOARD_TABS: readonly BoardTab[] = ['all', 'hard', 'calm', 'rage'];

/** How many make the board. */
export const BOARD_SIZE = 10;

export interface Score {
  initials: string;
  class: ScoreClass;
  /** Seconds survived. */
  time: number;
  level: number;
  kills: number;
  mode: 'heaven' | 'hell';
}

/** A score as the game sends it: with the game's version. */
export interface NewScore extends Score {
  version: string;
}

/** The longest run taken as real: six hours. */
const MAX_TIME = 6 * 60 * 60;

/** Three letters that won't go on the board. */
const BLOCKED = new Set([
  'ASS', 'CUM', 'CNT', 'COK', 'CUK', 'DIC', 'DIK', 'DIX', 'FAG', 'FCK', 'FKU', 'FUC', 'FUK', 'FUX', 'JIZ', 'KKK',
  'KYS', 'NAZ', 'NGA', 'NGR', 'NIG', 'SEX', 'SHT', 'SLT', 'TIT', 'TWT', 'VAG', 'WOP', 'XXX',
]);

/** Three capital letters, and not blocked. */
export function initialsAllowed(initials: string) {
  return /^[A-Z]{3}$/.test(initials) && !BLOCKED.has(initials);
}

/** Whether a run of this many seconds makes a board (one tab's top scores, best first). */
export function makesBoard(time: number, board: readonly Score[]) {
  return board.length < BOARD_SIZE || time > board[board.length - 1].time;
}

const whole = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;

/** A posted score, checked: the score as stored, or what's wrong with it. */
export function checkScore(body: unknown): NewScore | string {
  if (!body || typeof body !== 'object') return 'not a score';
  const b = body as Record<string, unknown>;
  const initials = typeof b.initials === 'string' ? b.initials.toUpperCase() : '';
  if (!initialsAllowed(initials)) return 'initials must be three letters';
  if (!SCORE_CLASSES.includes(b.class as ScoreClass)) return 'unknown class';
  if (typeof b.time !== 'number' || !Number.isFinite(b.time) || b.time < 1 || b.time > MAX_TIME) return 'bad time';
  if (!whole(b.level, 999) || b.level < 1) return 'bad level';
  if (!whole(b.kills, 1_000_000)) return 'bad kills';
  if (b.mode !== 'heaven' && b.mode !== 'hell') return 'bad mode';
  if (typeof b.version !== 'string' || b.version.length > 32) return 'bad version';
  return {
    initials,
    class: b.class as ScoreClass,
    time: Math.round(b.time * 10) / 10,
    level: b.level,
    kills: b.kills,
    mode: b.mode,
    version: b.version,
  };
}
