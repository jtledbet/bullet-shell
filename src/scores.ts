/**
 * Talks to the online score board (scores/, at scores.ledsec.dev). Every call gives up quietly: with no
 * connection, or the service down, the game carries on to its death screen as it always did.
 */
import type { BoardTab, NewScore, Score } from './scoreRules';

const LIVE = 'https://scores.ledsec.dev';
const TIMEOUT_MS = 5000;

/**
 * Where the board is, or null for no board. `?scores=<address>` points it elsewhere (a local service, in
 * the tests) and `?scores=off` turns it off. A dev build has no board unless pointed at one, so test runs
 * and local play never post to the real board.
 */
export function scoresUrl(): string | null {
  const asked = new URLSearchParams(location.search).get('scores');
  if (asked === 'off') return null;
  if (asked) return asked.replace(/\/$/, '');
  return import.meta.env.DEV ? null : LIVE;
}

async function call<T>(path: string, init?: RequestInit): Promise<T | null> {
  const base = scoresUrl();
  if (!base) return null;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(base + path, { ...init, signal: stop.signal });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** A tab's top scores, best first, or null if the board can't be reached. */
export async function fetchBoard(tab: BoardTab): Promise<Score[] | null> {
  return (await call<{ scores: Score[] }>(`/scores?class=${tab}`))?.scores ?? null;
}

/** Puts a run on the board. Its places, or null if it didn't take. */
export function postScore(score: NewScore) {
  return call<{ rank: number; classRank: number }>('/scores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(score),
  });
}
