# Browser checks

These scripts drive the game in a headless Chrome and check that it behaves. They need
nothing installed beyond Node 22 and Chrome: they talk to the browser directly.

## Running them

Start the game's dev server in one terminal:

```bash
npx vite --host 127.0.0.1 --port 5173 --strictPort
```

Then, in another:

```bash
bash tests/run.sh              # every check
bash tests/run.sh coretest     # just one (or several, by name)
```

If 5173 is taken (another worktree's server), start this one on another port and pass it on:
`DEV_PORT=5174 GAME_URL=http://127.0.0.1:5174/ bash tests/run.sh`.

Each check prints `PASS` or `FAIL` per line and ends with `ALL PASS` or a count of
failures. Screenshots land in `tests/.out/<name>/`, which git ignores.

Chrome is expected at `C:/Program Files/Google/Chrome/Application/chrome.exe`. Set
`CHROME` to its path anywhere else.

Each check starts with all three powers already introduced, so a power's card doesn't
hold the game mid-check. `abilitytest` and `tiptest` clear that to check the card itself.

## What each one covers

| Script | Covers |
| --- | --- |
| `basicstest` | Idle nudges, backdrops, shots, the power's feedback, pause, game over, "again" and "reorient" |
| `coretest` | The core's colour and face, damage numbers, ghosting, seed thoughts |
| `energytest` | Firing spends energy, motes, the Siphon card, the red power's blast |
| `charmtest` | Charm: taking enemies in, how it spreads, how it ends, "souls" and "kills" |
| `weapontest` | Shot damage and growth, the flare, its shop items, the developer switch |
| `rescuetest` | The second wind offered to new players |
| `desktoptest` | The power's place and key on desktop, fullscreen, space to pause |
| `startest` | Full grid: orientation and the run in the same ruled navy room (no change when orientation ends, the grid follows the view, no stars), and the stars drifting behind the pause menu |
| `cornertest` | The pause and fullscreen buttons fading back |
| `orbtest` | No build orb in the pause menu, live or /next/ |
| `qualitytest` | The speed watch: slow frames lower the render size, quick ones raise it back, words redrawn sharp |
| `fittest` | The canvas fills its box when the pixel ratio lands on exactly 1 (Max's DuckDuckGo view cut into its top-left corner, enlarged): (then, going fullscreen, the whole game left in a box in the corner): the screen dropping from 200% to 100% mid-run, the box shrinking and growing at 100% (as leaving and entering fullscreen), the speed watch lowering a 125% screen a step and raising a 100% one back to full; the canvas's pixels, the UI camera's zoom and the pointer's scale match the ratio; and a box that changes with no resize event is followed too |
| `fstest` | Fullscreen: the button and F ask for it; clicking it or pause fires nothing |
| `rotatetest` | The "turn your phone" screen |
| `devtest` | The developer switches, speed readout and event log, and that `?dev` lasts only for that visit |
| `tiptest` | Explanations: on cards, on the power's card (closed with E), and on hover (it also runs `tipcards`: the big pause's three wordiest choices at 844x390 and 667x375, words inside each bubble and the focused one's explanation inside the cloud) |
| `wavetest` | Balance (harder hits, Siphon's ceiling, card and level growth), merging gems, the lull between waves, the gem radar, and the minimap (it also runs `wavephone` at phone size) |
| `powertest` | The powers growing with level, and Brace knocking away what touches you |
| `abilitytest` | The power's card and its button; run with `TOUCH=1` for the phone layout |
| `tutfixtest` | Orientation's endings, sounds and temperament tells |
| `traitstest` | What each trait does |
| `broodtest` | The brood that follows the first angry seed |
| `shoptest` | The shop between waves: kills give experience, gems are money, gems fading and the shop opening when the lull ends, buying, rerolls, the new items, and the layout at two phone sizes (it runs `shopphone`) |
| `readtest` | Duncan's readability notes: magenta enemy shots, charmed enemies blue and blinking white before the charm ends, taking one in (pulled in, the core's gulp), the core's blue outline, the reticle while firing, and the power's arc under the core |
| `cardtest` | The big pause's choices in their tree's colour (rage, hard, calm) and every card's icon badge, on desktop and phone: colours, the badge on each bubble's top edge clear of the core's line; the shop's badges clear of the fullscreen button, dimmed with a card you can't afford |
| `rippletest` | The wave grid: with nothing going off it matches the plain grid's lines; the flare, rage's burst, the screen clear and a shotgun blast's first hit each send their own ring (the jolt stays), sized shot < flare < burst < clear; a ring moves the lines and they settle back; at most 8 rings; the rings wait while paused; and with `?plaingrid` (as without WebGL) the plain grid, with no rings |
| `notyettest` | The core's rare words: pressing the power before it's ready swells its arc every time; about one press in five the core says "not yet" over its head (labels off too), never twice within 30 s and not while a power still runs; the swell fades; a ready power just goes |
| `youagaintest` | The crowd's rare words: no "you again..." on the first run or after reorient; on runs started with the death screen's "resume", about one in two get it, in one of 10 languages (each about as likely), at a moment 60 to 150 s in; it waits for an enemy close to the core (labels off too), says it once, and holds off in the lull between waves |
| `showtest` | Gems: green with no class, a spin as they land, then the core's class colour (old and new); bullet time: not before 3 minutes, then the first blast slows the world to a fifth with the camera cut in and leaning toward it, a ring as big as rage's burst, easing back, once a run, and reset at game over; the pause menu's background option: grid by default, "background: stars" saved, the run in black space with stars and no grid, no waves or bullet time with stars, orientation keeps the grid |
| `focustest` | Menus by mouse and keyboard: the pause menu opens with resume focused (the one teal button); WASD and the arrows move the focus; the mouse over a button moves it there; Enter presses it; a toggle keeps the focus; the big pause's choices thicken in their own colour, D moves along, Enter takes one |
| `flashtest` | A flare's flash stays easy on the eyes however strong the flare: one at a time (at most one every 0.4 s), half bright at most, no wider than 150 world px across the radius; a weak flare's glow still swells a little past its reach |
| `crowdtest` | The crowd speaks, one line per class, on about one use of the power in five (a fixed roll), never twice within 30 s, for 2.5 s, labels off too: phase, one just charmed asks "who am i?" (the rest "?"); burst, one thrown off alive says "i'm scared"; brace, the first knocked back says "i could have sworn i'd hit him" |
| `retaketest` | Phasing again while taking an enemy in keeps the take going, so it's drawn in rather than coming back hostile and shrunk beside the core (Duncan's "invisible" enemies) |
| `headsuptest` | The photosensitivity heads-up: on a fresh device a card with the approved words holds the game until a click, the device remembers it so the next load has none, and the pause menu always shows the words |
| `leantest` | The big pause's choices lean toward the core's class like the shop's (at least one of its own tree, about 60% for the rest; no lean without a class); the version shows on the think and on the shop, clear of the next-wave button on a phone-sized screen |
| `passtest` | Shots pass through charmed enemies (Max: "Yes, all shots"): a bolt and a shotgun spark fly through a charmed one, leaving it charmed and unhurt, and hit the enemy behind it; a flare touching one doesn't burst; a flare's blast spares charmed ones in reach and hurts the rest |
| `captiontest` | The captions under resume, reorient and retire (Max: "Yes, as captions"), word for word, on the pause menu and the death screen (with and without resume), at 844x390 and 667x375: each just under its own button, centred, no wider than it, on screen, at least 12 px, touching no other word or button, above the heads-up line; the death screen shows the version; on a 1280x720 screen the pause menu's buttons keep their old places |
| `thinktest` | The big pause (Max: "Yeah, I want to go ahead with that"): levels bank with no card or freeze, a HUD pip each; none in orientation; it comes at 3 banked or 25 s after the first, not during the pause menu, phase or bullet time; each class's boom (brace, phase, burst) throws every uncharmed enemy straight out (brace: none left inside its ring), stuns and dims them, does no damage, leaves charmed ones alone, clears enemy shots (phase's fade), in its colour with its own grid wave (rage shakes); the world at 1/20, physics held, a light dim in the class's shade, the core low; the class's line; choices as bubbles in their tree's colour; one pick per banked level by phone tap-then-tap, keys (D, Enter), hover and click; then full speed again, the stun 1.5 s more (no harm), then it wears off; fits at 844x390 and 667x375; no camera flash, the glow within 150 px and half bright |
| `dragtest` | The power button dragged on the pause menu (Max's idea): paused, it shows over the menu's dim; a drag by touch (844x390, 667x375) or mouse (1280x720, in `dragdesk`) moves it, kept inside the margin (on a phone, on the right half, clear of the move thumb), and letting go on resume, sound, the resume corner or fullscreen presses nothing; the menu stays as it was; the spot is saved as shares of the room inside the margin, holds through a resize and a turn to portrait and back, and outlives a reload; in play a tap or click there fires the power and starts no stick; on desktop its name flips to the button's other side at the right edge |
| `boardtest` | The online score board (Max: initials, each score's class, sorted by class, old-school look), against a local scores service (`scores/`, run with wrangler dev on a throwaway database): a run that makes the board asks for initials (typed or set by touch with the arrows; rude ones refused; M types an M, not mute), then the board with the run in gold, its class tabs, and a tap or Enter on to the death screen; a run that only makes its class board says so and opens on that tab; one that makes neither goes straight to the board; with no board to reach, the death screen as before |

Two more are tools, not checks: `perftest` (frame times and where the time goes) and
`flareshot` (a screenshot of a flare bursting).

## Things to know

- They are timing-based, so one will occasionally fail on a slow moment. Run a failed
  check again before believing it.
- Headless Chrome draws in software, so its frame rates say nothing about real machines.
- The checks open the game with `?fullres`, which turns off the automatic drop in
  resolution so screenshots stay sharp.
- After editing game code, restart the dev server before running a check that counts
  sounds (`tutfixtest`, `energytest`): hot reload leaves two copies of the sound module.
- A fresh browser profile is used every run, so nothing is remembered between runs.

## Frame rate

`phaseperf` is not a check: it rebuilds Max's slow phase scene (2026-11-27: about 150 charmed
enemies packed round the core, 150 red ones, at level 11) and prints the frame rate and the
milliseconds each part of a frame takes, to compare before and after a change. `ANGLE=d3d11`
draws on the graphics card (headless Chrome otherwise draws in software, which is far slower
and not like a real device); `GEMS=540` adds gems on the ground; `EXPERIMENTS=1` also switches
parts off one at a time to show what each costs; `PROFILE=1` adds the busiest functions.

```bash
ANGLE=d3d11 node tests/phaseperf.mjs "$(pwd -W)/tests/.out/phaseperf"
```
