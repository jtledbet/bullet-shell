# Bullet Shell scores

The online score board, a Cloudflare Worker with a D1 database, served at `scores.ledsec.dev`. The game asks it
for the top 10 after each death (overall, or one class) and posts a run that makes it, with three initials. The
rules both sides share (initials, classes, what makes the board) are in `../src/scoreRules.ts`.

    GET  /scores?class=all|hard|calm|rage    { scores: [{ initials, class, time, level, kills, mode }] }, best first
    POST /scores  { initials, class, time, level, kills, mode, version }    { rank, classRank }, or 409 if it doesn't make it

Only ledsec.dev (and a local dev server) may call it from a browser. A score can still be made up by anyone who
tries; it keeps out mistakes and rude initials, not a determined cheat.

## Run and test locally

    npm install
    npm test                  # starts it with wrangler dev on a throwaway database and checks the API
    npm run db:migrate:local && npm run dev    # http://127.0.0.1:8787

The game's own check, `tests/boardtest.mjs`, runs it the same way. A dev build of the game has no board unless
pointed at one: `?scores=http://127.0.0.1:8787`.

## First deploy (once, signed in to Cloudflare)

    npx wrangler login
    npx wrangler d1 create bullet-shell-scores     # put the database_id it prints in wrangler.jsonc
    npm run db:migrate:remote
    npm run deploy                                 # also sets up scores.ledsec.dev

After that, `npm run deploy` for changes to the service, and `npm run db:migrate:remote` for a new migration.
