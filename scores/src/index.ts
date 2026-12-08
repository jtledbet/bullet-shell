/**
 * Bullet Shell's online score board, at scores.ledsec.dev.
 *
 *   GET  /scores?class=all|hard|calm|rage   the top 10, best first: { scores: Score[] }
 *   POST /scores  { initials, class, time, level, kills, mode, version }
 *                 stores a run that makes the top 10, overall or in its class: { rank, classRank }
 *
 * Only the game's own pages (ledsec.dev, and a local dev server) may call it from a browser. A score can
 * still be made up by anyone who tries; this keeps out mistakes and rude initials, not a determined cheat.
 */
import { BOARD_SIZE, BOARD_TABS, checkScore, type BoardTab, type Score } from '../../src/scoreRules';

interface Env {
  DB: D1Database;
}

/** The pages that may use it. */
const ORIGINS = /^(https:\/\/ledsec\.dev|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?)$/;

/** The most a posted score's body may be, in bytes. */
const MAX_BODY = 1024;

function headers(origin: string | null) {
  const h = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' });
  if (origin && ORIGINS.test(origin)) {
    h.set('Access-Control-Allow-Origin', origin);
    h.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    h.set('Access-Control-Allow-Headers', 'Content-Type');
    h.set('Access-Control-Max-Age', '86400');
  }
  return h;
}

function json(body: unknown, status: number, origin: string | null) {
  const h = headers(origin);
  h.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(body), { status, headers: h });
}

const COLUMNS = 'initials, class, time, level, kills, mode';

/** A tab's top scores, best first (the earlier of two equal times first). */
async function top(db: D1Database, tab: BoardTab): Promise<Score[]> {
  const q =
    tab === 'all'
      ? db.prepare(`SELECT ${COLUMNS} FROM scores ORDER BY time DESC, id ASC LIMIT ?`).bind(BOARD_SIZE)
      : db.prepare(`SELECT ${COLUMNS} FROM scores WHERE class = ? ORDER BY time DESC, id ASC LIMIT ?`).bind(tab, BOARD_SIZE);
  return (await q.all<Score>()).results;
}

/** Where a time places, among everyone or in a class: one more than the scores that beat or equal it. */
async function placing(db: D1Database, time: number, cls?: string) {
  const q = cls
    ? db.prepare('SELECT COUNT(*) AS n FROM scores WHERE class = ? AND time >= ?').bind(cls, time)
    : db.prepare('SELECT COUNT(*) AS n FROM scores WHERE time >= ?').bind(time);
  return ((await q.first<{ n: number }>())?.n ?? 0) + 1;
}

async function post(request: Request, env: Env, origin: string | null) {
  if ((request.headers.get('Content-Type') || '').split(';')[0].trim() !== 'application/json') return json({ error: 'send JSON' }, 415, origin);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: 'too long' }, 413, origin);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'not JSON' }, 400, origin);
  }
  const score = checkScore(body);
  if (typeof score === 'string') return json({ error: score }, 400, origin);
  // Only a run that makes a board is kept (ties go to the earlier score, so a tie for 10th doesn't).
  const [rank, classRank] = await Promise.all([placing(env.DB, score.time), placing(env.DB, score.time, score.class)]);
  if (rank > BOARD_SIZE && (score.class === 'none' || classRank > BOARD_SIZE)) return json({ error: 'not a high score' }, 409, origin);
  await env.DB.prepare('INSERT INTO scores (initials, class, time, level, kills, mode, version) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(score.initials, score.class, score.time, score.level, score.kills, score.mode, score.version)
    .run();
  return json({ rank, classRank }, 201, origin);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    const { pathname, searchParams } = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(origin) });
    if (pathname === '/scores' && request.method === 'GET') {
      const tab = (searchParams.get('class') || 'all') as BoardTab;
      if (!BOARD_TABS.includes(tab)) return json({ error: 'unknown class' }, 400, origin);
      return json({ scores: await top(env.DB, tab) }, 200, origin);
    }
    if (pathname === '/scores' && request.method === 'POST') return post(request, env, origin);
    if (pathname === '/') return json({ name: 'bullet shell scores' }, 200, origin);
    return json({ error: 'not found' }, 404, origin);
  },
};
