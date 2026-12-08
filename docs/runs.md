# Runs: resume, reorient, retire, and what carries over

Bullet Shell is a **roguelike, not a roguelite**. Nothing you earn in a run outlasts it: levels, upgrades, shop
purchases, gems and energy all start over every time. The one thing a new run can keep is the core's
**class**, and only through the death screen's **resume**. No upgrade or unlock carries across runs; there's
no meta-progression.

Max asked for this to be "meticulously documented" (2026-11-26), after the three words confused him ("am I
starting over or am I starting over"). Each button now has a caption under it, always shown, phones included
("Yes, as captions"). The captions below are his approved words; the game lowercases all its text. The
longer tips still show on hover with a mouse. Code: `showPause` and `showGameOver` in
`src/scenes/UIScene.ts` (the words are `CAPTIONS` there); `pauseGame` and `gameOver` in
`src/scenes/GameScene.ts`. Check: `tests/captiontest.mjs`.

## The pause menu (mid-run)

Esc, P or Space opens it (and closes it again), as does the pause button in the top-right corner.

| Button | Caption | What happens |
| --- | --- | --- |
| resume | "back to this run." | The menu closes and the run carries on exactly where it stopped. Esc, P, Space and the ▶ in the top-right corner do the same. |
| reorient | "give up this run and start over from orientation." | The run ends at once and the game restarts from orientation (`scene.restart({})`): no class, nothing kept. The abandoned run is **not** recorded as a best run. |
| retire | "end this run and leave for the games page." | The page goes to https://ledsec.dev/games/. The run is lost and **not** recorded as a best run. |

## The death screen (game over)

The run is over. Its time, level and count are shown, and it's checked against the device's best run
(time survived decides) before the buttons appear.

| Button | Caption | What happens |
| --- | --- | --- |
| resume | "a new run as the same core. your class stays and orientation is skipped. levels, upgrades and gems start over." | A new run starts straight away, skipping orientation (`scene.restart({ resume: outcome })`). See below for exactly what it keeps. |
| reorient | "a new run from orientation. you choose your class again. everything starts over." | A new run from orientation (`scene.restart({})`): the seeds again, and a class from what you do with them. |
| retire | "leave the game for the games page." | The page goes to https://ledsec.dev/games/. |

Resume appears only when the run that ended had finished orientation, so there's a core to go back in as.
Without one, the screen shows just reorient and retire. (In practice that's rare: the core can't die
during orientation.)

### What resume keeps (the `Outcome`)

Only what orientation decided:

- **The class**: the trait points (hard, calm, rage) and the tie-breaker `lastTrait`. These set the power
  (brace, phase or burst), the core's colour and face, the gems' colour, and rage's built-in damage bonus,
  which is reapplied from the points.
- **The mode**: bullet heaven (enemies don't shoot) or bullet hell (they do), as orientation ended.

Everything else starts from zero, as on any new run: level 1, no experience, no levels banked for a big pause,
base stats (no upgrades, no shop purchases), 100 energy, an empty purse, no kills, the clock at 0:00, the first wave, the second wind
unused, and the first power off cooldown.

A resumed run also has its own small extra: about one in two hear an enemy say "you again..." once,
60 to 150 s in.

## What the device remembers (all runs, all visits)

Saved in the browser (`localStorage`, key `bullet-shell:save:v1`, `src/storage.ts`), per device and browser,
across visits. None of it is progress in the game:

| Saved | What it is |
| --- | --- |
| best run | The longest run's time, with its level and count, shown on the death screen. Only time decides. |
| sound | On or off (the pause menu's button, or M). |
| labels | Thought labels on or off (pause menu, or `?labels` in the address). |
| background | Grid or stars behind the run (pause menu). |
| heads-up seen | The photosensitivity heads-up has been shown, so it isn't shown before play again. (It's always on the pause menu.) |
| bullet time seen | The first, full bullet time has been shown; later blasts get the lighter one. (`?dev` forgets it on each load.) |
| developer switches | The auto shotgun and flare switches, used only with `?dev` in the address. |

## What a visit remembers (until the page is closed or reloaded)

- Which powers have been introduced: a power's card shows once per visit, the first time that power appears.
- Whether the player has ever moved or shot: orientation's idle nudges are only for someone who hasn't.

Neither changes how strong a run is.
