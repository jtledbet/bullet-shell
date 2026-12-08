import Phaser from 'phaser';
import type { UIScene } from './UIScene';
import { POWER } from '../controls';
import { devLog } from '../devlog';
import { Face } from '../face';
import { sfx } from '../audio';
import { pixelRatio, TEX_SCALE } from '../display';
import { lullHum, restHum, setDanger, setHum, setPauseMusic } from '../music';
import { bestRun, bulletSeen, devFlareOn, devShotgunOn, labelsOn, recordRun, setBulletSeen, setDev, setLabels, setWarned, starsOn, warned } from '../storage';
import { CORE_COLOURS, CORE_WHITE, POWER_NAMES, TRAIT_COLOURS, type Trait } from '../traits';
import { baseStats, rollUpgrades, type Stats } from '../upgrades';
import { priceOf, rerollPrice, rollShop, SHOP_OFFERS, type ShopItem } from '../shop';
import { RIPPLES, WaveGrid, type RippleKind } from '../wavegrid';
import { Starfield, STAR_LAYERS, STAR_SPAN } from '../starfield';
import { thinkLines } from '../thinklines';

type Sprite = Phaser.Physics.Arcade.Sprite;
type Vec = Phaser.Math.Vector2;

/** Where the player starts. Space is endless: there are no walls. */
const START = 1200;
/**
 * Background grid: lines every 64 world px over an area recentred on the view, so it never runs
 * out. Drawn as lines over a plain backdrop colour: a full-screen textured layer cost about half
 * of every frame on machines without a fast graphics card.
 */
const GRID_TILE = 64;
const GRID_SIZE = 2048;
const GRID_COLOUR = 0x1e293b;
/**
 * Orientation and the run both happen in one measured room: this colour, ruled with the grid
 * (Max, 2026-11-24: "we're going full grid"). The stars are behind the pause menu now (see starfield.ts).
 */
const FIELD_COLOUR = 0x0b1222;
/** The first level-up comes quickly; after that the curve takes over. */
const FIRST_LEVEL_XP = 3;
/**
 * The core starts plain white. Each trait point tints it a little at once (and shifts its
 * face); the rest of the way comes very slowly, over this many seconds of a run.
 */
const STEEP_PER_POINT = 0.1;
const STEEP_SECONDS = 240;
/** How scared the core's face is with nothing wrong: flat, a little wide-eyed. */
const BASE_FEAR = 0.22;
/** Fear: enemies within this range crowd you, and this many is as crowded as it gets. It looks at the nearest enemy within LOOK_RADIUS. */
const CROWD_RADIUS = 150;
const CROWD_FULL = 8;
const LOOK_RADIUS = 420;
/**
 * What seeds and enemies think: a tiny vocabulary, shown over their heads.
 * Curious and wary are standing thoughts; the rest come at moments.
 */
const THOUGHTS = {
  curious: '?',
  closer: 'what is that',
  wary: '...',
  flinch: 'no no no',
  angry: '#@!%',
  shot: '!',
  ignored: 'hey',
  fedUp: 'HEY',
  baffled: '?',
} as const;
/** "you again..." in several languages, each as likely as the others, so no one language comes first (Max, 2026-11-25). */
export const YOU_AGAIN_WORDS = [
  'you again...',
  'tú otra vez...',
  'encore toi...',
  'du schon wieder...',
  'ancora tu...',
  'você de novo...',
  'опять ты...',
  'またお前か...',
  '又是你...',
  '또 너야...',
  'jij weer...',
  'du igen...',
  'znowu ty...',
  'yine sen...',
  'πάλι εσύ...',
  'знову ти...',
  'kamu lagi...',
  'taas sinä...',
  'फिर से तुम...',
  'lại là mày...',
  'أنت مجددًا...',
] as const;
/**
 * Bullet time (Max, 2026-11-26: "i want it to happen all the time, but the FIRST time it happens
 * should pay special attention to it"). Every blast slows the world while its wave rolls through the
 * grid. The first explosive this device ever shows gets the full cut: a fifth speed, the camera in
 * close and leaning toward it. Later explosives get a lighter, shorter one; a shotgun hit, the barest
 * hitch. Grid only. With `?dev` the device forgets the first one on each load, to try it again.
 */
const BULLET_TIMES = {
  first: { seconds: 1.6, ease: 0.5, speed: 0.2, zoom: 1.5, lean: 0.6 },
  blast: { seconds: 0.5, ease: 0.25, speed: 0.55, zoom: 1.06, lean: 0.1 },
  shot: { seconds: 0.12, ease: 0.08, speed: 0.75, zoom: 1, lean: 0 },
} as const;
type BulletKind = keyof typeof BULLET_TIMES;
/** A lighter one never cuts short a stronger one still running. */
const BULLET_RANK: Record<BulletKind, number> = { shot: 0, blast: 1, first: 2 };
const DEV_FRESH_BULLET = new URLSearchParams(window.location.search).has('dev');
let bulletForgotten = false;
/** A gem announces itself with a quick spin as it lands (Max, 2026-11-25: "just a ping"). */
const GEM_SPIN_SECONDS = 0.45;
const GEM_SPIN_TURNS = 2;
/** Gems are green until the core has a class, then they wear its colour (Max: "red with rage, blue with phase"). */
const GEM_GREEN = 0x4ade80;
/**
 * The crowd's rare words (Max, 2026-11-25): "you again...". Only on a run started with the death
 * screen's "resume" (the same core, straight back in), at most once, at a random moment some way in, from an enemy close
 * to the core: funny, and a hint that this core has been here before. About one such run in two.
 */
const YOU_AGAIN_CHANCE = 0.5;
const YOU_AGAIN_FROM = 60;
const YOU_AGAIN_TO = 150;
/** How near the core the enemy has to be (world px), so you can see who said it. */
const YOU_AGAIN_NEAR = 240;
const YOU_AGAIN_SECONDS = 2.5;
const THOUGHT_SECONDS = 1.6;
const THOUGHT_POOL = 24;
/** Standing idle this long gets a "hey" from the seeds, before they lose patience at IDLE_IRRITATE_SECONDS. */
const IDLE_HEY_SECONDS = 18;
/** A curious seed wonders aloud once you come this close. An angry one swears once it is this close. */
const CURIOUS_CLOSER = 150;
const ANGRY_CLOSE = 200;
/**
 * Phasing charms the enemies this close: for a few seconds they stop attacking and drift along
 * beside you, ringed in soft blue. Touch one and it's quickly taken in: it gives its gem, as a
 * kill does, plus a little energy and a point of experience (Max, 2026-11-25: taking one in has to
 * pay). Shoot one and the charm breaks. Farther enemies just lose you and wander off for a while.
 */
const CHARM_RADIUS = 280;
const CHARM_SECONDS = 4;
const CHARM_KEEP = 80;
const CHARM_TAKE_SECONDS = 0.25;
const CHARM_HEAL = 3;
const CHARM_RECOIL = 150;
/**
 * Charm is catching. A charmed enemy that bumps into another passes it on, for whatever time it
 * has left: each can pass it to this many others, down this many steps from the ones you charmed
 * yourself. The ones that catch it don't come to you; they peel away from the horde.
 */
const CHARM_SPREADS = 2;
const CHARM_STEPS = 3;
const CHARM_MIN_LEFT = 0.8;
const CHARM_RECOIL_SECONDS = 0.5;
/**
 * Pac-Man's rule, so phase reads at a glance: a charmed enemy turns blue, and in its last
 * CHARM_BLINK seconds it blinks white, faster near the end. While anything is charmed (or you
 * are phasing) the core wears a blue outline, which blinks too as the last charm runs out.
 */
const CHARM_BLINK = 1.5;
/** Whether a charm with this many seconds left is in its white half-beat: 3.5 blinks a second, then 6 in the last 0.6 s. */
const charmBlink = (left: number) => left > 0 && left < CHARM_BLINK && Math.floor(left * (left < 0.6 ? 12 : 7)) % 2 === 0;
/** Taking one in: it is pulled into the core's middle at this speed (at least), shrinking as it goes. */
const TAKE_PULL = 420;
const TAKE_SHRINK = 0.65;
/** Then the core gulps: it swells by this much and settles back, over this long. */
const GULP_SWELL = 0.3;
const GULP_SECONDS = 0.3;
/**
 * While you fire, a small reticle sits on what you are shooting at: auto-aim's pick, the held
 * mouse, or this far out along the right stick. It fades in and out at this rate.
 */
const RETICLE_R = 11;
const RETICLE_STICK = 130;
const RETICLE_FADE = 14;
/**
 * A thin arc under the core for the power: it drains while brace or phase runs, fills as the
 * power recharges, then shows full for a moment and fades once it is ready again.
 */
const ARC_SPAN = 1.9;
const ARC_GAP = 8;
const ARC_FADE_SECONDS = 0.7;
/** Pressing the power before it's ready: the arc swells and brightens for this long, every press. */
const ARC_NUDGE_SECONDS = 0.35;
/**
 * The core speaks, but rarely (Max, 2026-11-25: "only rarely... we aren't trying to recreate Navi").
 * "not yet": the power pressed before it's ready, about one press in five, never twice within
 * NOT_YET_QUIET seconds of play, and not while a power is still running.
 */
const CORE_SAYS = { notYet: 'not yet' } as const;
const NOT_YET_CHANCE = 0.2;
const NOT_YET_QUIET = 30;
/**
 * The crowd speaks too, one line per class for now (Max, 2026-11-26), as rarely as the core's "not yet":
 * on about one use of the power in five, never twice within CROWD_SAYS_QUIET seconds of play. Phase: one
 * of those just charmed wonders who it is. Burst: one it threw off you but didn't kill is scared. Brace:
 * the first it knocks back can't believe it. Shown with labels off too, and long enough to read.
 */
const CROWD_SAYS = { calm: 'who am i?', rage: "i'm scared", hard: "i could have sworn i'd hit him" } as const;
/**
 * The big pause (Max, 2026-11-26): level-ups bank while you fight, and now and then the core stops to think
 * them all through at once, campfire style. It stops the action, but shouldn't feel as if it does. A think
 * comes at THINK_BANK banked levels, or THINK_WAIT seconds after the first, whichever is first, once nothing
 * else holds the game or bends its time (a power running, bullet time, a hit-stop, a menu, orientation).
 * A boom out of the core (his "Goku") pushes every enemy away and clears their shots, with no damage. They
 * stay stunned through the think and STUN_AFTER seconds more: dimmed, drifting, not chasing, shooting or
 * hurting. Charmed ones are left alone (they're already yours). Then the world slows to THINK_SPEED, dimmed
 * but never hidden, and a thought bubble rises from the core's head with the choices in it (UIScene.showThink).
 * Each class booms and thinks in its own way and colour.
 */
const THINK_BANK = 3;
const THINK_WAIT = 25;
const THINK_SPEED = 0.05;
/** Real seconds: the boom at full speed, then the world easing down to THINK_SPEED (and back up after). */
const BOOM_SECONDS = 0.45;
const THINK_EASE = 0.4;
/** World seconds the enemies stay stunned once the think is over. */
const STUN_AFTER = 1.5;
/** How fast a stunned enemy's push runs out (per world second), how dim it is, and how fast phase's turn (degrees a second). */
const STUN_DRAG = 3.2;
const STUN_ALPHA = 0.55;
const STUN_SPIN = 70;
/**
 * Each class's boom: how far it throws an enemy at point blank and from BOOM_REACH out (world px, once its push
 * has run out), and its ring's reach. Brace: an even, heavy shove, and a steel ring that stands at its reach
 * like a wall through the think (nothing is left inside it). Phase: quiet; the core goes ghostly for a beat, a
 * soft ring rolls out, enemies drift off turning, their shots fade. Rage: loud; enemies hurled far, the grid jolts.
 */
const BOOM_REACH = 700;
const BOOMS = {
  hard: { near: 360, far: 180, ring: 230 },
  calm: { near: 240, far: 120, ring: 380 },
  rage: { near: 620, far: 300, ring: 520 },
} as const;
/** How long (world s) a boom's ring takes to reach its edge, and how long brace's wall takes to fade once the think ends. */
const BOOM_RING_SECONDS = { hard: 0.25, calm: 0.9, rage: 0.35 } as const;
const WALL_FADE = 0.4;
/** Phase's boom: how long the core stays ghostly (world s), and how faint it goes. */
const GHOST_BEAT_SECONDS = 0.6;
const GHOST_BEAT_ALPHA = 0.3;
/** While it thinks, the core sits this far below the middle of the view (a share of its height), leaving the top for the bubble. */
const THINK_LOW = 0.29;
/** How quickly the camera eases there and back (per real second). */
const THINK_CAMERA_RATE = 8;
const CROWD_SAYS_CHANCE = 0.2;
const CROWD_SAYS_QUIET = 30;
const CROWD_SAYS_SECONDS = 2.5;
/** Damage numbers: how many at once, how far they rise, how long they last. Damage shows times ten (a base hit reads "10"). */
const DAMAGE_POOL = 24;
const DAMAGE_RISE = 26;
const DAMAGE_SECONDS = 0.7;
const DAMAGE_SHOWN_TIMES = 10;
/** Visible world area held constant across screen sizes, so no device sees more of the arena. */
const VIEW_AREA = 960 * 540;
/**
 * Tutorial auto zoom, as a multiple of the base zoom: close in on the player while no enemy is around,
 * otherwise zoom out just enough to frame the player and the nearest enemy (down to ZOOM_FAR).
 */
const ZOOM_CLOSE = 1.6;
const ZOOM_FAR = 0.6;
/** World px kept between the nearest enemy and the screen edge. */
const ZOOM_MARGIN = 60;
/** How quickly the zoom eases toward its target (per second). */
const ZOOM_RATE = 2.5;
/**
 * Main game: the zoom breathes with pressure, the number of enemies within PRESSURE_RADIUS.
 * Quiet sits close in; PRESSURE_FULL or more enemies widens to ZOOM_SWARM. Eases slowly, never jumpy.
 */
const ZOOM_QUIET = 1.25;
const ZOOM_SWARM = 0.75;
const PRESSURE_RADIUS = 500;
const PRESSURE_FULL = 25;
const PRESSURE_ZOOM_RATE = 0.6;
const CONTACT_DAMAGE = 10;
const INVULN_SECONDS = 0.7;
/** Back from the shop or a think, nothing hits the core for this long (it flickers, as after a hit): it was out of the action (Max, 2026-11-27). */
const GRACE_SECONDS = 1.5;
/** Hits grow harder as a run goes on: one more CONTACT_DAMAGE's worth every HIT_GROWTH_SECONDS. */
const HIT_GROWTH_SECONDS = 240;
/** On top of their steady toughening, enemies compound by TOUGHEN_RATE every TOUGHEN_SECONDS, so every run ends. */
const TOUGHEN_RATE = 1.03;
const TOUGHEN_SECONDS = 30;
/** Siphon's ceiling: each one lets kills give back at most this much energy a second. */
const LEECH_PER_SECOND = 2;
/** Waves: this long of enemies arriving, then a lull this long with none. */
const WAVE_SECONDS = 60;
const LULL_SECONDS = 10;
/** In a lull, gems and motes are pulled in from this many times farther away. */
const LULL_MAGNET = 3;
/** In a lull, every enemy out of sight has left within this long, each at its own moment. */
const LULL_LEAVE_SECONDS = 2.5;
/** A merged gem grows with its worth, up to this many times its size. */
const GEM_MAX_GROWTH = 2.5;
/** Gems still on the ground fade over the lull's last seconds, then are gone when the shop opens. */
const GEM_FADE_SECONDS = 2;
/**
 * The lull's last seconds are counted down under the core, numbers only and faint, so the offers
 * don't arrive out of nowhere (Max, 2026-11-25: "just the numbers").
 */
const COUNTDOWN_SECONDS = 5;
/** How far below the core's middle the count sits (world px). */
const COUNTDOWN_BELOW = 22;
/** How often the minimap is redrawn, in seconds. */
const MAP_REFRESH = 0.1;
/** Draw scale for the oversized textures. Body sizes passed to setCircle are in texture pixels. */
const SPRITE_SCALE = 1 / TEX_SCALE;
const T = TEX_SCALE;
/** Shotgun reach (world px) and how far apart its outermost pellets fly (radians). */
const SHOTGUN_RANGE = 230;
const SHOTGUN_SPREAD = 0.75;
const SHOTGUN_SPEED = 620;
/** Embers shed sparks: about this many per enemy per second, and a burst when one dies. */
const FLECKS_PER_SECOND = 0.8;
const FLECKS_ON_KILL = 9;

/** The core leaves a faint trail while moving faster than this. */
const TRAIL_MIN_SPEED = 20;

/** Enemies vary in toughness around the current base health, by up to this factor either way. */
const TOUGHNESS_SPREAD: [number, number] = [0.75, 1.35];
/** Shading by toughness: the base red at this much health or less, darkest at HP_DARKEST and up. */
const HP_LIGHTEST = 2.5;
const HP_DARKEST = 16;
/** Multiplied over the red texture: white leaves it bright, this turns it a deep blood red. */
const DARKEST_TINT = 0x7a2a35;

/** Seconds an enemy hit by a pellet is shoved away from you instead of chasing. */
const KNOCKBACK_SECONDS = 0.22;
/** Shove speed at point blank and at the edge of the shotgun's reach; pellets landing together add up, to a cap. */
const KNOCKBACK_NEAR = 560;
const KNOCKBACK_FAR = 200;
const KNOCKBACK_MAX = 900;
/** Each pellet passes through this many enemies before stopping (on top of any pierce upgrades). */
const SHOTGUN_PIERCE = 1;
/**
 * A blast that connects: the background (not you, not the enemies) jolts a few pixels along
 * the blast and settles, and the world holds still for a moment. The camera itself stays put.
 */
const BLAST_KICK_MS = 110;
const BLAST_KICK_PX = 3;
const HIT_STOP_MS = 50;
/** Tutorial: how far from the player its one enemy appears. */
const TUTORIAL_DISTANCE = 260;
/** `?tutorial` in the URL: a tutorial-only sandbox. Each kill starts a fresh tutorial instead of the game. */
const TUTORIAL_ONLY = new URLSearchParams(window.location.search).has('tutorial');
// `?labels` in the URL turns the seeds' name plates on (and remembers it, like the pause-menu toggle).
if (new URLSearchParams(window.location.search).has('labels')) setLabels(true);
// `?dev` in the URL turns on developer extras for that visit only.
{
  const query = new URLSearchParams(window.location.search);
  setDev(query.has('dev') && query.get('dev') !== 'off');
}
/**
 * Developer extra, switched from the pause menu: an auto-loading shotgun from the first second.
 * Blasts per second and pellets per blast, with a shorter hit-stop so rapid fire doesn't stutter.
 */
const AUTO_SHOTGUN_RATE = 3;
const AUTO_SHOTGUN_PELLETS = 6;
const AUTO_HIT_STOP_MS = 18;
/** Sandbox: pause between the kill and the next tutorial (ms). */
const TUTORIAL_REPEAT_MS = 1200;
/** Skeptical seeds flee inside this radius, otherwise wander, drifting back past the leash. */
const SKEPTICAL_FLEE_RADIUS = 220;
const SKEPTICAL_FLEE_SPEED = 90;
const WANDER_SPEED = 35;
const WANDER_LEASH = 400;
/** Aggro tutorial enemy's chase speed, including one aggravated by being shot. */
const AGGRO_SPEED = 80;
/** Seed temperaments, equally likely for now. */
const TUTORIAL_MOODS = ['curious', 'skeptical', 'aggro'] as const;
/** When the first aggro seed is absorbed into the core, a brood of smaller seeds pops up, one of each temperament. */
const BROOD_DELAYS_MS = [350, 900, 1500];
const BROOD_DISTANCE: [number, number] = [110, 170];
const BROOD_SIZE = 0.7;
const BROOD_HP = 2;
const POP_MS = 260;
/**
 * Tutorial dead ends. Standing still (no moving, no shooting) this long irritates every seed:
 * they turn aggro and bump you (a shove, no damage) instead of sinking in. A few bumps end the
 * tutorial in bullet hell. Getting this far from every seed ends it in bullet heaven.
 */
const IDLE_IRRITATE_SECONDS = 25;
const IDLE_BUMPS_TO_END = 3;
const BUMP_SPEED = 380;
const BUMP_SECONDS = 0.18;
const BUMP_GAP_SECONDS = 0.6;
const RUN_AWAY_DISTANCE = 1100;
/** Temperament tells. Curious seeds bob toward you (drifting closer while far); skeptical ones flinch when you come near; aggro ones tremble. */
const CURIOUS_BOB = 22;
const CURIOUS_DRIFT = 8;
const CURIOUS_NEAR = 160;
const FLINCH_SPEED = 260;
const FLINCH_SECONDS = 0.15;
const FLINCH_SLACK = 50;
/**
 * A wary seed won't come near a core that moves, but it won't stay away from one that holds
 * still: after this long without moving, it creeps in, stop-start, and settles inside you.
 */
const WARY_TRUST_SECONDS = 0.8;
const WARY_CREEP_SPEED = 75;
/** Moving less than this in a frame counts as holding still. */
const STILL_EPSILON = 0.5;
const TREMBLE_DEG = 4;
/**
 * Some angry seeds come over curious first: they bob in to have a look, wondering aloud. Up close
 * they don't like what they find, swear, bolt, and keep their distance for a while, until their
 * anger brings them back.
 */
const NOSY_CHANCE = 0.5;
const NOSY_APPROACH = 30;
const NOSY_TURN = 60;
const NOSY_BOLT_SPEED = 300;
const NOSY_BOLT_SECONDS = 0.7;
const NOSY_SULK_SECONDS = 4;
const rollNosy = (mood: Mood) => mood === 'aggro' && Math.random() < NOSY_CHANCE;
/**
 * Orientation, before the player has ever done anything: gentle nudges at these idle seconds.
 * The control hint glows again, then the nearest seed gives a small pulse, then one quiet word.
 * They stop for good at the first input, and all come before the seeds get irritated.
 */
const NUDGE_SECONDS = [8, 16, 22];

/** How an enemy moves. Normal enemies chase; the tutorial enemy has a temperament, and turns aggro when shot. */
type Mood = 'chase' | (typeof TUTORIAL_MOODS)[number];

/**
 * Subtle tells for a tutorial enemy's temperament: a tint multiplied over the sprite and a
 * size relative to normal. Aggro is a little redder, skeptical (timid) a little smaller.
 */
/**
 * How each temperament burns. Curious: a warm, steady glow. Skeptical: small, banked coals
 * that barely spark. Aggro: flaring at full heat, a little bigger, throwing sparks. (Tints
 * multiply, so white is the brightest the ember gets.) `sparks` is per second.
 */
const MOOD_LOOK: Record<Mood, { tint: number; size: number; sparks: number }> = {
  chase: { tint: 0xffffff, size: 1, sparks: FLECKS_PER_SECOND },
  curious: { tint: 0xe6c8b8, size: 1, sparks: 0.6 },
  skeptical: { tint: 0x9a7a78, size: 0.85, sparks: 0.25 },
  aggro: { tint: 0xffffff, size: 1.08, sparks: 3 },
};
/** How long a change of temperament takes to show (ms). */
const MOOD_EASE_MS = 500;

/** Seconds a tutorial sprite has to stay inside you to be absorbed. */
const ABSORB_SECONDS = 1.5;
/** Absorbing an aggro sprite: how much you swell, and how red you turn (overlay opacity), at full anger. */
const ANGER_SWELL = 0.25;
const ANGER_RED = 0.55;
/** Bullet hell: enemies on screen fire a slow aimed shot every few seconds. */
const ENEMY_SHOT_SPEED = 170;
const ENEMY_SHOT_LIFE = 4;
const ENEMY_SHOT_GAP: [number, number] = [1.8, 3.6];

/**
 * What the core becomes from the tutorial, one point per seed:
 * hard (seeds killed), calm (curious or skeptical seeds let in), rage (aggro seeds let in).
 */
/** Hard: each point cuts damage taken by this fraction. */
const HARD_ARMOR = 0.12;
/** Hard: width (world px) of the dark edge per point, capped. */
const HARD_EDGE = 1.2;
const HARD_EDGE_MAX = 5;
/** Calm: each point is this chance for a hit to pass straight through, and fades the core this much. */
const CALM_DODGE = 0.12;
const CALM_FADE = 0.12;
const CALM_MIN_ALPHA = 0.45;
/** After a hit passes through, a short grace so contact isn't re-rolled every frame. */
const DODGE_GRACE = 0.3;
/** Rage: each point adds this much to your shot damage. */
const RAGE_DAMAGE = 0.15;
/** Trait points stop adding effect past this many. */
const TRAIT_CAP = 4;
/** Right-click uses the strongest trait: phase (calm), brace (hard) or burst (rage). */
const PHASE_SECONDS = 1.2;
const BRACE_SECONDS = 1.5;
const BRACE_DAMAGE = 0.2;
/**
 * Weapons. Every level makes your shots hit this much harder (on top of any cards), and your
 * bolts grow a little to show it. A bolt that lands without killing jolts its target back.
 */
const LEVEL_DAMAGE = 0.04;
const BOLT_GROWTH = 0.04;
const BOLT_GROWTH_MAX = 1.6;
const BOLT_JOLT = 110;
const BOLT_JOLT_SECONDS = 0.07;
/**
 * The flare: a slow knot of energy lobbed at your target. It bursts on the first enemy it
 * touches, or at the end of its reach: everything within FLARE_RADIUS takes this many times
 * your shot damage and is thrown outward.
 */
const FLARE_SPEED = 300;
const FLARE_RANGE = 420;
const FLARE_RADIUS = 80;
const FLARE_DAMAGE = 6;
const FLARE_ENERGY = 0.4;
/**
 * A flare's flash, kept easy on the eyes however strong the flare (Max, 2026-11-26, at level 24:
 * "i'm also blind"). The glow is never wider than FLASH_MAX_RADIUS (world px) nor brighter than
 * FLASH_ALPHA, and there is at most one every FLASH_GAP real seconds (under three a second, the
 * limit for flashing on screen). A flare bursting in between still gets its ring, sparks and wave.
 */
const FLASH_MAX_RADIUS = 150;
const FLASH_ALPHA = 0.5;
const FLASH_GAP = 0.4;
/** Developer extra: flares this often from the first second. */
const DEV_FLARE_EVERY = 2;
/**
 * A second wind. A new player (best run under RESCUE_BEST seconds, or none) whose health falls
 * to RESCUE_HEALTH of full in the first RESCUE_WINDOW seconds of a run is offered one of two
 * overpowered rescues, once: everything on screen destroyed, or RESCUE_SHIELD seconds in which
 * nothing can hurt them. Either one also gives back RESCUE_HEAL of their health.
 */
const RESCUE_WINDOW = 150;
const RESCUE_HEALTH = 0.3;
const RESCUE_BEST = 120;
const RESCUE_SHIELD = 30;
const RESCUE_HEAL = 0.5;
const RESCUES: { kind: 'clear' | 'shield'; name: string; desc: string; tip: string }[] = [
  {
    kind: 'clear',
    name: 'Clean Slate',
    desc: 'Everything on screen is gone',
    tip: 'Every enemy you can see is destroyed at once, and half your energy comes back. This is offered once.',
  },
  {
    kind: 'shield',
    name: 'Untouchable',
    desc: 'Nothing can hurt you for 30 seconds',
    tip: 'Nothing can hurt you for a while, and half your energy comes back. Use the time to gather and grow.',
  },
];
/** Rage's power: a tight blast. Everything this close takes this many times your shot damage. */
const BURST_RADIUS = 100;
const BURST_DAMAGE = 10;
/**
 * Energy. The core fires pieces of itself, so every volley and every blast spends a little
 * health. Firing alone can weaken you down to ENERGY_FLOOR of your health but no further. The
 * core shrinks a little as it empties. Kills sometimes leave a mote of energy that gives some back.
 */
const SHOT_ENERGY = 0.06;
const BLAST_ENERGY = 0.12;
const ENERGY_FLOOR = 0.15;
const ENERGY_MIN_SIZE = 0.8;
const MOTE_CHANCE = 0.07;
const MOTE_HEAL = 6;
const ABILITY_COOLDOWN = 6;
/** Seconds into a run before a power new to this visit gets its card: the room has begun to fade, and nothing has arrived yet. */
const POWER_INTRO_DELAY = 0.6;
/**
 * The powers are the core's own, so they grow with it. Each level past the first shortens the
 * cooldown by this factor, down to a floor, and each power grows as below, up to its cap.
 */
const ABILITY_COOLDOWN_SHRINK = 0.97;
const ABILITY_COOLDOWN_MIN = 3;
const BURST_RADIUS_PER_LEVEL = 4;
const BURST_RADIUS_MAX = 240;
/** Burst's damage gains this share of itself per level. */
const BURST_DAMAGE_PER_LEVEL = 0.1;
const BRACE_SECONDS_PER_LEVEL = 0.05;
const BRACE_SECONDS_MAX = 3;
/** What gets through a brace shrinks by this factor per level, down to the floor. */
const BRACE_DAMAGE_SHRINK = 0.98;
const BRACE_DAMAGE_MIN = 0.1;
/** While braced, anything that touches you is knocked away and takes this many times your shot damage. */
const BRACE_SHOVE_DAMAGE = 4;
/** A shoved enemy can't be shoved again for this long, so one touch is one knock. */
const BRACE_SHOVE_GAP = 0.3;
const PHASE_SECONDS_PER_LEVEL = 0.03;
const PHASE_SECONDS_MAX = 2.2;
const CHARM_RADIUS_PER_LEVEL = 4;
const CHARM_RADIUS_MAX = 400;

/** What the tutorial noticed about how it was played. */
interface TutorialNotes {
  startMood: Mood;
  /** Seconds into the tutorial of the first shot, or null if none. */
  firstShot: number | null;
  shots: number;
  shotWhileCalm: boolean;
  seconds: number;
  killed: number;
  absorbed: number;
}

/** What the minimap shows, relative to the core, in world units. */
export interface MapState {
  /** x, y and worth for every gem. */
  gems: number[];
  /** x and y for every mote of energy. */
  motes: number[];
  /** x and y for every enemy. */
  enemies: number[];
  /** The size of the patch of world on screen. */
  viewW: number;
  viewH: number;
  /** The core's colour right now. */
  colour: number;
}

export interface HudState {
  hp: number;
  maxHp: number;
  xp: number;
  xpNext: number;
  level: number;
  kills: number;
  elapsed: number;
  /**
   * Gem radar: when no gem is on screen, where the player sits in the view (0..1 across and
   * down) and the direction to the nearest gem. Null while a gem is visible, or there are none.
   */
  gemArrow: { px: number; py: number; angle: number } | null;
  /** Gems in hand: the shop's money. */
  gems: number;
  /** The HUD stays hidden during the tutorial. */
  tutorial: boolean;
  /** Which way orientation went. The count reads "kills" in bullet hell and "souls" otherwise. */
  hell: boolean;
  /** The right-click ability: which trait drives it and how recharged it is (1 = ready). Null without traits. */
  ability: { trait: Trait; charge: number } | null;
  /** Levels banked for the next big pause: a pip each by the experience strip. */
  banked: number;
}

/** What the shop screen shows. */
export interface ShopView {
  /** Gems in hand. */
  gems: number;
  /** The offers, priced; null where one has been bought. */
  offers: ((ShopItem & { price: number }) | null)[];
  /** What the next reroll costs. */
  reroll: number;
  /** The tint the gems in the world wear now, for the one beside the purse. */
  gemTint: number;
}

/** What the shop screen can ask for. `buy` and `reroll` return whether it happened. */
export interface ShopActions {
  buy(i: number): boolean;
  reroll(): boolean;
  next(): void;
}

/** A thought over a seed's or enemy's head, or the core's rare words. */
interface Thought {
  text: Phaser.GameObjects.Text;
  on: Sprite | null;
  left: number;
  shake: boolean;
  held: boolean;
  colour: string;
}

/** What orientation decided. Kept so the next run can start right after it. */
interface Outcome {
  mode: 'heaven' | 'hell';
  traits: Record<Trait, number>;
  lastTrait: Trait | null;
}

export class GameScene extends Phaser.Scene {
  /** Whether the player has ever moved or shot, in any run this visit. Nudges are only for someone who hasn't. */
  private static acted = false;
  private ui!: UIScene;
  private player!: Sprite;
  private enemies!: Phaser.Physics.Arcade.Group;
  private bullets!: Phaser.Physics.Arcade.Group;
  private gems!: Phaser.Physics.Arcade.Group;
  private motes!: Phaser.Physics.Arcade.Group;
  private flares!: Phaser.Physics.Arcade.Group;
  private flareCooldown = 0;
  /** Whether this run's second wind has been offered, and seconds of it left if they chose the shield. */
  private rescued = false;
  private shield = 0;
  private shieldFx!: Phaser.GameObjects.Graphics;
  private grid!: WaveGrid;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private readonly aimVec = new Phaser.Math.Vector2();
  private readonly moveVec = new Phaser.Math.Vector2();

  // Reset in create(): scene.restart() reuses this instance.
  private stats!: Stats;
  private hp = 0;
  private xp = 0;
  private level = 1;
  private kills = 0;
  /** Gems in hand, to spend in the shop. */
  private purse = 0;
  /** Shops opened this run, rerolls made in the current one, and its offers (null once bought). */
  private shops = 0;
  private rerolls = 0;
  private offers: (ShopItem | null)[] = [];
  private elapsed = 0;
  private fireCooldown = 0;
  private shotgunCooldown = 0;
  /** Counts shotgun blasts, so only the first pellet of each to connect triggers the shake and hit-stop. */
  private blastId = 0;
  private impactBlast = -1;
  /** Seconds left in a hit-stop: the world holds still. */
  private hitStop = 0;
  /** Seconds left in the background's jolt, and which way it goes. */
  private gridKick = 0;
  /** When the last flare flash went off (real seconds), so flashes never come too fast. */
  private flashAt = -1e9;
  private blastAngle = 0;
  private spawnTimer = 0;
  /** How much Siphon may still give back right now; it refills over time. */
  private leechBudget = 0;
  /** Seconds until the minimap is redrawn. */
  private mapTimer = 0;
  /** Whether the run is between waves. */
  private lulling = false;
  /** The lull's last seconds, counted under the core. */
  private countdown!: Phaser.GameObjects.Text;
  private invuln = 0;
  /** Levels banked for the next big pause, and when (run seconds) the first of them came. */
  private pendingLevels = 0;
  private bankedAt = 0;
  /**
   * The big pause under way, or null: the class it's in, real seconds since the boom, whether the bubble is
   * up, real seconds into its closing (-1 until then), and the world's speed now.
   */
  private thinking: { trait: Trait | null; t: number; open: boolean; closing: number; speed: number } | null = null;
  /** The last line the core thought, so the next differs. */
  private thinkLine = '';
  /** The boom's ring in the world: its class, colour, reach, age (world s), and how long since the think ended (-1 while it runs). */
  private boomRing: { trait: Trait | null; colour: number; reach: number; age: number; after: number } | null = null;
  private boomFx!: Phaser.GameObjects.Graphics;
  /** Phase's boom: 1 as the core goes ghostly, easing back to 0. */
  private ghostBeat = 0;
  /** True whenever play is halted: pause, a menu or card, or game over. (A big pause slows the world instead.) */
  private frozen = false;
  private paused = false;
  /** Zoom that keeps the visible world area constant across screens; auto zoom multiplies it. */
  private baseZoom = 1;
  private zoomFactor = ZOOM_CLOSE;
  /** The opening tutorial: black screen, one enemy, no auto-fire until it dies. */
  private tutorial = false;
  /** Decided by the tutorial: killing the sprite leads to bullet hell, absorbing it to bullet heaven. */
  private mode: 'heaven' | 'hell' = 'heaven';
  private notes!: TutorialNotes;
  /** 0..1: how much of an aggro sprite's anger you've absorbed. Shown as swelling and a red overlay. */
  private anger = 0;
  private angerOverlay!: Phaser.GameObjects.Image;
  private enemyBullets!: Phaser.Physics.Arcade.Group;
  private thoughts: Thought[] = [];
  private damageTexts: Phaser.GameObjects.Text[] = [];
  private face!: Face;
  /** 0..1: how far the core's colour and face have moved from plain white toward what it has become. */
  private steep = 0;
  private fear = BASE_FEAR;
  private coreColour = CORE_WHITE;
  /** How far along the seed being taken in is, this frame (the core closes its eyes). */
  private absorbing = 0;
  /** Whether the seeds have said "hey" during this idle spell. */
  private heyed = false;
  /** How long the core has held still, by where it is rather than what is pressed, and where it was last frame. */
  private stillFor = 0;
  private lastX = 0;
  private lastY = 0;
  /** Brood seeds scheduled to pop up but not out yet; the tutorial can't end while any are pending. */
  private pendingSeeds = 0;
  /** Tutorial: seconds standing idle, whether that has irritated the seeds, bumps taken, and the current bump. */
  private autoShotgun = false;
  private idleTime = 0;
  private nudges = 0;
  private outcome: Outcome | null = null;
  private powerFx!: Phaser.GameObjects.Graphics;
  /**
   * The soft blue ring round each charmed enemy: one image each, handed out afresh every frame.
   * Redrawing them as shapes every frame cost more than everything else together once phase
   * had packed a hundred or more round the core (Max, 2026-11-27: 34 fps).
   */
  private charmRings: Phaser.GameObjects.Image[] = [];
  private ringsShown = 0;
  /** The core's blue outline while anything is charmed, and the longest charm still running (0 for none). */
  private charmEdge!: Phaser.GameObjects.Graphics;
  private charmLeft = 0;
  /** 1 just after taking one in, easing to 0: the core's gulp. */
  private gulp = 0;
  private reticle!: Phaser.GameObjects.Graphics;
  private reticleAlpha = 0;
  private readonly reticleAt = new Phaser.Math.Vector2();
  private readonly aimSpot = new Phaser.Math.Vector2();
  /** The power's arc under the core, how long the running power lasts in all, and the arc's fade once ready. */
  private powerArc!: Phaser.GameObjects.Graphics;
  private powerFull = 1;
  private arcFade = 0;
  /** The arc's swell when the power is pressed too early (1 fresh, 0 gone), and when the core last said "not yet" (run seconds). */
  private arcNudge = 0;
  private notYetAt = -Infinity;
  /** When (run seconds) one of the crowd last spoke (CROWD_SAYS), and whether this brace's first knock-back will. */
  private crowdSaidAt = -Infinity;
  /** The heads-up about flashes is on screen. */
  private warning = false;
  private braceSays = false;
  /** When (run seconds) an enemy will say "you again..." on this run; null if it won't (or already has). */
  private youAgainAt: number | null = null;
  /** Stars behind the run instead of the grid (the pause menu's option), drawn each frame. */
  private stars!: Phaser.GameObjects.Graphics;
  private readonly starfield = new Starfield();
  private space = false;
  /** Bullet time: which kind is running, real seconds left, where, and the camera's extra zoom. */
  private bulletKind: BulletKind = 'blast';
  private bulletLeft = 0;
  private bulletAt = { x: 0, y: 0 };
  private bulletZoom = 1;
  /** The colour gems are now: green, or the core's class colour. */
  private gemColour = GEM_GREEN;
  private irritated = false;
  private bumps = 0;
  private bumpLeft = 0;
  private bumpGap = 0;
  private readonly bumpVec = new Phaser.Math.Vector2();
  private traits: Record<Trait, number> = { hard: 0, calm: 0, rage: 0 };
  /** Breaks ties for the strongest trait. */
  private lastTrait: Trait | null = null;
  private abilityCooldown = 0;
  private phaseLeft = 0;
  private braceLeft = 0;
  /** The cooldown the power started on when last used, for the button's charge. */
  private abilityCooldownFull = ABILITY_COOLDOWN;
  /** Last ability used, for test scripts and the dev readout. */
  lastAbility: 'phase' | 'brace' | 'burst' | null = null;
  private hardEdge!: Phaser.GameObjects.Graphics;
  private trail!: Phaser.GameObjects.Particles.ParticleEmitter;
  private flecks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private hadFocus = true;
  /** Same media query that shows #rotate in index.html. */
  private readonly rotatePrompt = window.matchMedia('(orientation: portrait) and (pointer: coarse)');

  constructor() {
    super('game');
  }

  /** `resume` starts the run right after orientation. (Phaser keeps a scene's old data unless a restart passes new data, so restarts always pass some.) */
  create(data?: { resume?: Outcome }) {
    const resume = data?.resume ?? null;
    this.stats = baseStats();
    this.hp = this.stats.maxHp;
    this.purse = this.shops = this.rerolls = 0;
    this.offers = [];
    this.xp = this.kills = this.elapsed = this.fireCooldown = this.shotgunCooldown = this.flareCooldown = this.invuln = this.pendingLevels = 0;
    this.blastId = this.hitStop = this.gridKick = 0;
    this.impactBlast = -1;
    this.level = 1;
    this.spawnTimer = 1;
    this.leechBudget = this.mapTimer = 0;
    this.lulling = false;
    lullHum(false);
    this.frozen = this.paused = false;
    // A new game opens with orientation, unless it picks up right after the last one.
    this.tutorial = !resume;
    this.mode = resume?.mode ?? 'heaven';
    this.outcome = resume;
    this.notes = { startMood: 'curious', firstShot: null, shots: 0, shotWhileCalm: false, seconds: 0, killed: 0, absorbed: 0 };
    this.pendingSeeds = 0;
    this.idleTime = this.nudges = this.bumps = this.bumpLeft = this.bumpGap = this.stillFor = 0;
    this.irritated = false;
    this.traits = resume ? { ...resume.traits } : { hard: 0, calm: 0, rage: 0 };
    this.lastTrait = resume?.lastTrait ?? null;
    this.lastAbility = null;
    if (resume) this.stats.damage *= 1 + RAGE_DAMAGE * this.trait('rage');
    this.steep = Math.min(1, STEEP_PER_POINT * (this.traits.hard + this.traits.calm + this.traits.rage));
    this.fear = BASE_FEAR;
    this.coreColour = CORE_WHITE;
    this.absorbing = 0;
    this.heyed = false;
    this.abilityCooldown = this.phaseLeft = this.braceLeft = 0;
    this.charmLeft = this.gulp = this.reticleAlpha = this.arcFade = this.arcNudge = 0;
    this.notYetAt = this.crowdSaidAt = -Infinity;
    this.braceSays = false;
    if (DEV_FRESH_BULLET && !bulletForgotten) {
      bulletForgotten = true;
      setBulletSeen(false);
    }
    this.gemColour = GEM_GREEN;
    this.youAgainAt = resume && Math.random() < YOU_AGAIN_CHANCE ? Phaser.Math.FloatBetween(YOU_AGAIN_FROM, YOU_AGAIN_TO) : null;
    setPauseMusic(false);
    setHum(true);
    this.physics.resume();
    this.time.paused = false;

    // Bent by explosives' waves where WebGL allows (see wavegrid.ts).
    this.grid = new WaveGrid(this, GRID_TILE, GRID_SIZE, GRID_COLOUR);
    this.setBackdrop(FIELD_COLOUR);
    this.stars = this.add.graphics().setDepth(-1);
    this.space = false;
    if (resume && starsOn()) this.setSpace(true);
    this.powerFx = this.add.graphics().setDepth(12);
    this.shieldFx = this.add.graphics().setDepth(12);
    this.boomFx = this.add.graphics().setDepth(12);
    this.thinking = this.boomRing = null;
    this.bankedAt = this.ghostBeat = 0;
    this.rescued = false;
    this.shield = 0;
    this.charmRings = [];
    this.ringsShown = 0;

    this.player = this.physics.add.sprite(START, START, 'player').setDepth(10).setScale(SPRITE_SCALE);
    this.player.setCircle(13 * T, 3 * T, 3 * T);
    this.angerOverlay = this.add.image(START, START, 'player').setTintFill(0xf43f5e).setDepth(11).setAlpha(0);
    this.trail = this.add.particles(0, 0, 'plasma', {
      follow: this.player,
      lifespan: 300,
      frequency: 40,
      scale: { start: 0.6 * SPRITE_SCALE, end: 0.1 * SPRITE_SCALE },
      alpha: { start: 0.35, end: 0 },
      blendMode: Phaser.BlendModes.ADD,
      emitting: false,
    }).setDepth(9);
    this.flecks = this.add.particles(0, 0, 'fleck', {
      lifespan: { min: 350, max: 750 },
      speed: { min: 8, max: 38 },
      angle: { min: 0, max: 360 },
      gravityY: -25,
      scale: { start: SPRITE_SCALE * 1.1, end: 0 },
      alpha: { start: 0.9, end: 0 },
      blendMode: Phaser.BlendModes.ADD,
      emitting: false,
    }).setDepth(4.5);
    this.setAnger(0);
    this.hardEdge = this.add.graphics().setDepth(12);
    this.charmEdge = this.add.graphics().setDepth(12);
    this.powerArc = this.add.graphics().setDepth(12);
    this.reticle = this.add.graphics().setDepth(5.5);
    this.face = new Face(this, 10.6);
    const small = { fontFamily: 'system-ui, sans-serif', resolution: pixelRatio() * 2 };
    this.thoughts = Array.from({ length: THOUGHT_POOL }, () => ({
      text: this.add.text(0, 0, '', { ...small, fontSize: '9px', color: '#cbd5e1' }).setOrigin(0.5, 1).setDepth(20).setVisible(false),
      on: null,
      left: 0,
      shake: false,
      held: false,
      colour: '#cbd5e1',
    }));
    this.countdown = this.add.text(0, 0, '', { ...small, fontSize: '11px', color: '#94a3b8' }).setOrigin(0.5, 0).setDepth(20).setVisible(false);
    this.damageTexts = Array.from({ length: DAMAGE_POOL }, () =>
      this.add
        .text(0, 0, '', { ...small, fontSize: '10px', fontStyle: 'bold', color: '#ffffff', stroke: '#0b1222', strokeThickness: 2 })
        .setOrigin(0.5, 1)
        .setDepth(21)
        .setVisible(false),
    );

    this.enemies = this.physics.add.group({ defaultKey: 'enemy', maxSize: 400 });
    this.bullets = this.physics.add.group({ defaultKey: 'bolt', maxSize: 300 });
    this.enemyBullets = this.physics.add.group({ defaultKey: 'enemy-shot', maxSize: 300 });
    this.gems = this.physics.add.group({ defaultKey: 'gem', maxSize: 600 });
    this.motes = this.physics.add.group({ defaultKey: 'mote', maxSize: 120 });
    this.flares = this.physics.add.group({ defaultKey: 'flare', maxSize: 24 });

    this.physics.add.collider(this.enemies, this.enemies, (a, b) => this.spreadCharm(a as Sprite, b as Sprite));
    // Every shot of yours passes through a charmed enemy, aimed or not (Max, 2026-11-26: "Yes, all shots"). So do flares.
    const uncharmed = (_s: unknown, e: unknown) => !(e as Sprite).getData('charmed');
    this.physics.add.overlap(this.bullets, this.enemies, (b, e) => this.onBulletHit(b as Sprite, e as Sprite), uncharmed);
    this.physics.add.overlap(this.player, this.enemies, (_p, e) => this.onPlayerTouch(e as Sprite));
    this.physics.add.overlap(this.player, this.enemyBullets, (_p, b) => this.onEnemyBullet(b as Sprite));
    this.physics.add.overlap(this.player, this.gems, (_p, g) => this.onGem(g as Sprite));
    this.physics.add.overlap(this.player, this.motes, (_p, m) => this.onMote(m as Sprite));
    this.physics.add.overlap(this.flares, this.enemies, (f) => this.burstFlare(f as Sprite), uncharmed);

    const cam = this.cameras.main;
    cam.setBackgroundColor('rgba(0,0,0,0)');
    cam.startFollow(this.player, true, 0.15, 0.15);
    this.endBulletTime();
    this.zoomFactor = this.tutorial ? ZOOM_CLOSE : ZOOM_QUIET;
    this.fitZoom();
    this.scale.on('resize', this.fitZoom, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.fitZoom, this));

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-ESC', this.togglePause, this);
    kb.on('keydown-P', this.togglePause, this);
    kb.on('keydown-SPACE', this.togglePause, this);
    // Not while initials are being typed on the score board: M is a letter there.
    kb.on('keydown-M', () => !this.ui.typing && this.ui.toggleSound());
    kb.on(`keydown-${POWER.key}`, () => this.useAbility());
    // Esc leaves fullscreen without the page ever seeing the key, so pause when fullscreen ends.
    const onFullscreen = () => {
      if (!document.fullscreenElement) this.pauseGame();
    };
    document.addEventListener('fullscreenchange', onFullscreen);
    this.events.once('shutdown', () => document.removeEventListener('fullscreenchange', onFullscreen));
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.rightButtonDown()) this.useAbility();
    });

    // Alt-tab or a hidden tab swallows keyup/touchend, which leaves inputs stuck down.
    // Blur events aren't delivered everywhere, so update() also polls document.hasFocus(),
    // and keys are cleared again on return in case the loss was missed entirely.
    this.hadFocus = document.hasFocus();
    this.game.events.on(Phaser.Core.Events.BLUR, this.onFocusLost, this);
    this.game.events.on(Phaser.Core.Events.HIDDEN, this.onFocusLost, this);
    this.game.events.on(Phaser.Core.Events.FOCUS, this.releaseKeys, this);
    this.events.once('shutdown', () => {
      this.game.events.off(Phaser.Core.Events.BLUR, this.onFocusLost, this);
      this.game.events.off(Phaser.Core.Events.HIDDEN, this.onFocusLost, this);
      this.game.events.off(Phaser.Core.Events.FOCUS, this.releaseKeys, this);
    });

    if (this.tutorial) this.spawnTutorialEnemy();

    this.scene.launch('ui');
    this.ui = this.scene.get('ui') as UIScene;
    this.ui.onPauseRequested = () => this.pauseGame();
    this.ui.onAbilityRequested = () => this.useAbility();
    this.ui.onDevShotgun = (on) => this.setAutoShotgun(on);
    this.ui.onDevFlare = (on) => this.setDevFlare(on);
    if (devFlareOn()) this.setDevFlare(true);
    this.autoShotgun = false;
    if (devShotgunOn()) this.setAutoShotgun(true);
  }

  private releaseKeys() {
    this.input.keyboard?.resetKeys();
  }

  private onFocusLost() {
    devLog('game: focus lost, pausing');
    this.releaseKeys();
    this.pauseGame();
  }

  /** Pauses on a focused -> unfocused transition only, so a page that never reports focus stays playable. */
  private pollFocus() {
    const focused = document.hasFocus();
    if (this.hadFocus && !focused) this.onFocusLost();
    this.hadFocus = focused;
  }

  /** Developer extra: hands over the flare, or takes it back. */
  private setDevFlare(on: boolean) {
    this.stats.flareEvery = on ? Math.min(this.stats.flareEvery || DEV_FLARE_EVERY, DEV_FLARE_EVERY) : 0;
  }

  /** Developer extra: hands over the auto shotgun, or takes it back (which also puts the shotgun back to none). */
  private setAutoShotgun(on: boolean) {
    this.autoShotgun = on;
    const base = baseStats();
    this.stats.shotgunPellets = on ? Math.max(this.stats.shotgunPellets, AUTO_SHOTGUN_PELLETS) : base.shotgunPellets;
    this.stats.shotgunRate = on ? Math.max(this.stats.shotgunRate, AUTO_SHOTGUN_RATE) : base.shotgunRate;
  }

  /** The colour behind everything. It is the canvas's own clear colour, so it costs nothing to draw. */
  private setBackdrop(colour: number) {
    this.game.config.backgroundColor.setTo((colour >> 16) & 0xff, (colour >> 8) & 0xff, colour & 0xff);
  }

  private togglePause() {
    if (this.paused) this.resumeGame();
    else this.pauseGame();
  }

  private pauseGame() {
    // A big pause is a pause already: its bubble stays up (and the world is barely moving).
    if (this.frozen || this.thinking) return;
    devLog('game: paused');
    this.frozen = this.paused = true;
    this.physics.pause();
    this.time.paused = true;
    setPauseMusic(true);
    this.ui.showPause(
      () => this.resumeGame(),
      () => this.scene.restart({}),
    );
  }

  private resumeGame() {
    if (!this.paused) return;
    this.ui.closeMenu();
    setPauseMusic(false);
    this.frozen = this.paused = false;
    this.physics.resume();
    this.time.paused = false;
  }

  update(_time: number, delta: number) {
    this.pollFocus();
    if (this.frozen) return;
    setDanger(1 - this.hp / this.stats.maxHp);
    if (this.hitStop > 0) {
      this.hitStop -= delta / 1000;
      if (this.hitStop > 0) return;
      this.physics.resume();
    }
    // The "turn your phone sideways" overlay covers the game; don't play on underneath it.
    if (this.rotatePrompt.matches) return this.pauseGame();
    // Once per device, before anything moves: the heads-up about flashes.
    if (!warned() && this.headsUp()) return;
    // Bullet time and the big pause run on real seconds; everything else on the world's, slowed while they last.
    const real = delta / 1000;
    const dt = real * (this.thinking ? this.thinkTime(real) : this.bulletTime(real));
    // The run clock (and so difficulty) starts after the tutorial.
    if (!this.tutorial) this.elapsed += dt;
    else this.notes.seconds += dt;
    if (!this.tutorial && this.elapsed >= POWER_INTRO_DELAY && this.introducePower()) return;
    if (!this.thinking && this.thinkDue()) this.startThink();

    // While the core thinks, nothing fires, arrives or moves on its own: the world just drifts.
    const held = this.thinking !== null;
    if (held) this.drift(dt);
    else this.movePlayer(dt);
    this.watchTutorial(dt);
    this.steerEnemies(dt);
    this.spinGems();
    this.drawBoom(dt);
    if (!held) {
      this.pullGems();
      this.updateZoom(dt);
      this.ageBullets(this.bullets, dt);
      this.ageBullets(this.enemyBullets, dt);
      this.ageFlares(dt);
      this.enemiesShoot(dt);
      this.fire(dt);
      this.fireShotgun(dt);
      this.fireFlare(dt);
    }
    this.drawReticle(dt);
    if (!held) {
      this.spawn(dt);
      this.waves(dt);
    }
    // Siphon's allowance refills steadily, up to one second's worth.
    const leechCap = this.stats.leech * LEECH_PER_SECOND;
    this.leechBudget = Math.min(leechCap, this.leechBudget + leechCap * dt);
    if (!this.tutorial && (this.mapTimer -= dt) <= 0) {
      this.mapTimer = MAP_REFRESH;
      this.ui.updateMap(this.mapState());
    }

    if (this.invuln > 0) this.invuln -= dt;
    this.abilityCooldown = Math.max(0, this.abilityCooldown - dt);
    this.phaseLeft = Math.max(0, this.phaseLeft - dt);
    this.braceLeft = Math.max(0, this.braceLeft - dt);
    this.shield = Math.max(0, this.shield - dt);
    const flicker = this.invuln > 0 && Math.floor(this.invuln * 12) % 2 ? 0.35 : 1;
    // Phase's boom: the core goes ghostly for a beat.
    this.ghostBeat = Math.max(0, this.ghostBeat - dt / GHOST_BEAT_SECONDS);
    const beat = 1 - (1 - GHOST_BEAT_ALPHA) * Math.sin((Math.PI / 2) * this.ghostBeat);
    this.player.setAlpha(this.ghostAlpha() * flicker * (this.phaseLeft > 0 ? 0.35 : 1) * beat);
    this.drawHardEdge();
    this.drawCharmEdge();
    this.drawPowerArc(dt);
    if (this.gulp > 0) {
      this.gulp = Math.max(0, this.gulp - dt / GULP_SECONDS);
      this.sizeCore();
    }
    this.updateCore(dt);
    this.shedFlecks(dt);
    this.angerOverlay.setPosition(this.player.x, this.player.y).setAlpha(ANGER_RED * this.anger * this.player.alpha);

    this.ui.updateHud(this.hudState());
    this.youAgain();
    this.updateThoughts(dt);
    this.followGrid(dt);
  }

  /** Recentres the tiled background on the view, snapped to whole tiles so the pattern doesn't shift. */
  private followGrid(dt = 0) {
    const v = this.cameras.main.worldView;
    const snap = (n: number) => Math.floor((n - GRID_SIZE / 2) / GRID_TILE) * GRID_TILE;
    this.gridKick = Math.max(0, this.gridKick - dt);
    // The blast's jolt: pushed along the blast, easing back to rest.
    const k = BLAST_KICK_PX * (this.gridKick / (BLAST_KICK_MS / 1000)) ** 2;
    const kx = Math.cos(this.blastAngle) * k;
    const ky = Math.sin(this.blastAngle) * k;
    this.grid.place(snap(v.centerX) + kx, snap(v.centerY) + ky, dt, this.cameras.main.zoom);
    this.drawStars(kx, ky);
  }

  /**
   * A seed or an enemy thinks something: a few small characters over its head for a moment.
   * With labels on, every thought shows. With them off, only the critical ones do: the ones
   * that tell you something has changed for you. `held` is a seed's standing thought, shown
   * steadily (labels on) and stepped aside for anything passing.
   */
  private think(e: Sprite, words: string, opts: { critical?: boolean; shake?: boolean; seconds?: number; held?: boolean } = {}) {
    if (!opts.critical && !labelsOn()) return;
    let t = this.thoughts.find((x) => x.on === e);
    if (t && !t.held && opts.held) return;
    t ??= this.thoughts.find((x) => !x.on);
    if (!t) return;
    t.on = e;
    t.left = opts.seconds ?? THOUGHT_SECONDS;
    t.shake = !!opts.shake;
    t.held = !!opts.held;
    t.text.setText(words).setVisible(true);
    const colour = opts.shake ? '#fda4af' : '#cbd5e1';
    if (t.colour !== colour) t.text.setColor((t.colour = colour));
  }

  /** On a run started with the death screen's "resume", once its moment comes: the nearest enemy close to the core knows it. Waits until one is close. */
  private youAgain() {
    if (this.youAgainAt === null || this.elapsed < this.youAgainAt || this.lulling) return;
    let near: Sprite | null = null;
    let best = YOU_AGAIN_NEAR * YOU_AGAIN_NEAR;
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      if (!e.active || e.getData('charmed')) continue;
      const d = Phaser.Math.Distance.Squared(e.x, e.y, this.player.x, this.player.y);
      if (d < best) {
        best = d;
        near = e;
      }
    }
    if (!near) return;
    this.youAgainAt = null;
    this.think(near, Phaser.Utils.Array.GetRandom([...YOU_AGAIN_WORDS]), { critical: true, seconds: YOU_AGAIN_SECONDS });
  }

  /** Sprites are reused: a new seed or enemy must not inherit the last one's thought. */
  private forget(e: Sprite) {
    const t = this.thoughts.find((x) => x.on === e);
    if (!t) return;
    t.on = null;
    t.text.setVisible(false);
  }

  /** Keeps each thought over its owner's head, shaking the angry ones, and fades it out. */
  private updateThoughts(dt: number) {
    if (this.tutorial && labelsOn()) {
      for (const obj of this.enemies.getChildren()) {
        const e = obj as Sprite;
        if (!e.active) continue;
        const mood = e.getData('mood') as Mood;
        // A nosy angry seed looks just as curious as a curious one, until it gets close.
        const angry = mood === 'aggro' && !e.getData('nosy');
        const words = angry ? THOUGHTS.angry : mood === 'skeptical' ? THOUGHTS.wary : THOUGHTS.curious;
        this.think(e, words, { held: true, shake: angry, seconds: 0.25 });
      }
    }
    for (const t of this.thoughts) {
      const e = t.on;
      if (!e) continue;
      t.left -= dt;
      if (t.left <= 0 || !e.active) {
        t.on = null;
        t.text.setVisible(false);
        continue;
      }
      const j = t.shake ? 0.7 : 0;
      // The core's words sit just over its edge (it grows); the others over their heads.
      const above = e === this.player ? this.coreEdge() + 4 : 17 * (e.scaleY / SPRITE_SCALE);
      t.text
        .setPosition(e.x + Phaser.Math.FloatBetween(-j, j), e.y - above + Phaser.Math.FloatBetween(-j, j))
        .setAngle(t.shake ? Phaser.Math.FloatBetween(-5, 5) : 0)
        .setAlpha(t.held ? 0.9 : Math.min(1, t.left / 0.3));
    }
  }

  /** The damage a shot did, floating up off the enemy and fading. Not shown during orientation. */
  private showDamage(e: Sprite, amount: number) {
    if (this.tutorial) return;
    const t = this.damageTexts.find((x) => !x.visible);
    if (!t) return;
    // Bigger hits run hotter and larger.
    const hot = Phaser.Math.Clamp((amount - 1) / 3, 0, 1);
    const low = lerpColor(0xfde68a, 0xf97316, hot);
    t.setText(String(Math.round(amount * DAMAGE_SHOWN_TIMES)))
      .setTint(0xffffff, 0xffffff, low, low)
      .setPosition(e.x + Phaser.Math.FloatBetween(-7, 7), e.y - 10)
      .setAngle(Phaser.Math.FloatBetween(-9, 9))
      .setScale(1 + 0.5 * hot)
      .setAlpha(1)
      .setVisible(true);
    this.tweens.add({ targets: t, y: t.y - DAMAGE_RISE, alpha: 0, duration: DAMAGE_SECONDS * 1000, ease: 'Cubic.Out', onComplete: () => t.setVisible(false) });
  }

  private fitZoom() {
    const { width, height } = this.scale;
    this.baseZoom = Math.sqrt((width * height) / VIEW_AREA);
    this.cameras.main.setZoom(this.baseZoom * this.zoomFactor);
  }

  private hudState(): HudState {
    return {
      hp: this.hp,
      maxHp: this.stats.maxHp,
      xp: this.xp,
      xpNext: this.xpToNext(),
      level: this.level,
      kills: this.kills,
      elapsed: this.elapsed,
      gemArrow: this.gemArrow(),
      gems: this.purse,
      tutorial: this.tutorial,
      hell: this.mode === 'hell',
      ability: this.abilityHud(),
      banked: this.pendingLevels,
    };
  }

  private gemArrow(): HudState['gemArrow'] {
    const view = this.cameras.main.worldView;
    let nearest: Sprite | undefined;
    let best = Infinity;
    for (const obj of this.gems.getChildren()) {
      const g = obj as Sprite;
      if (!g.active) continue;
      if (view.contains(g.x, g.y)) return null;
      const d = Phaser.Math.Distance.Squared(this.player.x, this.player.y, g.x, g.y);
      if (d < best) [best, nearest] = [d, g];
    }
    if (!nearest) return null;
    return {
      px: (this.player.x - view.x) / view.width,
      py: (this.player.y - view.y) / view.height,
      angle: Phaser.Math.Angle.Between(this.player.x, this.player.y, nearest.x, nearest.y),
    };
  }

  /** What the minimap shows: everything's place relative to the core, in world units. */
  private mapState(): MapState {
    const px = this.player.x, py = this.player.y;
    const gems: number[] = [], motes: number[] = [], enemies: number[] = [];
    for (const obj of this.gems.getChildren()) {
      const g = obj as Sprite;
      if (g.active) gems.push(g.x - px, g.y - py, g.getData('worth') ?? 1);
    }
    for (const obj of this.motes.getChildren()) {
      const m = obj as Sprite;
      if (m.active) motes.push(m.x - px, m.y - py);
    }
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      if (e.active) enemies.push(e.x - px, e.y - py);
    }
    const view = this.cameras.main.worldView;
    return { gems, motes, enemies, viewW: view.width, viewH: view.height, colour: this.coreColour };
  }

  private xpToNext() {
    if (this.level === 1) return FIRST_LEVEL_XP;
    return Math.floor(5 * Math.pow(this.level, 1.5));
  }

  private movePlayer(dt: number) {
    const k = this.keys;
    const kx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    const ky = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    const v = this.moveVec;
    if (kx || ky) v.set(kx, ky).normalize();
    else if (this.ui.sticks) v.copy(this.ui.sticks.move);
    else v.reset();
    this.bumpGap = Math.max(0, this.bumpGap - dt);
    if (this.bumpLeft > 0) {
      // Being bumped: the shove carries you, easing off.
      this.bumpLeft = Math.max(0, this.bumpLeft - dt);
      const k = this.bumpLeft / BUMP_SECONDS;
      this.player.setVelocity(this.bumpVec.x * k, this.bumpVec.y * k);
      return;
    }
    this.player.setVelocity(v.x * this.stats.speed, v.y * this.stats.speed);
  }

  /** One gentle nudge for a player who hasn't done anything yet. */
  private nudge(stage: number, seeds: Sprite[]) {
    if (stage === 0) return this.ui.nudgeHint();
    if (stage === 2) return this.ui.nudgeWord();
    // The nearest seed gives one small pulse, as if noticing you.
    const d = (e: Sprite) => Phaser.Math.Distance.Squared(e.x, e.y, this.player.x, this.player.y);
    const e = seeds.reduce((a, b) => (d(b) < d(a) ? b : a));
    this.tweens.add({ targets: e, scale: e.scaleX * 1.3, duration: 240, yoyo: true, ease: 'Sine.InOut' });
  }

  /** Tutorial: standing idle too long irritates the seeds; running far enough from all of them ends it. */
  private watchTutorial(dt: number) {
    if (!this.tutorial) return;
    const moved = Phaser.Math.Distance.Between(this.player.x, this.player.y, this.lastX, this.lastY) > STILL_EPSILON;
    this.lastX = this.player.x;
    this.lastY = this.player.y;
    this.stillFor = moved ? 0 : this.stillFor + dt;
    const seeds = this.enemies.getChildren().filter((o) => o.active) as Sprite[];
    if (!seeds.length) return;
    const moving = this.moveVec.lengthSq() > 0.01;
    if (moving) {
      GameScene.acted = true;
      this.heyed = false;
    }
    this.idleTime = moving ? 0 : this.idleTime + dt;
    const creeping = seeds.some((e) => e.getData('creeping'));
    if (!GameScene.acted && !creeping && this.nudges < NUDGE_SECONDS.length && this.idleTime >= NUDGE_SECONDS[this.nudges]) {
      this.nudge(this.nudges++, seeds);
    }
    if (this.idleTime >= IDLE_HEY_SECONDS && !this.heyed && !this.irritated) {
      this.heyed = true;
      for (const e of seeds) this.think(e, THOUGHTS.ignored, { critical: true });
    }
    if (this.idleTime >= IDLE_IRRITATE_SECONDS && !this.irritated) {
      this.irritated = true;
      for (const e of seeds) {
        e.setData({ irritated: true, nosy: false, sulk: 0 });
        this.think(e, THOUGHTS.fedUp, { critical: true, shake: true, seconds: 2 });
        if (e.getData('mood') === 'aggro') continue;
        e.setData('mood', 'aggro');
        this.showMood(e, true);
      }
    }
    const nearest = Math.min(...seeds.map((e) => Phaser.Math.Distance.Between(this.player.x, this.player.y, e.x, e.y)));
    if (nearest > RUN_AWAY_DISTANCE && this.pendingSeeds === 0) this.endTutorial('ran');
  }

  /** Manual aim (right stick or held mouse) wins; otherwise auto-aim at the nearest enemy in range. */
  private aimDirection(range: number): Vec | null {
    const at = this.aimTarget(range);
    if (!at) return null;
    return this.aimVec.set(at.x - this.player.x, at.y - this.player.y).normalize();
  }

  /** Where you are aiming: a point out along the right stick, the held mouse, or the enemy auto-aim picks. Null when not firing. */
  private aimTarget(range: number): Vec | null {
    const sticks = this.ui.sticks;
    if (sticks?.aiming && sticks.aim.lengthSq() > 0) {
      const a = this.aimVec.copy(sticks.aim).normalize();
      return this.aimSpot.set(this.player.x + a.x * RETICLE_STICK, this.player.y + a.y * RETICLE_STICK);
    }

    const p = this.input.activePointer;
    // Left button only, and not a press that began on a button (fullscreen, pause, the power).
    if (!p.wasTouch && p.leftButtonDown() && p.downTime !== this.ui.buttonPressAt) {
      const world = p.positionToCamera(this.cameras.main) as Vec;
      return this.aimSpot.set(world.x, world.y);
    }

    // No auto-aim during the tutorial (the first enemy is shot by hand) or in bullet hell (always by hand).
    if (this.tutorial || this.mode === 'hell') return null;
    // Never auto-fire at something the player can't see.
    const target = this.nearestEnemy(range, this.cameras.main.worldView);
    if (!target) return null;
    return this.aimSpot.set(target.x, target.y);
  }

  /** While you fire, a small turning reticle on what you are shooting at, so you never fire blind. Not in orientation. */
  private drawReticle(dt: number) {
    const g = this.reticle.clear();
    const at = this.tutorial ? null : this.aimTarget(this.stats.range);
    this.reticleAlpha += ((at ? 1 : 0) - this.reticleAlpha) * (1 - Math.exp(-RETICLE_FADE * dt));
    // It glides from target to target, but appears where it is needed.
    if (at) this.reticleAt.lerp(at, this.reticleAlpha < 0.1 ? 1 : 1 - Math.exp(-30 * dt));
    if (this.reticleAlpha < 0.02) return;
    const { x, y } = this.reticleAt;
    const a = 0.85 * this.reticleAlpha;
    g.lineStyle(1.5, 0xf8fafc, a).strokeCircle(x, y, RETICLE_R);
    const turn = this.time.now / 700;
    for (let i = 0; i < 4; i++) {
      const t = turn + (i * Math.PI) / 2;
      g.lineBetween(x + Math.cos(t) * (RETICLE_R - 4), y + Math.sin(t) * (RETICLE_R - 4), x + Math.cos(t) * (RETICLE_R + 4), y + Math.sin(t) * (RETICLE_R + 4));
    }
  }

  /**
   * Tutorial: eases the zoom toward framing the player and the nearest seed, or close in when there is
   * none. Main game: zooms out slowly as the swarm around the player thickens, and back in as it thins.
   */
  private updateZoom(dt: number) {
    if (!this.tutorial) {
      const near = PRESSURE_RADIUS * PRESSURE_RADIUS;
      let count = 0;
      for (const obj of this.enemies.getChildren()) {
        const e = obj as Sprite;
        if (e.active && Phaser.Math.Distance.Squared(e.x, e.y, this.player.x, this.player.y) < near) count++;
      }
      const target = Phaser.Math.Linear(ZOOM_QUIET, ZOOM_SWARM, Math.min(1, count / PRESSURE_FULL));
      this.zoomFactor += (target - this.zoomFactor) * (1 - Math.exp(-PRESSURE_ZOOM_RATE * dt));
      this.cameras.main.setZoom(this.baseZoom * this.zoomFactor * this.bulletZoom);
      return;
    }
    let target = ZOOM_CLOSE;
    const e = this.nearestEnemy(Infinity);
    if (e) {
      const { width, height } = this.scale;
      const dx = Math.abs(e.x - this.player.x) + ZOOM_MARGIN;
      const dy = Math.abs(e.y - this.player.y) + ZOOM_MARGIN;
      const fit = Math.min(width / 2 / (this.baseZoom * dx), height / 2 / (this.baseZoom * dy));
      target = Phaser.Math.Clamp(fit, ZOOM_FAR, ZOOM_CLOSE);
    }
    this.zoomFactor += (target - this.zoomFactor) * (1 - Math.exp(-ZOOM_RATE * dt));
    this.cameras.main.setZoom(this.baseZoom * this.zoomFactor);
  }

  /** Nearest active enemy within range, optionally only those inside `view`. */
  private nearestEnemy(range: number, view?: Phaser.Geom.Rectangle): Sprite | null {
    let best: Sprite | null = null;
    let bestD = range * range;
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      // Charmed enemies are never picked: no shot of yours hurts one (they pass through).
      if (!e.active || e.getData('charmed') || (view && !view.contains(e.x, e.y))) continue;
      const d = Phaser.Math.Distance.Squared(e.x, e.y, this.player.x, this.player.y);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  private fire(dt: number) {
    this.fireCooldown -= dt;
    if (this.fireCooldown > 0) return;
    const dir = this.aimDirection(this.stats.range);
    if (!dir) return;
    this.fireCooldown = 1 / this.stats.fireRate;
    if (this.tutorial) {
      this.idleTime = 0;
      GameScene.acted = true;
      this.notes.shots++;
      this.notes.firstShot ??= this.notes.seconds;
    }

    sfx.shoot();
    this.spend(SHOT_ENERGY);
    const n = this.stats.multishot;
    const base = dir.angle();
    for (let i = 0; i < n; i++) {
      const angle = base + (i - (n - 1) / 2) * 0.18;
      if (!this.shoot(angle, this.stats.bulletSpeed, this.stats.range / this.stats.bulletSpeed + 0.15, false)) break;
    }
  }

  /** The shotgun fires on its own cooldown, only at enemies within its short reach unless aimed by hand. */
  private fireShotgun(dt: number) {
    const n = this.stats.shotgunPellets;
    if (n === 0) return;
    this.shotgunCooldown -= dt;
    if (this.shotgunCooldown > 0) return;
    const dir = this.aimDirection(SHOTGUN_RANGE);
    if (!dir) return;
    this.shotgunCooldown = 1 / this.stats.shotgunRate;
    this.blastId++;

    sfx.shotgun();
    this.spend(BLAST_ENERGY);
    const base = dir.angle();
    this.blastAngle = base;
    for (let i = 0; i < n; i++) {
      // Evenly fanned, with a little jitter so blasts don't look stamped.
      const angle = base + (i / (n - 1) - 0.5) * SHOTGUN_SPREAD + Phaser.Math.FloatBetween(-0.04, 0.04);
      const speed = SHOTGUN_SPEED * Phaser.Math.FloatBetween(0.85, 1.1);
      if (!this.shoot(angle, speed, SHOTGUN_RANGE / speed, true)) break;
    }
  }

  /** Launches one pooled projectile. Returns false when the pool is exhausted. */
  private shoot(angle: number, speed: number, life: number, pellet: boolean) {
    const b = this.bullets.get() as Sprite | null;
    if (!b) return false;
    b.enableBody(true, this.player.x, this.player.y, true, true);
    // The sprite pivots on its glowing head, so the round body stays on the head whichever way it flies.
    b.setTexture(pellet ? 'spark' : 'bolt').setOrigin(22 / 32, 0.5).setRotation(angle).setBlendMode(Phaser.BlendModes.ADD);
    const grown = Math.min(BOLT_GROWTH_MAX, 1 + BOLT_GROWTH * (this.level - 1));
    b.setScale(SPRITE_SCALE * grown * (pellet ? 0.7 : 1)).setCircle(5 * T, 17 * T, 3 * T).setDepth(5);
    if (pellet) b.clearTint();
    else b.setTint(lerpColor(this.coreColour, 0xffffff, 0.3));
    this.physics.velocityFromRotation(angle, speed, (b.body as Phaser.Physics.Arcade.Body).velocity);
    // Reuse the pooled bullet's hit set rather than allocating one per shot.
    const hits = (b.getData('hits') as Set<Sprite> | undefined) ?? new Set<Sprite>();
    hits.clear();
    b.setData({ pierce: this.stats.pierce + (pellet ? SHOTGUN_PIERCE : 0), life, hits, pellet, blast: this.blastId });
    return true;
  }

  private ageBullets(group: Phaser.Physics.Arcade.Group, dt: number) {
    for (const obj of group.getChildren()) {
      const b = obj as Sprite;
      if (!b.active) continue;
      const life = b.getData('life') - dt;
      if (life <= 0) b.disableBody(true, true);
      else b.setData('life', life);
    }
  }

  /** Is the run between waves? */
  private inLull() {
    return !this.tutorial && this.elapsed % (WAVE_SECONDS + LULL_SECONDS) >= WAVE_SECONDS;
  }

  /** Between waves nothing new arrives, the ones out of sight drift off, and the hum rests. */
  private waves(dt: number) {
    const lull = this.inLull();
    if (lull !== this.lulling) {
      this.lulling = lull;
      lullHum(lull);
      // Each one gets its own moment to leave, so they thin out rather than vanish together.
      if (lull) for (const obj of this.enemies.getChildren()) (obj as Sprite).setData('leave', Math.random() * LULL_LEAVE_SECONDS);
      // The lull is over: the shop, before the next wave.
      else {
        this.countdown.setVisible(false);
        return this.openShop();
      }
    }
    if (!lull) return;
    // The gems still lying about fade over the lull's last seconds: get them while you can.
    const left = WAVE_SECONDS + LULL_SECONDS - (this.elapsed % (WAVE_SECONDS + LULL_SECONDS));
    if (left < GEM_FADE_SECONDS) for (const obj of this.gems.getChildren()) (obj as Sprite).setAlpha(left / GEM_FADE_SECONDS);
    // 5, 4, 3, 2, 1 under the core, each brightest as it appears and fading through its second.
    const counting = left <= COUNTDOWN_SECONDS;
    this.countdown.setVisible(counting);
    if (counting) {
      const n = Math.ceil(left);
      this.countdown.setText(String(n)).setPosition(this.player.x, this.player.y + COUNTDOWN_BELOW).setAlpha(0.3 + 0.5 * (left - (n - 1)));
    }
    const view = this.cameras.main.worldView;
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      if (!e.active || view.contains(e.x, e.y)) continue;
      const leave = (e.getData('leave') as number) - dt;
      e.setData('leave', leave);
      if (leave <= 0) e.disableBody(true, true);
    }
  }

  private spawn(dt: number) {
    if (this.tutorial || this.inLull()) return;
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = Math.max(0.15, 1.1 - this.elapsed * 0.006);
    const count = 1 + Math.floor(this.elapsed / 40);
    for (let i = 0; i < count; i++) this.spawnEnemy();
  }

  /** Spawns just outside the camera view, relative to the camera rather than fixed points. */
  private spawnEnemy() {
    const view = this.cameras.main.worldView;
    const r = Math.hypot(view.width, view.height) / 2 + 40;
    const a = Math.random() * Math.PI * 2;
    const x = view.centerX + Math.cos(a) * r;
    const y = view.centerY + Math.sin(a) * r;

    const e = this.enemies.get() as Sprite | null;
    if (!e) return;
    e.enableBody(true, x, y, true, true);
    this.forget(e);
    e.setTexture('enemy').setScale(SPRITE_SCALE).setCircle(12 * T, 4 * T, 4 * T).clearTint().setDepth(4).setCollideWorldBounds(false).setAlpha(1).setAngle(0);
    // Darker red means tougher.
    const hp = (3 + this.elapsed / 25) * Math.pow(TOUGHEN_RATE, this.elapsed / TOUGHEN_SECONDS) * Phaser.Math.FloatBetween(...TOUGHNESS_SPREAD);
    const tint = lerpColor(0xffffff, DARKEST_TINT, Phaser.Math.Clamp((hp - HP_LIGHTEST) / (HP_DARKEST - HP_LIGHTEST), 0, 1));
    this.restoreTint(e.setData('tint', tint));
    e.setData({
      mood: 'chase',
      tint,
      lost: 0,
      charmed: false,
      caught: 0,
      spreads: 0,
      phase: Math.random() * Math.PI * 2,
      absorb: 0,
      shootCd: Phaser.Math.FloatBetween(...ENEMY_SHOT_GAP),
      hp,
      speed: Math.min(170, Phaser.Math.Between(70, 100) + this.elapsed * 0.3),
      knock: 0,
      stun: 0,
      spin: 0,
    });
  }

  private steerEnemies(dt: number) {
    const shown = this.ringsShown;
    this.ringsShown = 0;
    this.charmLeft = 0;
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      if (!e.active) continue;
      if (this.stunned(e, dt)) continue;
      // While knocked back, keep the shove velocity instead of chasing.
      const knock = e.getData('knock') as number;
      const mood = e.getData('mood') as Mood;
      const nosy = mood === 'aggro' && e.getData('nosy');
      // A nosy one hides its temper while it looks you over.
      e.setAngle(mood === 'aggro' && !nosy ? Phaser.Math.FloatBetween(-TREMBLE_DEG, TREMBLE_DEG) : 0);
      if (knock > 0) e.setData('knock', knock - dt);
      else if (nosy) this.steerNosy(e);
      else if (mood === 'aggro' && e.getData('sulk') > 0) this.steerSulk(e, dt);
      else if (mood === 'curious') this.steerCurious(e);
      else if (mood === 'skeptical') {
        if (this.tutorial && this.stillFor >= WARY_TRUST_SECONDS) this.creepIn(e);
        else {
          e.setData('creeping', false);
          if (!this.flinch(e)) this.steerWander(e, dt, true);
        }
      } else this.steerChaser(e, dt, mood);
    }
    for (let i = this.ringsShown; i < shown; i++) this.charmRings[i].setVisible(false);
  }

  /**
   * Stunned by a big pause's boom: its push runs down, it doesn't chase, and it shows dimmed (phase's turn
   * slowly as they drift). The stun lasts through the think and STUN_AFTER after. Returns whether it's stunned.
   */
  private stunned(e: Sprite, dt: number) {
    const stun = (e.getData('stun') as number) || 0;
    if (stun <= 0) return false;
    const left = stun - dt;
    e.setData('stun', left);
    if (left <= 0) {
      e.setAlpha(1).setAngle(0);
      return false;
    }
    (e.body as Phaser.Physics.Arcade.Body).velocity.scale(Math.exp(-STUN_DRAG * dt));
    e.setAlpha(STUN_ALPHA);
    e.angle += ((e.getData('spin') as number) || 0) * dt;
    return true;
  }

  /** Comes straight at you, unless it has lost you: a charmed one drifts beside you, the others keep wandering the way they turned. */
  private steerChaser(e: Sprite, dt: number, mood: Mood) {
    const lost = (e.getData('lost') as number) - dt;
    if (lost + dt > 0) {
      e.setData('lost', lost);
      if (!e.getData('charmed')) return;
      // Once you've started taking one in, it's yours: the charm holds until it's in.
      if (lost <= 0 && (e.getData('absorb') as number) > 0) {
        e.setData('lost', 0.05);
        this.steerCharmed(e, 0.05);
        return;
      }
      if (lost <= 0) {
        // Coming to its senses, it recoils from you for a moment before it remembers what it was doing.
        this.uncharm(e);
        if ((e.getData('caught') as number) > 0) return;
        const away = Phaser.Math.Angle.Between(this.player.x, this.player.y, e.x, e.y);
        this.physics.velocityFromRotation(away, CHARM_RECOIL, (e.body as Phaser.Physics.Arcade.Body).velocity);
        e.setData('knock', CHARM_RECOIL_SECONDS);
        return;
      }
      this.steerCharmed(e, lost);
      return;
    }
    this.physics.moveToObject(e, this.player, e.getData('speed'));
    // An angry seed swears once, when it gets close.
    if (mood !== 'aggro' || e.getData('swore')) return;
    if (Phaser.Math.Distance.Squared(e.x, e.y, this.player.x, this.player.y) > ANGRY_CLOSE * ANGRY_CLOSE) return;
    e.setData('swore', true);
    this.think(e, THOUGHTS.angry, { critical: true, shake: true });
  }

  /**
   * A charmed enemy comes close and then keeps pace beside you, bobbing like a curious seed, blue
   * in a soft blue ring. In its last moments it blinks white. One being taken in is drawn into you.
   */
  private steerCharmed(e: Sprite, left: number) {
    const p = this.player;
    const body = e.body as Phaser.Physics.Arcade.Body;
    const taking = (e.getData('absorb') as number) > 0;
    this.charmLeft = Math.max(this.charmLeft, left);
    if (taking) {
      this.physics.moveToObject(e, p, Math.max(TAKE_PULL, this.stats.speed * 2));
    } else if ((e.getData('caught') as number) > 0) {
      // Caught it from another: it peels away from the horde, curving off to one side.
      const away = Phaser.Math.Angle.Between(p.x, p.y, e.x, e.y) + ((e.getData('phase') as number) > Math.PI ? 0.9 : -0.9);
      this.physics.velocityFromRotation(away, (e.getData('speed') as number) * 0.8, body.velocity);
    } else if (Phaser.Math.Distance.Between(e.x, e.y, p.x, p.y) > CHARM_KEEP) {
      this.physics.moveToObject(e, p, (e.getData('speed') as number) * 0.6);
    } else {
      const pv = (p.body as Phaser.Physics.Arcade.Body).velocity;
      const toward = Phaser.Math.Angle.Between(e.x, e.y, p.x, p.y);
      const bob = CURIOUS_BOB * Math.sin((this.time.now / 1000) * 2.6 + (e.getData('phase') as number));
      body.velocity.set(pv.x * 0.7 + Math.cos(toward) * bob, pv.y * 0.7 + Math.sin(toward) * bob);
    }
    if (!taking && charmBlink(left)) e.setTintFill(0xffffff);
    else e.clearTint();
    this.charmRing(e);
  }

  /** Puts the next free ring round a charmed enemy, at its size and as faded as it is. */
  private charmRing(e: Sprite) {
    let ring = this.charmRings[this.ringsShown];
    if (!ring) this.charmRings.push((ring = this.add.image(0, 0, 'charm-ring').setDepth(4.2).setTint(TRAIT_COLOURS.calm)));
    this.ringsShown++;
    ring.setPosition(e.x, e.y).setScale(e.scaleX).setAlpha(e.alpha).setVisible(true);
  }

  /** Two enemies bump: if one is charmed and has it to give, the other catches it. */
  private spreadCharm(a: Sprite, b: Sprite) {
    const from = a.getData('charmed') ? a : b.getData('charmed') ? b : null;
    if (!from) return;
    const to = from === a ? b : a;
    const left = from.getData('lost') as number;
    const spreads = from.getData('spreads') as number;
    if (to.getData('charmed') || to.getData('mood') !== 'chase' || spreads <= 0 || left < CHARM_MIN_LEFT) return;
    const step = (from.getData('caught') as number) + 1;
    from.setData('spreads', spreads - 1);
    to.setData({ lost: left, charmed: true, absorb: 0, caught: step, spreads: step < CHARM_STEPS ? CHARM_SPREADS : 0 });
    to.setTexture('enemy-charmed').clearTint();
    this.think(to, THOUGHTS.baffled);
  }

  /** The charm ends: it is an enemy again, an ember at its full size. */
  private uncharm(e: Sprite) {
    if ((e.getData('absorb') as number) > 0) e.setScale(e.getData('absorbScale') as number);
    e.setData({ charmed: false, absorb: 0 });
    e.setTexture('enemy').setAlpha(1);
    this.restoreTint(e);
  }

  /**
   * Touching a charmed enemy takes it in: it is drawn into your middle, shrinking as it goes, and
   * the core gulps. It gives its gem (dropped in your middle, so you pick it up at once), a little
   * energy and a point of experience.
   */
  private takeIn(e: Sprite) {
    if (this.frozen || !e.active) return;
    const was = e.getData('absorb') as number;
    if (was === 0) {
      sfx.absorbing();
      e.setData('absorbScale', e.scaleX);
    }
    // Touching is checked once per physics step (60 a second), not once per frame, so a fast screen doesn't slow it.
    const p = Math.min(1, was + 1 / this.physics.world.fps / CHARM_TAKE_SECONDS);
    e.setData('absorb', p)
      .setAlpha(1 - 0.5 * p)
      .setScale((e.getData('absorbScale') as number) * (1 - TAKE_SHRINK * p));
    this.absorbing = Math.max(this.absorbing, p);
    if (p < 1) return;
    e.disableBody(true, true);
    sfx.absorbedCalm();
    this.gulp = 1;
    this.kills++;
    this.heal(CHARM_HEAL);
    this.gainXp(1);
    this.dropGem(this.player.x, this.player.y);
  }

  /** Phasing: nearby enemies are charmed, farther ones lose you and wander off. They are themselves again a little after. */
  private loseEnemies() {
    const charmed: Sprite[] = [];
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      if (!e.active) continue;
      // One you've started taking in is yours: phasing again mustn't let it go. It used to drop the take
      // but not the shrink, so it came back hostile beside you at a third its size (Duncan, 2026-11-26).
      if ((e.getData('absorb') as number) > 0) continue;
      if (Phaser.Math.Distance.Between(e.x, e.y, this.player.x, this.player.y) < this.charmRadius()) {
        charmed.push(e);
        e.setData({ lost: CHARM_SECONDS + this.stats.charmLonger + Phaser.Math.FloatBetween(0, 0.6), charmed: true, absorb: 0, caught: 0, spreads: CHARM_SPREADS });
        e.setTexture('enemy-charmed').clearTint();
        this.think(e, THOUGHTS.baffled, { critical: true });
      } else {
        // One still charmed from before is itself again: no longer safe, so no longer blue (it used to stay
        // blue while it hurt you).
        if (e.getData('charmed')) this.uncharm(e);
        e.setData({ lost: this.phaseSeconds() + Phaser.Math.FloatBetween(1, 2.2), charmed: false });
        this.physics.velocityFromRotation(Math.random() * Math.PI * 2, (e.getData('speed') as number) * 0.4, (e.body as Phaser.Physics.Arcade.Body).velocity);
      }
    }
    if (charmed.length && this.crowdMay()) this.crowdSays(Phaser.Utils.Array.GetRandom(charmed), 'calm');
  }

  /** Whether the crowd may speak this time: about one use of a power in five, and not too soon after the last (see CROWD_SAYS). */
  private crowdMay() {
    return this.elapsed - this.crowdSaidAt >= CROWD_SAYS_QUIET && Math.random() < CROWD_SAYS_CHANCE;
  }

  private crowdSays(e: Sprite, trait: keyof typeof CROWD_SAYS) {
    this.crowdSaidAt = this.elapsed;
    this.think(e, CROWD_SAYS[trait], { critical: true, seconds: CROWD_SAYS_SECONDS });
  }

  /** Bobs toward and away from you, drifting closer while far off. */
  private steerCurious(e: Sprite) {
    const d = Phaser.Math.Distance.Between(e.x, e.y, this.player.x, this.player.y);
    const toward = Phaser.Math.Angle.Between(e.x, e.y, this.player.x, this.player.y);
    if (d < CURIOUS_CLOSER && !e.getData('noticed')) {
      e.setData('noticed', true);
      this.think(e, THOUGHTS.closer, { seconds: 2 });
    }
    const bob = CURIOUS_BOB * Math.sin((this.time.now / 1000) * 2.6 + (e.getData('phase') as number));
    this.physics.velocityFromRotation(toward, (d > CURIOUS_NEAR ? CURIOUS_DRIFT : 0) + bob, (e.body as Phaser.Physics.Arcade.Body).velocity);
  }

  /** An angry seed come over curious: it bobs in to look you over, wondering aloud. Close up, it doesn't like what it sees: it swears and bolts. */
  private steerNosy(e: Sprite) {
    const d = Phaser.Math.Distance.Between(e.x, e.y, this.player.x, this.player.y);
    const body = e.body as Phaser.Physics.Arcade.Body;
    if (d > NOSY_TURN) {
      if (d < CURIOUS_CLOSER && !e.getData('noticed')) {
        e.setData('noticed', true);
        this.think(e, THOUGHTS.closer, { seconds: 2 });
      }
      const toward = Phaser.Math.Angle.Between(e.x, e.y, this.player.x, this.player.y);
      const bob = CURIOUS_BOB * Math.sin((this.time.now / 1000) * 2.6 + (e.getData('phase') as number));
      this.physics.velocityFromRotation(toward, NOSY_APPROACH + bob, body.velocity);
      return;
    }
    e.setData({ nosy: false, sulk: NOSY_SULK_SECONDS, swore: true, knock: NOSY_BOLT_SECONDS, wander: 0 });
    const away = Phaser.Math.Angle.Between(this.player.x, this.player.y, e.x, e.y);
    this.physics.velocityFromRotation(away, NOSY_BOLT_SPEED, body.velocity);
    this.think(e, THOUGHTS.angry, { critical: true, shake: true });
    this.tweens.add({ targets: e, scaleX: e.scaleX * 0.8, duration: 70, yoyo: true, ease: 'Sine.Out' });
  }

  /** After bolting, it keeps its distance for a while (running if you come near), then its anger brings it back at you. */
  private steerSulk(e: Sprite, dt: number) {
    e.setData('sulk', (e.getData('sulk') as number) - dt);
    this.steerWander(e, dt, true);
  }

  /** A wary seed and a still core: it creeps in, stop-start, and settles inside you to be taken in. */
  private creepIn(e: Sprite) {
    if (!e.getData('creeping')) {
      e.setData('creeping', true);
      this.think(e, THOUGHTS.wary);
    }
    // Kept unstartled, so the first move you make while it is close sends it jerking away.
    e.setData('near', false);
    const d = Phaser.Math.Distance.Between(e.x, e.y, this.player.x, this.player.y);
    if (d < 3) return void e.setVelocity(0, 0);
    // Stop-start: it edges forward, almost stops, edges forward again.
    const hesitate = 0.35 + 0.65 * Math.max(0, Math.sin(this.time.now / 260 + (e.getData('phase') as number)));
    this.physics.moveToObject(e, this.player, Math.min(d * 4, WARY_CREEP_SPEED * hesitate));
  }

  /** The moment you come near, a skeptical seed jerks away and squashes. Returns true on that frame. */
  private flinch(e: Sprite) {
    const d = Phaser.Math.Distance.Between(e.x, e.y, this.player.x, this.player.y);
    const was = e.getData('near') as boolean;
    // It has to back well off before it can be startled again, or it would twitch at the edge.
    const near = d < SKEPTICAL_FLEE_RADIUS + (was ? FLINCH_SLACK : 0);
    e.setData('near', near);
    if (!near || was) return false;
    const away = Phaser.Math.Angle.Between(this.player.x, this.player.y, e.x, e.y);
    this.physics.velocityFromRotation(away, FLINCH_SPEED, (e.body as Phaser.Physics.Arcade.Body).velocity);
    e.setData({ knock: FLINCH_SECONDS, wander: 0 });
    this.think(e, THOUGHTS.flinch);
    this.tweens.add({ targets: e, scaleX: e.scaleX * 0.8, duration: 70, yoyo: true, ease: 'Sine.Out' });
    return true;
  }

  /** Ambles about, heading back toward the player if it strays too far. With `flee`, runs from the player when close. */
  private steerWander(e: Sprite, dt: number, flee: boolean) {
    const body = e.body as Phaser.Physics.Arcade.Body;
    const d = Phaser.Math.Distance.Between(e.x, e.y, this.player.x, this.player.y);
    if (flee && d < SKEPTICAL_FLEE_RADIUS) {
      const away = Phaser.Math.Angle.Between(this.player.x, this.player.y, e.x, e.y);
      this.physics.velocityFromRotation(away, SKEPTICAL_FLEE_SPEED, body.velocity);
      e.setData('wander', 0);
      return;
    }
    let t = (e.getData('wander') as number) - dt;
    if (t <= 0) {
      t = Phaser.Math.FloatBetween(1, 2);
      const heading =
        d > WANDER_LEASH
          ? Phaser.Math.Angle.Between(e.x, e.y, this.player.x, this.player.y) + Phaser.Math.FloatBetween(-0.6, 0.6)
          : Math.random() * Math.PI * 2;
      this.physics.velocityFromRotation(heading, WANDER_SPEED, body.velocity);
    }
    e.setData('wander', t);
  }

  /** Shows an enemy's temperament through its tint and size, eased in when `animate` is set. */
  private showMood(e: Sprite, animate: boolean) {
    const look = MOOD_LOOK[e.getData('mood') as Mood];
    const size = look.size * ((e.getData('baseSize') as number | undefined) ?? 1);
    const fromSize = e.scaleX / SPRITE_SCALE;
    const fromTint = (e.getData('tint') as number | undefined) ?? 0xffffff;
    const apply = (p: number) => {
      e.setScale(SPRITE_SCALE * Phaser.Math.Linear(fromSize, size, p));
      e.setData('tint', lerpColor(fromTint, look.tint, p));
      this.restoreTint(e);
    };
    if (!animate) return apply(1);
    this.tweens.addCounter({ from: 0, to: 1, duration: MOOD_EASE_MS, onUpdate: (tw) => apply(tw.getValue() ?? 1) });
  }

  /** Puts back the enemy's temperament tint (after a hit flash, for instance). */
  private restoreTint(e: Sprite) {
    const tint = (e.getData('tint') as number | undefined) ?? 0xffffff;
    if (tint === 0xffffff) e.clearTint();
    else e.setTint(tint);
  }

  /** The tutorial's first seed: on screen, with a random temperament. */
  private spawnTutorialEnemy() {
    const mood: Mood = Phaser.Utils.Array.GetRandom([...TUTORIAL_MOODS]);
    const a = Math.random() * Math.PI * 2;
    this.spawnSeed(mood, this.player.x + Math.cos(a) * TUTORIAL_DISTANCE, this.player.y + Math.sin(a) * TUTORIAL_DISTANCE, 0, rollNosy(mood));
    this.notes.startMood = mood;
  }

  /**
   * A tutorial seed. Generation 0 is the first seed; generation 1 is a smaller brood seed that pops in.
   * A `nosy` angry seed comes over curious first (see NOSY_CHANCE).
   */
  private spawnSeed(mood: Mood, x: number, y: number, gen: number, nosy = false) {
    const e = this.enemies.get() as Sprite | null;
    if (!e) return;
    e.enableBody(true, x, y, true, true);
    this.forget(e);
    e.setTexture('enemy').setScale(SPRITE_SCALE).setCircle(12 * T, 4 * T, 4 * T).clearTint().setDepth(4).setCollideWorldBounds(false).setAlpha(1);
    e.setData({
      mood, gen, baseSize: gen ? BROOD_SIZE : 1, hp: gen ? BROOD_HP : 3, speed: AGGRO_SPEED, knock: 0, wander: 0, absorb: 0, tint: 0xffffff,
      phase: Math.random() * Math.PI * 2, near: false, irritated: false, lost: 0, noticed: false, swore: false, creeping: false,
      nosy: mood === 'aggro' && nosy, sulk: 0,
    });
    this.showMood(e, false);
    if (!gen) return sfx.seed();
    sfx.pop();
    const size = e.scaleX;
    e.setScale(0);
    this.tweens.add({ targets: e, scale: size, duration: POP_MS, ease: 'Back.Out' });
  }

  /** The first aggro seed, absorbed: three smaller seeds pop up around the core one at a time, one of each temperament. */
  private spawnBrood() {
    const moods = Phaser.Utils.Array.Shuffle([...TUTORIAL_MOODS]);
    const start = Math.random() * Math.PI * 2;
    this.pendingSeeds += moods.length;
    moods.forEach((mood, i) => {
      this.time.delayedCall(BROOD_DELAYS_MS[i], () => {
        this.pendingSeeds--;
        if (!this.tutorial) return;
        const a = start + (i * Math.PI * 2) / moods.length + Phaser.Math.FloatBetween(-0.4, 0.4);
        const d = Phaser.Math.FloatBetween(...BROOD_DISTANCE);
        this.spawnSeed(mood, this.player.x + Math.cos(a) * d, this.player.y + Math.sin(a) * d, 1, rollNosy(mood));
      });
    });
  }

  /** The tutorial ends once every seed is killed or absorbed. Mostly killed: bullet hell; otherwise bullet heaven. */
  private checkTutorialDone() {
    if (!this.tutorial || this.pendingSeeds > 0) return;
    if (this.enemies.getChildren().some((o) => o.active)) return;
    this.endTutorial(this.notes.killed > this.notes.absorbed ? 'killed' : 'absorbed');
  }

  /**
   * The tutorial is over: the normal run begins, in the same ruled room. Killing or standing idle
   * leads to bullet hell; absorbing or running away, bullet heaven.
   */
  private endTutorial(outcome: 'killed' | 'absorbed' | 'idled' | 'ran' = 'absorbed') {
    const n = this.notes;
    const hell = outcome === 'killed' || outcome === 'idled';
    sfx.tutorialEnd(hell);
    // Idling ends as hard (you stood there and took it); running away, as calm.
    if (outcome === 'idled') this.gainTrait('hard');
    if (outcome === 'ran') this.gainTrait('calm');
    this.outcome = { mode: hell ? 'hell' : 'heaven', traits: { ...this.traits }, lastTrait: this.lastTrait };
    const readout = [
      `${outcome}: bullet ${hell ? 'hell' : 'heaven'}`,
      `was ${n.startMood}`,
      `first shot ${n.firstShot === null ? 'never' : n.firstShot.toFixed(1) + 's'}`,
      `${n.shots} shots`,
      `killed ${n.killed}, absorbed ${n.absorbed}`,
      `hard ${this.traits.hard}, calm ${this.traits.calm}, rage ${this.traits.rage}`,
      ...(n.shotWhileCalm ? ['shot it while calm'] : []),
      `${n.seconds.toFixed(1)}s`,
    ].join('   ·   ');
    this.ui.showDebug(readout);
    // Any seeds left (run from, or still bumping you) burn out.
    for (const e of this.enemies.getChildren().filter((o) => o.active) as Sprite[]) {
      this.flecks.explode(FLECKS_ON_KILL, e.x, e.y);
      e.disableBody(true, true);
    }
    if (TUTORIAL_ONLY) {
      this.time.delayedCall(TUTORIAL_REPEAT_MS, () => this.scene.restart({}));
      return;
    }
    this.tutorial = false;
    this.mode = hell ? 'hell' : 'heaven';
    this.stats.damage *= 1 + RAGE_DAMAGE * this.trait('rage');
    // The run goes on in the same measured room: the grid stays, unless the player chose stars.
    if (starsOn()) this.setSpace(true);
    this.spawnTimer = 1.5;
  }

  private onBulletHit(b: Sprite, e: Sprite) {
    if (!b.active || !e.active) return;
    const hits = b.getData('hits') as Set<Sprite>;
    if (hits.has(e)) return;
    hits.add(e);

    if (b.getData('pellet')) this.blastImpact(b.getData('blast'), e.x, e.y);
    if (!this.strike(e, this.shotDamage())) {
      if (b.getData('pellet')) this.shove(e);
      else if (!this.tutorial) this.jolt(e, b);
    }

    const pierce = b.getData('pierce');
    if (pierce <= 0) b.disableBody(true, true);
    else b.setData('pierce', pierce - 1);
  }

  /**
   * Hurts an enemy by `amount`, with everything that follows from that: the number floating up,
   * the kill and what it leaves behind, or the flash of a hit. Returns whether it died.
   */
  private strike(e: Sprite, amount: number) {
    const hp = e.getData('hp') - amount;
    e.setData('hp', hp);
    this.showDamage(e, amount);
    if (hp <= 0) {
      this.kills++;
      sfx.kill();
      this.dropGem(e.x, e.y);
      this.flecks.explode(FLECKS_ON_KILL, e.x, e.y);
      e.disableBody(true, true);
      if (this.tutorial) {
        this.notes.killed++;
        this.gainTrait('hard');
        this.checkTutorialDone();
      } else {
        if (this.stats.leech) {
          const back = Math.min(this.stats.leech, this.leechBudget);
          this.leechBudget -= back;
          this.heal(back);
        }
        if (Math.random() < MOTE_CHANCE) this.dropMote(e.x + 8, e.y - 6);
        // Experience comes straight from the kill; the gem it leaves is money for the shop.
        this.gainXp(1);
      }
      return true;
    }
    sfx.hit();
    // A hit breaks a charm at once. (Shots and flares pass charmed enemies by; the second wind's clear still hits them.)
    if (e.getData('charmed')) {
      this.uncharm(e);
      e.setData('lost', 0);
    }
    // Shooting a seed in orientation aggravates it. An angry one that was only looking, or keeping away, drops the act.
    const calm = e.getData('mood') !== 'aggro';
    if (this.tutorial && (calm || e.getData('nosy') || e.getData('sulk') > 0)) {
      if (calm) this.notes.shotWhileCalm = true;
      e.setData({ mood: 'aggro', swore: true, nosy: false, sulk: 0 });
      if (calm) this.showMood(e, true);
      // A startled "!", then it finds its words.
      this.think(e, THOUGHTS.shot, { critical: true, seconds: 0.7 });
      this.time.delayedCall(700, () => e.active && this.think(e, THOUGHTS.angry, { critical: true, shake: true }));
    }
    e.setTintFill(0xffffff);
    this.time.delayedCall(60, () => this.restoreTint(e));
    return false;
  }

  /** Lobs a flare at whatever you are aiming at (or the nearest enemy in reach), on its own slow rhythm. */
  private fireFlare(dt: number) {
    if (this.stats.flareEvery === 0) return;
    this.flareCooldown -= dt;
    if (this.flareCooldown > 0) return;
    const dir = this.aimDirection(FLARE_RANGE);
    if (!dir) return;
    const f = this.flares.get() as Sprite | null;
    if (!f) return;
    this.flareCooldown = this.stats.flareEvery;
    this.spend(FLARE_ENERGY);
    sfx.lob();
    f.enableBody(true, this.player.x, this.player.y, true, true);
    f.setScale(SPRITE_SCALE).setCircle(7 * T, 5 * T, 5 * T).setDepth(5).setBlendMode(Phaser.BlendModes.ADD).setTint(lerpColor(this.coreColour, 0xffffff, 0.3));
    this.physics.velocityFromRotation(dir.angle(), FLARE_SPEED, (f.body as Phaser.Physics.Arcade.Body).velocity);
    f.setData('life', FLARE_RANGE / FLARE_SPEED);
  }

  /** Flares pulse as they fly, and burst when they run out of reach. */
  private ageFlares(dt: number) {
    for (const obj of this.flares.getChildren()) {
      const f = obj as Sprite;
      if (!f.active) continue;
      const life = (f.getData('life') as number) - dt;
      if (life <= 0) this.burstFlare(f);
      else f.setData('life', life).setScale(SPRITE_SCALE * (1 + 0.12 * Math.sin(this.time.now / 60)));
    }
  }

  /**
   * A flare bursts: everything in reach is hit hard and thrown outward from the blast,
   * with a flash, a ring, a spray of sparks and a jolt of the background.
   */
  private burstFlare(f: Sprite) {
    if (!f.active) return;
    const { x, y } = f;
    f.disableBody(true, true);
    const reach = FLARE_RADIUS * Math.sqrt(this.stats.flarePower);
    const damage = this.shotDamage() * FLARE_DAMAGE * this.stats.flarePower;
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      // A flare's blast spares charmed enemies, as its flight does.
      if (!e.active || e.getData('charmed')) continue;
      const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
      if (d > reach) continue;
      if (this.strike(e, damage)) continue;
      const away = Phaser.Math.Angle.Between(x, y, e.x, e.y);
      this.physics.velocityFromRotation(away, Phaser.Math.Linear(KNOCKBACK_NEAR, KNOCKBACK_FAR, d / reach), (e.body as Phaser.Physics.Arcade.Body).velocity);
      e.setData('knock', KNOCKBACK_SECONDS);
    }
    sfx.boom();
    this.gridKick = BLAST_KICK_MS / 1000;
    this.ripple(x, y, 'flare');
    this.flecks.explode(16, x, y);
    const colour = lerpColor(this.coreColour, 0xffffff, 0.3);
    // A glow that swells a little past the blast's edge, up to a size and brightness that stay easy on the eyes.
    const now = this.game.loop.time / 1000;
    if (now - this.flashAt >= FLASH_GAP) {
      this.flashAt = now;
      const full = (2 * Math.min(reach * 1.4, FLASH_MAX_RADIUS)) / (24 * T);
      const flash = this.add.image(x, y, 'flare').setTint(colour).setDepth(6).setBlendMode(Phaser.BlendModes.ADD).setScale(full * 0.35).setAlpha(FLASH_ALPHA);
      this.tweens.add({ targets: flash, scale: full, alpha: 0, duration: 420, ease: 'Cubic.Out', onComplete: () => flash.destroy() });
    }
    // And a ring that marks its reach.
    const ring = this.add.circle(x, y, reach).setStrokeStyle(3, colour, 0.95).setDepth(6).setScale(0.25);
    this.tweens.add({ targets: ring, scale: 1, alpha: 0, duration: 360, ease: 'Cubic.Out', onComplete: () => ring.destroy() });
  }

  /** What one of your shots does right now: the stat, grown a little by every level. */
  private shotDamage() {
    // Spite: so much more for every tenth of energy missing.
    const hurt = 1 + this.stats.spite * 10 * (1 - this.hp / this.stats.maxHp);
    return this.stats.damage * (1 + LEVEL_DAMAGE * (this.level - 1)) * hurt;
  }

  /** A bolt that lands without killing knocks its target back a touch along the bolt's path. */
  private jolt(e: Sprite, b: Sprite) {
    const v = (b.body as Phaser.Physics.Arcade.Body).velocity;
    const len = v.length() || 1;
    (e.body as Phaser.Physics.Arcade.Body).velocity.set((v.x / len) * BOLT_JOLT, (v.y / len) * BOLT_JOLT);
    e.setData('knock', BOLT_JOLT_SECONDS);
  }

  /** Firing spends a little of the core's own energy. It can leave you weak, but it never kills. Orientation is free. */
  private spend(amount: number) {
    if (this.tutorial) return;
    this.hp = Math.min(this.hp, Math.max(this.stats.maxHp * ENERGY_FLOOR, this.hp - amount));
  }

  private heal(amount: number) {
    this.hp = Math.min(this.stats.maxHp, this.hp + amount);
  }

  private dropMote(x: number, y: number) {
    const m = this.motes.get() as Sprite | null;
    if (!m) return;
    m.enableBody(true, x, y, true, true);
    m.setScale(SPRITE_SCALE).setDepth(3).setBlendMode(Phaser.BlendModes.ADD);
  }

  private onMote(m: Sprite) {
    if (!m.active) return;
    m.disableBody(true, true);
    this.heal(MOTE_HEAL);
    sfx.heal();
    this.face.react('joy');
  }

  /**
   * Rage's power: everything close is thrown off you. A shockwave that hits every enemy in
   * reach hard and hurls it back (harder the closer it was), and snuffs out their shots.
   */
  private burst() {
    const p = this.player;
    const radius = this.burstRadius();
    const damage = this.shotDamage() * BURST_DAMAGE * (1 + BURST_DAMAGE_PER_LEVEL * (this.level - 1));
    const thrown: Sprite[] = [];
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      if (!e.active) continue;
      const d = Phaser.Math.Distance.Between(p.x, p.y, e.x, e.y);
      if (d > radius) continue;
      if (this.strike(e, damage)) continue;
      const away = Phaser.Math.Angle.Between(p.x, p.y, e.x, e.y);
      this.physics.velocityFromRotation(away, Phaser.Math.Linear(KNOCKBACK_MAX, KNOCKBACK_NEAR, d / radius), (e.body as Phaser.Physics.Arcade.Body).velocity);
      e.setData('knock', KNOCKBACK_SECONDS * 1.6);
      thrown.push(e);
    }
    if (thrown.length && this.crowdMay()) this.crowdSays(Phaser.Utils.Array.GetRandom(thrown), 'rage');
    for (const obj of this.enemyBullets.getChildren()) {
      const b = obj as Sprite;
      if (b.active && Phaser.Math.Distance.Between(p.x, p.y, b.x, b.y) <= radius) b.disableBody(true, true);
    }
    // The background jolts, as with a shotgun blast, and a wave in rage's red rolls out from you.
    this.gridKick = BLAST_KICK_MS / 1000;
    this.ripple(p.x, p.y, 'burst');
    const colour = TRAIT_COLOURS.rage;
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 340,
      ease: 'Cubic.Out',
      onUpdate: (tw) => {
        const k = tw.getValue() ?? 1;
        this.powerFx
          .clear()
          .fillStyle(colour, 0.3 * (1 - k))
          .fillCircle(p.x, p.y, radius * k)
          .lineStyle(5 * (1 - k) + 1, colour, 0.95 * (1 - k))
          .strokeCircle(p.x, p.y, radius * k);
      },
      onComplete: () => this.powerFx.clear(),
    });
  }

  /** Pushes an enemy straight away from you, harder the closer it is. Pellets from one blast stack, up to a cap. */
  private shove(e: Sprite) {
    const d = Phaser.Math.Distance.Between(this.player.x, this.player.y, e.x, e.y);
    const speed = Phaser.Math.Linear(KNOCKBACK_NEAR, KNOCKBACK_FAR, Phaser.Math.Clamp(d / SHOTGUN_RANGE, 0, 1));
    const away = Phaser.Math.Angle.Between(this.player.x, this.player.y, e.x, e.y);
    const v = (e.body as Phaser.Physics.Arcade.Body).velocity;
    const push = new Phaser.Math.Vector2().setToPolar(away, speed);
    // A fresh shove replaces the chase; a second pellet in the same shove adds to it.
    if ((e.getData('knock') as number) > 0) v.add(push).limit(KNOCKBACK_MAX);
    else v.copy(push);
    e.setData('knock', KNOCKBACK_SECONDS);
  }

  /** The first pellet of a blast to connect (at x, y): a background kick, a small wave and a brief hit-stop. */
  private blastImpact(blast: number, x: number, y: number) {
    if (blast === this.impactBlast) return;
    this.impactBlast = blast;
    this.gridKick = BLAST_KICK_MS / 1000;
    this.ripple(x, y, 'shot');
    this.followGrid();
    if (this.hitStop > 0) return;
    this.hitStop = (this.autoShotgun ? AUTO_HIT_STOP_MS : HIT_STOP_MS) / 1000;
    this.physics.pause();
  }

  /** In the tutorial a sprite inside you is slowly absorbed; afterwards, contact hurts. */
  private onPlayerTouch(e: Sprite) {
    if (!this.tutorial) {
      // A stunned one can't hurt you.
      if (((e.getData('stun') as number) || 0) > 0) return;
      if (e.getData('charmed')) return this.takeIn(e);
      if (this.braceLeft > 0) this.braceShove(e);
      this.onPlayerHit();
    } else if (e.getData('irritated')) this.bump(e);
    else this.absorb(e);
  }

  /** An irritated seed shoves you away (no damage) and bounces back. Enough bumps end the tutorial. */
  private bump(e: Sprite) {
    if (this.frozen || this.bumpGap > 0) return;
    const away = Phaser.Math.Angle.Between(e.x, e.y, this.player.x, this.player.y);
    this.bumpVec.setToPolar(away, BUMP_SPEED);
    this.bumpLeft = BUMP_SECONDS;
    this.bumpGap = BUMP_GAP_SECONDS;
    this.physics.velocityFromRotation(away + Math.PI, BUMP_SPEED / 2, (e.body as Phaser.Physics.Arcade.Body).velocity);
    e.setData('knock', BUMP_SECONDS);
    sfx.bump();
    if (++this.bumps >= IDLE_BUMPS_TO_END) this.endTutorial('idled');
  }

  /** Progresses absorbing a tutorial sprite while it's inside you. An angry one swells and reddens you. */
  private absorb(e: Sprite) {
    if (this.frozen || !e.active) return;
    const was = e.getData('absorb') as number;
    if (was === 0) sfx.absorbing();
    // Once per physics step, as in takeIn.
    const p = Math.min(1, was + 1 / this.physics.world.fps / ABSORB_SECONDS);
    e.setData('absorb', p).setAlpha(1 - 0.7 * p);
    this.absorbing = Math.max(this.absorbing, p);
    if (e.getData('mood') === 'aggro') this.setAnger(Math.max(this.anger, p));
    if (p < 1) return;
    e.disableBody(true, true);
    if (e.getData('mood') === 'aggro') sfx.absorbedAngry();
    else sfx.absorbedCalm();
    this.notes.absorbed++;
    this.gainTrait(e.getData('mood') === 'aggro' ? 'rage' : 'calm');
    if (e.getData('mood') === 'aggro' && e.getData('gen') === 0) this.spawnBrood();
    this.checkTutorialDone();
  }

  /** A trait's effective points, capped. */
  private trait(t: Trait) {
    return Math.min(TRAIT_CAP, this.traits[t]);
  }

  private gainTrait(t: Trait) {
    this.traits[t]++;
    this.lastTrait = t;
    this.steep = Math.min(1, this.steep + STEEP_PER_POINT);
  }

  /** Calm fades the core toward a ghost. */
  private ghostAlpha() {
    return Math.max(CALM_MIN_ALPHA, 1 - CALM_FADE * this.trait('calm'));
  }

  /** Sparks drift off the embers on screen, at a steady rate per enemy. */
  private shedFlecks(dt: number) {
    const view = this.cameras.main.worldView;
    const embers = (this.enemies.getChildren() as Sprite[]).filter((e) => e.active && !e.getData('charmed') && view.contains(e.x, e.y));
    if (!embers.length) return;
    for (const e of embers) {
      // Each ember's chance this frame comes from how its temperament burns.
      if (Math.random() >= MOOD_LOOK[e.getData('mood') as Mood].sparks * dt) continue;
      const a = Math.random() * Math.PI * 2;
      const r = 10 * (e.scaleX / SPRITE_SCALE);
      this.flecks.emitParticleAt(e.x + Math.cos(a) * r, e.y + Math.sin(a) * r, 1);
    }
  }

  /** The core's colour and face follow what it has done and what is happening to it. */
  private updateCore(dt: number) {
    const p = this.player;
    this.sizeCore();
    // The shield from a second wind: a pale gold ring, flickering through its last three seconds.
    this.shieldFx.clear();
    if (this.shield > 0 && (this.shield > 3 || Math.floor(this.shield * 6) % 2 === 0)) {
      const pulse = 0.65 + 0.25 * Math.sin(this.time.now / 180);
      const r = 19 * (p.scaleX / SPRITE_SCALE);
      this.shieldFx.fillStyle(0xfde68a, 0.1 * pulse).fillCircle(p.x, p.y, r).lineStyle(2, 0xfde68a, pulse).strokeCircle(p.x, p.y, r);
    }
    const total = this.traits.hard + this.traits.calm + this.traits.rage;
    // The colour and the look deepen slowly over a run.
    if (!this.tutorial && total > 0) this.steep = Math.min(1, this.steep + dt / STEEP_SECONDS);
    const share = (t: Trait) => (total ? this.traits[t] / total : 0);
    let colour = CORE_WHITE;
    if (total) {
      const mix = (shift: number) =>
        Math.round((['hard', 'calm', 'rage'] as const).reduce((sum, t) => sum + share(t) * ((CORE_COLOURS[t] >> shift) & 0xff), 0)) << shift;
      colour = lerpColor(CORE_WHITE, mix(16) | mix(8) | mix(0), this.steep * 0.92);
    }
    this.coreColour = colour;
    p.setTint(colour);

    // Who is crowding it, and what it is looking at: the nearest enemy, or else where it is going.
    let crowd = 0;
    let threat = 0;
    let best = LOOK_RADIUS * LOOK_RADIUS;
    let lx = 0;
    let ly = 0;
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      if (!e.active) continue;
      const d2 = Phaser.Math.Distance.Squared(e.x, e.y, p.x, p.y);
      if (d2 < CROWD_RADIUS * CROWD_RADIUS) crowd++;
      if (this.tutorial && e.getData('mood') === 'aggro' && !e.getData('nosy') && d2 < 220 * 220) threat = 1;
      if (d2 < best) {
        best = d2;
        lx = e.x - p.x;
        ly = e.y - p.y;
      }
    }
    const v = (p.body as Phaser.Physics.Arcade.Body).velocity;
    const moving = v.length() > TRAIL_MIN_SPEED;
    if (!lx && !ly && moving) {
      lx = v.x;
      ly = v.y;
    }
    const len = Math.hypot(lx, ly) || 1;
    // It starts a little scared, and settles into itself as it becomes something.
    const want = Phaser.Math.Clamp(
      BASE_FEAR * (1 - 0.6 * this.steep) +
        0.75 * (1 - this.hp / this.stats.maxHp) +
        0.45 * Math.min(1, crowd / CROWD_FULL) +
        0.3 * threat +
        0.3 * this.anger +
        (this.bumpLeft > 0 ? 0.4 : 0),
      0,
      1,
    );
    this.fear += (want - this.fear) * (1 - Math.exp(-dt * 2.5));
    this.face.update(dt, {
      x: p.x,
      y: p.y,
      size: p.scaleX / SPRITE_SCALE,
      // A faded core (calm, or mid-phase) keeps its face a little clearer than its body.
      alpha: Math.sqrt(p.alpha),
      colour,
      fear: this.fear,
      gentle: share('calm') * this.steep,
      dark: share('rage') * this.steep,
      stern: share('hard') * this.steep,
      // While it thinks, it looks up into its thought.
      lookX: this.thinking?.open ? 0 : lx / len,
      lookY: this.thinking?.open ? -1 : ly / len,
      shut: this.absorbing,
    });
    this.absorbing = 0;

    this.trail.emitting = moving;
    this.trail.setAlpha(p.alpha * 0.8);
    this.trail.setParticleTint(colour);
  }

  /** Hard: a dark steel edge around the core, thicker with each kill; bright while braced. */
  private drawHardEdge() {
    const g = this.hardEdge.clear();
    const hard = this.trait('hard');
    if (!hard) return;
    const width = Math.min(HARD_EDGE_MAX, HARD_EDGE * hard);
    const r = 15 * (this.player.scaleX / SPRITE_SCALE) + width / 2;
    g.lineStyle(width, this.braceLeft > 0 ? 0xe2e8f0 : 0x64748b, 0.9 * this.player.alpha).strokeCircle(this.player.x, this.player.y, r);
  }

  /** The core's radius out to the edge of its hard rim, if it has one. */
  private coreEdge() {
    const hard = this.trait('hard');
    return 15 * (this.player.scaleX / SPRITE_SCALE) + (hard ? Math.min(HARD_EDGE_MAX, HARD_EDGE * hard) : 0);
  }

  /** While anything is charmed, or you are phasing, the core wears a blue outline. It blinks as the last charm runs out. */
  private drawCharmEdge() {
    const g = this.charmEdge.clear();
    if (this.charmLeft <= 0 && this.phaseLeft <= 0) return;
    const blink = this.phaseLeft <= 0 && charmBlink(this.charmLeft);
    g.lineStyle(2.5, blink ? 0xffffff : TRAIT_COLOURS.calm, 0.95).strokeCircle(this.player.x, this.player.y, this.coreEdge() + 3);
  }

  /** The power's arc under the core: draining while it runs, filling while it recharges, then a moment full before it fades. */
  private drawPowerArc(dt: number) {
    const g = this.powerArc.clear();
    this.arcNudge = Math.max(0, this.arcNudge - dt / ARC_NUDGE_SECONDS);
    const t = this.tutorial ? null : this.strongestTrait();
    if (!t || this.ui.needsIntro(t)) return;
    const running = Math.max(this.phaseLeft, this.braceLeft);
    const charge = 1 - this.abilityCooldown / this.abilityCooldownFull;
    let fill = 1;
    let alpha = 1;
    if (running > 0) {
      fill = running / this.powerFull;
      this.arcFade = 1;
    } else if (charge < 1) {
      fill = charge;
      alpha = 0.7 + 0.3 * this.arcNudge;
      this.arcFade = 1;
    } else {
      this.arcFade = Math.max(0, this.arcFade - dt / ARC_FADE_SECONDS);
      if (this.arcFade <= 0) return;
      alpha = this.arcFade;
    }
    const colour = TRAIT_COLOURS[t];
    const { x, y } = this.player;
    const r = this.coreEdge() + ARC_GAP;
    // Angles run clockwise from the right, so straight down is half pi; the bar fills from left to right.
    const left = Math.PI / 2 + ARC_SPAN / 2;
    const width = 3 + 2 * this.arcNudge;
    g.lineStyle(width, colour, 0.2 * alpha).beginPath().arc(x, y, r, left, left - ARC_SPAN, true).strokePath();
    if (fill > 0) g.lineStyle(width, colour, 0.95 * alpha).beginPath().arc(x, y, r, left, left - ARC_SPAN * Math.min(1, fill), true).strokePath();
  }

  /** The strongest trait; ties go to the one gained most recently. None until the core has any. */
  private abilityHud(): HudState['ability'] {
    const trait = this.tutorial ? null : this.strongestTrait();
    return trait ? { trait, charge: 1 - this.abilityCooldown / this.abilityCooldownFull } : null;
  }

  private strongestTrait(): Trait | null {
    const best = Math.max(this.traits.hard, this.traits.calm, this.traits.rage);
    if (best === 0) return null;
    if (this.lastTrait && this.traits[this.lastTrait] === best) return this.lastTrait;
    return (['hard', 'calm', 'rage'] as const).find((t) => this.traits[t] === best) ?? null;
  }

  /** Right-click, after the tutorial: phase (calm), brace (hard) or a ring of shots (rage), then a cooldown. */
  /** How the powers grow with level. */
  private grown(perLevel: number) {
    return perLevel * (this.level - 1);
  }
  private cooldownSeconds() {
    return Math.max(ABILITY_COOLDOWN_MIN, ABILITY_COOLDOWN * Math.pow(ABILITY_COOLDOWN_SHRINK, this.level - 1));
  }
  private burstRadius() {
    return Math.min(BURST_RADIUS_MAX, BURST_RADIUS + this.grown(BURST_RADIUS_PER_LEVEL));
  }
  private braceSeconds() {
    return Math.min(BRACE_SECONDS_MAX, BRACE_SECONDS + this.grown(BRACE_SECONDS_PER_LEVEL));
  }
  /** The share of a hit that gets through a brace. */
  private braceLets() {
    return Math.max(BRACE_DAMAGE_MIN, BRACE_DAMAGE * Math.pow(BRACE_DAMAGE_SHRINK, this.level - 1));
  }
  private phaseSeconds() {
    return Math.min(PHASE_SECONDS_MAX, PHASE_SECONDS + this.grown(PHASE_SECONDS_PER_LEVEL));
  }
  private charmRadius() {
    return Math.min(CHARM_RADIUS_MAX, CHARM_RADIUS + this.grown(CHARM_RADIUS_PER_LEVEL));
  }

  /** Braced, the core is a wall: whatever touches it is knocked away hard and takes a knock of damage. */
  private braceShove(e: Sprite) {
    if (this.frozen || (e.getData('shoved') ?? -1) > this.elapsed) return;
    e.setData('shoved', this.elapsed + BRACE_SHOVE_GAP);
    if (this.strike(e, this.shotDamage() * BRACE_SHOVE_DAMAGE)) return;
    const away = Phaser.Math.Angle.Between(this.player.x, this.player.y, e.x, e.y);
    this.physics.velocityFromRotation(away, KNOCKBACK_MAX, (e.body as Phaser.Physics.Arcade.Body).velocity);
    e.setData('knock', KNOCKBACK_SECONDS * 1.6);
    sfx.bump();
    if (!this.braceSays) return;
    this.braceSays = false;
    this.crowdSays(e, 'hard');
  }

  /** The heads-up about flashes, holding the game until the player is ready (see HEADS_UP in UIScene). Returns whether it holds this frame. */
  private headsUp() {
    if (this.warning) return true;
    if (!this.ui.sys.isActive()) return true;
    this.warning = true;
    this.frozen = true;
    this.physics.pause();
    this.ui.showHeadsUp(() => {
      setWarned(true);
      this.warning = false;
      this.frozen = false;
      this.physics.resume();
    });
    return true;
  }

  /** A power new to this visit is explained on a card first, with the game held until the player is ready. Returns whether it did. */
  private introducePower() {
    const t = this.strongestTrait();
    if (!t || !this.ui.needsIntro(t)) return false;
    this.frozen = true;
    this.physics.pause();
    this.ui.introducePower(t, () => {
      this.frozen = false;
      this.physics.resume();
      this.ui.updateHud(this.hudState());
    });
    return true;
  }

  private useAbility() {
    if (this.tutorial || this.frozen || this.thinking) return;
    const t = this.strongestTrait();
    if (!t) return;
    if (this.abilityCooldown > 0) return this.notYet();
    this.abilityCooldown = this.abilityCooldownFull = this.cooldownSeconds();
    sfx.power(POWER_NAMES[t] as 'brace' | 'phase' | 'burst');
    if (t !== 'rage') this.powerRing(TRAIT_COLOURS[t]);
    if (labelsOn()) this.ui.floatWord(POWER_NAMES[t]);
    if (t === 'calm') {
      this.phaseLeft = this.powerFull = this.phaseSeconds();
      this.lastAbility = 'phase';
      this.loseEnemies();
      // A wave in its colour closes in on the core from the charm's reach (Max: "they definitely get one").
      this.grid.ripple(this.player.x, this.player.y, 'phase', { follow: this.player, from: this.charmRadius() });
    } else if (t === 'hard') {
      this.braceLeft = this.powerFull = this.braceSeconds();
      this.lastAbility = 'brace';
      // A wave in its colour holds still around the core while the brace lasts.
      this.grid.ripple(this.player.x, this.player.y, 'brace', { follow: this.player, life: this.braceLeft });
      this.braceSays = this.crowdMay();
    } else {
      this.burst();
      this.lastAbility = 'burst';
    }
  }

  /** The power pressed before it's ready: its arc swells for a moment, and now and then the core says so. */
  private notYet() {
    this.arcNudge = 1;
    if (Math.max(this.phaseLeft, this.braceLeft) > 0) return;
    if (this.elapsed - this.notYetAt < NOT_YET_QUIET || Math.random() >= NOT_YET_CHANCE) return;
    this.notYetAt = this.elapsed;
    this.think(this.player, CORE_SAYS.notYet, { critical: true });
  }

  /** Using a power: a ring in its colour swells out from the core and fades. */
  private powerRing(colour: number) {
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 480,
      ease: 'Cubic.Out',
      onUpdate: (tw) => {
        const p = tw.getValue() ?? 1;
        this.powerFx.clear().lineStyle(3 * (1 - p) + 1, colour, 0.85 * (1 - p)).strokeCircle(this.player.x, this.player.y, 18 + 80 * p);
      },
      onComplete: () => this.powerFx.clear(),
    });
  }

  private setAnger(a: number) {
    this.anger = a;
    this.sizeCore();
  }

  /** The core swells with the anger it is taking in, and shrinks a little as its energy runs down. */
  private sizeCore() {
    const energy = Phaser.Math.Clamp(this.hp / this.stats.maxHp, 0, 1);
    const gulp = this.gulp > 0 ? 1 + GULP_SWELL * Math.sin(Math.PI * (1 - this.gulp)) : 1;
    const scale = SPRITE_SCALE * (1 + ANGER_SWELL * this.anger) * (ENERGY_MIN_SIZE + (1 - ENERGY_MIN_SIZE) * energy) * gulp;
    this.player.setScale(scale);
    this.angerOverlay.setScale(scale);
  }

  /** Bullet hell only: each enemy on screen fires a slow shot at the player every few seconds. */
  private enemiesShoot(dt: number) {
    if (this.mode !== 'hell' || this.tutorial) return;
    const view = this.cameras.main.worldView;
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      if (!e.active) continue;
      let cd = (e.getData('shootCd') as number) - dt;
      if (cd <= 0 && (e.getData('lost') as number) <= 0 && !((e.getData('stun') as number) > 0) && view.contains(e.x, e.y)) {
        cd = Phaser.Math.FloatBetween(...ENEMY_SHOT_GAP);
        const b = this.enemyBullets.get() as Sprite | null;
        if (b) {
          b.enableBody(true, e.x, e.y, true, true);
          b.setScale(SPRITE_SCALE).setCircle(5 * T, 3 * T, 3 * T).setDepth(5);
          const angle = Phaser.Math.Angle.Between(e.x, e.y, this.player.x, this.player.y);
          this.physics.velocityFromRotation(angle, ENEMY_SHOT_SPEED, (b.body as Phaser.Physics.Arcade.Body).velocity);
          b.setData('life', ENEMY_SHOT_LIFE);
        }
      }
      e.setData('shootCd', cd);
    }
  }

  private onEnemyBullet(b: Sprite) {
    // Phasing: shots pass straight through.
    if (!b.active || this.frozen || this.phaseLeft > 0) return;
    b.disableBody(true, true);
    this.onPlayerHit();
  }

  /** What one hit takes, before armour: more the longer the run has gone on. */
  private hitDamage() {
    return CONTACT_DAMAGE * (1 + this.elapsed / HIT_GROWTH_SECONDS);
  }

  private onPlayerHit() {
    if (this.invuln > 0 || this.frozen || this.tutorial || this.phaseLeft > 0 || this.shield > 0) return;
    // Calm: some hits pass straight through.
    if (Math.random() < CALM_DODGE * this.trait('calm')) {
      this.invuln = DODGE_GRACE;
      return;
    }
    // Hard: hits do less damage, and much less while braced.
    const armor = (1 - HARD_ARMOR * this.trait('hard')) * this.stats.toughness;
    this.hp -= this.hitDamage() * armor * (this.braceLeft > 0 ? this.braceLets() : 1);
    this.invuln = INVULN_SECONDS;
    this.face.react('hit');
    this.cameras.main.shake(120, 0.006);
    if (this.shouldRescue()) {
      // Never let the hit that triggers it be the one that kills.
      this.hp = Math.max(this.hp, 1);
      return this.offerRescue();
    }
    if (this.hp <= 0) this.gameOver();
    else sfx.hurt();
  }

  /**
   * Someone new who is about to die early is offered a second wind, once a run: a choice of
   * two wildly strong rescues. "New" means their best run so far is short, or they have none.
   */
  private shouldRescue() {
    if (this.rescued || this.tutorial || this.elapsed > RESCUE_WINDOW) return false;
    if (this.hp > this.stats.maxHp * RESCUE_HEALTH) return false;
    const best = bestRun();
    return !best || best.time < RESCUE_BEST;
  }

  private offerRescue() {
    this.rescued = true;
    this.frozen = true;
    this.physics.pause();
    this.ui.updateHud(this.hudState());
    restHum(true);
    sfx.ready();
    this.ui.showCards('Second wind', RESCUES, (card) => {
      this.heal(this.stats.maxHp * RESCUE_HEAL);
      if (card.kind === 'clear') this.clearScreen();
      else this.shield = RESCUE_SHIELD;
      this.invuln = 1;
      this.face.react('joy');
      this.frozen = false;
      this.physics.resume();
      restHum(false);
    });
  }

  /** Everything on screen is destroyed, shots included, in one white flash. */
  private clearScreen() {
    const view = this.cameras.main.worldView;
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      if (e.active && view.contains(e.x, e.y)) this.strike(e, e.getData('hp') as number);
    }
    for (const obj of this.enemyBullets.getChildren()) (obj as Sprite).disableBody(true, true);
    this.cameras.main.flash(260, 255, 255, 255);
    // The biggest wave of all, out from you.
    this.ripple(this.player.x, this.player.y, 'clear');
    sfx.boom();
  }


  private dropGem(x: number, y: number) {
    const g = this.gems.get() as Sprite | null;
    if (!g) return this.mergeGem();
    g.enableBody(true, x, y, true, true);
    g.setScale(SPRITE_SCALE).setDepth(3).setAlpha(1).setBlendMode(Phaser.BlendModes.NORMAL).setTint(gemTint(this.gemColour)).setData({ worth: 1, born: this.elapsed });
  }

  /**
   * The ground is full: a new gem's worth goes into the oldest one out of sight instead (or, if
   * every gem is in sight, the nearest), which grows and brightens. Nothing is lost.
   */
  private mergeGem() {
    const view = this.cameras.main.worldView;
    let oldest: Sprite | undefined, nearest: Sprite | undefined;
    let born = Infinity, best = Infinity;
    for (const obj of this.gems.getChildren()) {
      const g = obj as Sprite;
      if (!g.active) continue;
      if (!view.contains(g.x, g.y)) {
        if (g.getData('born') < born) [born, oldest] = [g.getData('born'), g];
      } else {
        const d = Phaser.Math.Distance.Squared(this.player.x, this.player.y, g.x, g.y);
        if (d < best) [best, nearest] = [d, g];
      }
    }
    const into = oldest ?? nearest;
    if (!into) return;
    const worth = (into.getData('worth') as number) + 1;
    into.setData('worth', worth).setBlendMode(Phaser.BlendModes.ADD);
    into.setScale(SPRITE_SCALE * Math.min(GEM_MAX_GROWTH, 1 + Math.log2(worth) * 0.25));
  }

  /** Gems and motes of energy within reach fly to you. */
  /** Gems spin as they land, and wear the core's class colour (green until it has one). */
  private spinGems() {
    const t = this.tutorial ? null : this.strongestTrait();
    const colour = t ? TRAIT_COLOURS[t] : GEM_GREEN;
    const recolour = colour !== this.gemColour;
    this.gemColour = colour;
    for (const obj of this.gems.getChildren()) {
      const g = obj as Sprite;
      if (!g.active) continue;
      if (recolour) g.setTint(gemTint(colour));
      const age = this.elapsed - (g.getData('born') as number);
      if (age < GEM_SPIN_SECONDS) g.scaleX = g.scaleY * Math.abs(Math.cos((Math.PI * GEM_SPIN_TURNS * age) / GEM_SPIN_SECONDS));
      else if (g.scaleX !== g.scaleY) g.scaleX = g.scaleY;
    }
  }

  /**
   * Stars or the grid behind the run (Max, 2026-11-25: an option in the pause menu). Stars: the grid
   * goes, and black space with the star layers comes in, as before v0.26.0. Orientation keeps the grid.
   */
  setSpace(on: boolean) {
    this.space = on && !this.tutorial;
    this.grid.setHidden(this.space);
    this.setBackdrop(this.space ? 0x000000 : FIELD_COLOUR);
    this.drawStars();
  }

  /** The stars, when on: each layer wraps around the view, sliding by a fraction of the camera's travel; a blast jolts them too. */
  private drawStars(kx = 0, ky = 0) {
    const g = this.stars.clear();
    if (!this.space) return;
    const v = this.cameras.main.worldView;
    const wrap = (n: number) => ((n % STAR_SPAN) + STAR_SPAN) % STAR_SPAN;
    STAR_LAYERS.forEach((layer, i) => {
      g.fillStyle(layer.colour, layer.alpha);
      for (const s of this.starfield.spots[i]) {
        const x = v.centerX - STAR_SPAN / 2 + wrap(s.x - v.centerX * layer.drift) + kx;
        const y = v.centerY - STAR_SPAN / 2 + wrap(s.y - v.centerY * layer.drift) + ky;
        if (x > v.x - 2 && x < v.right + 2 && y > v.y - 2 && y < v.bottom + 2) g.fillRect(x, y, layer.size, layer.size);
      }
    });
  }

  /** A blast's wave through the grid, and its bullet time: the full one the first time this device sees one, then lighter. */
  private ripple(x: number, y: number, kind: RippleKind) {
    this.grid.ripple(x, y, kind);
    if (this.tutorial || this.space || !this.grid.waves) return;
    const bt: BulletKind = kind === 'shot' ? 'shot' : bulletSeen() ? 'blast' : 'first';
    if (this.bulletLeft > 0 && BULLET_RANK[bt] < BULLET_RANK[this.bulletKind]) return;
    if (bt === 'first') {
      setBulletSeen(true);
      // Its ring is at least as strong as rage's burst, so the wave shows well.
      const ring = this.grid.rings[this.grid.rings.length - 1];
      if (ring) ring.strength = Math.max(ring.strength, RIPPLES.burst.strength);
    }
    this.bulletKind = bt;
    this.bulletLeft = BULLET_TIMES[bt].seconds;
    this.bulletAt = { x, y };
  }

  /**
   * Runs bullet time on real seconds and returns how fast the world goes now (1 is normal). The
   * physics, timers and tweens slow on the same curve; the camera zooms in and leans toward the blast.
   */
  private bulletTime(real: number) {
    if (this.bulletLeft <= 0) return 1;
    this.bulletLeft = Math.max(0, this.bulletLeft - real);
    const p = BULLET_TIMES[this.bulletKind];
    // 1 through the slow part, easing to 0 over its last `ease` seconds.
    const k = Math.min(1, this.bulletLeft / p.ease);
    const ease = k * k * (3 - 2 * k);
    const speed = Phaser.Math.Linear(1, p.speed, ease);
    this.physics.world.timeScale = 1 / speed;
    this.time.timeScale = speed;
    this.tweens.timeScale = speed;
    this.bulletZoom = 1 + (p.zoom - 1) * ease;
    const lean = p.lean * ease;
    this.cameras.main.setFollowOffset((this.player.x - this.bulletAt.x) * lean, (this.player.y - this.bulletAt.y) * lean);
    return speed;
  }

  /** Back to normal speed and framing at once (a new run, or game over mid-way). */
  private endBulletTime() {
    this.bulletLeft = 0;
    this.bulletZoom = 1;
    this.physics.world.timeScale = 1;
    this.time.timeScale = 1;
    this.tweens.timeScale = 1;
    this.cameras.main.setFollowOffset(0, 0);
  }

  private pullGems() {
    const r = this.stats.magnet * (this.lulling ? LULL_MAGNET : 1);
    const reach = r * r;
    for (const obj of [...this.gems.getChildren(), ...this.motes.getChildren()]) {
      const g = obj as Sprite;
      if (!g.active) continue;
      if (Phaser.Math.Distance.Squared(g.x, g.y, this.player.x, this.player.y) < reach) {
        this.physics.moveToObject(g, this.player, 450);
      } else {
        g.setVelocity(0, 0);
      }
    }
  }

  /** A gem goes into the purse (and, with Mending Gems, gives a little energy back). */
  private onGem(g: Sprite) {
    if (!g.active) return;
    g.disableBody(true, true);
    sfx.gem();
    const worth = (g.getData('worth') as number) ?? 1;
    this.purse += worth;
    if (this.stats.gemHeal) this.heal(worth * this.stats.gemHeal);
  }

  /**
   * The shop, when a wave's lull ends. The game holds. Gems left on the ground are gone (Purse
   * keeps a share of their worth), and four offers wait, leaning toward what the core has become.
   */
  private openShop() {
    let left = 0;
    for (const obj of this.gems.getChildren()) {
      const g = obj as Sprite;
      if (!g.active) continue;
      left += (g.getData('worth') as number) ?? 1;
      g.disableBody(true, true);
    }
    this.purse += Math.floor(left * this.stats.keepGems);
    // Their shots in the air are gone too.
    for (const obj of this.enemyBullets.getChildren()) (obj as Sprite).disableBody(true, true);
    this.shops++;
    this.rerolls = 0;
    this.offers = rollShop(SHOP_OFFERS, this.stats, this.strongestTrait());
    this.frozen = true;
    this.physics.pause();
    restHum(true);
    this.ui.updateHud(this.hudState());
    this.ui.showShop(() => this.shopView(), {
      buy: (i) => this.buy(i),
      reroll: () => this.reroll(),
      next: () => this.closeShop(),
    });
  }

  private shopView(): ShopView {
    return {
      gems: this.purse,
      offers: this.offers.map((o) => o && { ...o, price: priceOf(o, this.shops) }),
      reroll: rerollPrice(this.shops, this.rerolls),
      gemTint: gemTint(this.gemColour),
    };
  }

  private buy(i: number) {
    const item = this.offers[i];
    if (!item || this.purse < priceOf(item, this.shops)) return false;
    this.purse -= priceOf(item, this.shops);
    item.apply(this.stats, { heal: (n) => this.heal(n) });
    this.offers[i] = null;
    this.face.react('joy');
    // All bought: four new ones, free, rolled as a new shop's (not a reroll, so its price stays) (Max, 2026-12-03).
    if (this.offers.every((o) => !o)) this.offers = rollShop(SHOP_OFFERS, this.stats, this.strongestTrait());
    return true;
  }

  private reroll() {
    const price = rerollPrice(this.shops, this.rerolls);
    if (this.purse < price) return false;
    this.purse -= price;
    this.rerolls++;
    this.offers = rollShop(SHOP_OFFERS, this.stats, this.strongestTrait());
    return true;
  }

  /** "next wave": the game goes on where it stopped, with a moment's grace. */
  private closeShop() {
    this.frozen = false;
    this.physics.resume();
    restHum(false);
    this.invuln = Math.max(this.invuln, GRACE_SECONDS);
  }

  /** Experience in; each level it fills is banked (with its chime) for the next big pause. The powers grow at once. */
  private gainXp(n: number) {
    this.xp += n;
    let gained = false;
    while (this.xp >= this.xpToNext()) {
      this.xp -= this.xpToNext();
      this.level++;
      if (this.pendingLevels === 0) this.bankedAt = this.elapsed;
      this.pendingLevels++;
      gained = true;
    }
    if (!gained) return;
    sfx.levelUp();
    this.face.react('joy');
  }

  /** Whether a big pause should start now (see THINK_BANK): levels banked, enough of them or long enough, and nothing else holding or bending time. */
  private thinkDue() {
    if (this.tutorial || this.pendingLevels === 0 || this.hp <= 0) return false;
    if (this.pendingLevels < THINK_BANK && this.elapsed - this.bankedAt < THINK_WAIT) return false;
    return this.phaseLeft <= 0 && this.braceLeft <= 0 && this.bulletLeft <= 0 && this.hitStop <= 0;
  }

  /** The big pause begins: physics holds (the world drifts by hand), the boom goes off, and the camera eases to put the core low. */
  private startThink() {
    const trait = this.strongestTrait();
    this.thinking = { trait, t: 0, open: false, closing: -1, speed: 1 };
    devLog(`game: big pause (${trait ?? 'no class'}, ${this.pendingLevels} banked)`);
    this.physics.pause();
    this.boom(trait);
    // The camera centres on the core less this offset: centred above it, so the core sits low.
    this.cameras.main.setFollowOffset(0, this.cameras.main.worldView.height * THINK_LOW);
    restHum(true);
  }

  /**
   * The boom out of the core: every enemy not charmed is pushed away and stunned, with no damage, and every
   * enemy shot is gone. Each class's in its own way (see BOOMS), with its ring, its wave through the grid in
   * its colour, its sound, and at most one glow at the core inside the flash limits.
   */
  private boom(trait: Trait | null) {
    const p = this.player;
    const kind = trait ?? 'hard';
    const spec = BOOMS[kind];
    const colour = trait ? TRAIT_COLOURS[trait] : CORE_WHITE;
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      if (!e.active || e.getData('charmed')) continue;
      const d = Phaser.Math.Distance.Between(p.x, p.y, e.x, e.y);
      let reach = Phaser.Math.Linear(spec.near, spec.far, Math.min(1, d / BOOM_REACH));
      // Brace's wall: nothing is left inside it.
      if (kind === 'hard') reach = Math.max(reach, spec.ring + 40 - d);
      const away = d > 0.5 ? Phaser.Math.Angle.Between(p.x, p.y, e.x, e.y) : Math.random() * Math.PI * 2;
      // With the stun's drag, a push of reach x drag comes to rest about `reach` further out.
      this.physics.velocityFromRotation(away, reach * STUN_DRAG, (e.body as Phaser.Physics.Arcade.Body).velocity);
      e.setData({ stun: Infinity, knock: 0, spin: kind === 'calm' ? Phaser.Math.FloatBetween(-1, 1) * STUN_SPIN : 0 });
    }
    for (const obj of this.enemyBullets.getChildren()) {
      const b = obj as Sprite;
      if (!b.active) continue;
      if (kind !== 'calm') {
        b.disableBody(true, true);
        continue;
      }
      // Phase's fade rather than pop.
      b.disableBody(false, false);
      this.tweens.add({ targets: b, alpha: 0, duration: 320, onComplete: () => b.disableBody(true, true).setAlpha(1) });
    }
    this.grid.ripple(p.x, p.y, kind === 'calm' ? 'thinkCalm' : kind === 'rage' ? 'thinkRage' : 'thinkHard');
    if (kind === 'calm') {
      this.ghostBeat = 1;
      sfx.power('phase');
    } else {
      this.gridKick = BLAST_KICK_MS / 1000;
      sfx.boom();
      sfx.power(kind === 'rage' ? 'burst' : 'brace');
      if (kind === 'rage') this.cameras.main.shake(220, 0.005);
    }
    this.boomRing = { trait, colour, reach: spec.ring, age: 0, after: -1 };
    this.boomGlow(colour, kind === 'calm' ? FLASH_ALPHA * 0.6 : FLASH_ALPHA);
  }

  /** One soft glow at the core as it booms, no wider than FLASH_MAX_RADIUS nor brighter than FLASH_ALPHA, sharing the flares' gap. */
  private boomGlow(colour: number, alpha: number) {
    const now = this.game.loop.time / 1000;
    if (now - this.flashAt < FLASH_GAP) return;
    this.flashAt = now;
    const full = (2 * FLASH_MAX_RADIUS) / (24 * T);
    const glow = this.add.image(this.player.x, this.player.y, 'flare').setTint(colour).setDepth(6).setBlendMode(Phaser.BlendModes.ADD).setScale(full * 0.3).setAlpha(alpha);
    this.tweens.add({ targets: glow, scale: full, alpha: 0, duration: 420, ease: 'Cubic.Out', onComplete: () => glow.destroy() });
  }

  /**
   * The boom's ring, drawn each frame on world time (so it hangs in the slowed air). Brace's runs out to its reach
   * and stands there, swaying a little, until the think ends, then fades. Phase's rolls out thin and soft; rage's fast and hard.
   */
  private drawBoom(dt: number) {
    const g = this.boomFx.clear();
    const r = this.boomRing;
    if (!r) return;
    r.age += dt;
    if (!this.thinking && r.after < 0) r.after = 0;
    else if (r.after >= 0) r.after += dt;
    const p = this.player;
    const kind = r.trait ?? 'hard';
    const k = Math.min(1, r.age / BOOM_RING_SECONDS[kind]);
    const out = 1 - (1 - k) * (1 - k) * (1 - k);
    if (kind === 'hard') {
      const fade = r.after < 0 ? 1 : 1 - r.after / WALL_FADE;
      if (fade <= 0) return void (this.boomRing = null);
      const sway = k < 1 ? 0 : 2.5 * Math.sin(r.age * 2.2);
      g.lineStyle(k < 1 ? 7 : 5, r.colour, (k < 1 ? 0.9 : 0.7) * fade).strokeCircle(p.x, p.y, r.reach * out + sway);
      return;
    }
    if (k >= 1) return void (this.boomRing = null);
    const width = kind === 'calm' ? 1.5 : 4 * (1 - k) + 1.5;
    g.lineStyle(width, r.colour, (kind === 'calm' ? 0.7 : 0.95) * (1 - k)).strokeCircle(p.x, p.y, r.reach * out);
  }

  /** While the core thinks, physics holds and the world drifts by hand at its slowed pace. (Bodies follow their sprites when it resumes.) */
  private drift(dt: number) {
    this.player.setVelocity(0, 0);
    for (const group of [this.enemies, this.bullets, this.flares]) {
      for (const obj of group.getChildren()) {
        const s = obj as Sprite;
        if (!s.active) continue;
        const v = (s.body as Phaser.Physics.Arcade.Body).velocity;
        s.x += v.x * dt;
        s.y += v.y * dt;
      }
    }
  }

  /**
   * The big pause's own clock, on real seconds: the boom at full speed, the world easing down to THINK_SPEED
   * (and the bubble rising once it's there), holding, then easing back up once the last pick is made.
   * The camera eases on the same real clock, whatever the frame rate. Returns the world's speed now.
   */
  private thinkTime(real: number) {
    const th = this.thinking!;
    th.t += real;
    const lerp = 1 - Math.exp(-real * THINK_CAMERA_RATE);
    this.cameras.main.setLerp(lerp, lerp);
    const smooth = (k: number) => k * k * (3 - 2 * k);
    let speed: number;
    if (th.closing >= 0) {
      th.closing += real;
      const k = Math.min(1, th.closing / THINK_EASE);
      speed = Phaser.Math.Linear(THINK_SPEED, 1, smooth(k));
      if (k >= 1) return this.endThink();
    } else {
      const k = Phaser.Math.Clamp((th.t - BOOM_SECONDS) / THINK_EASE, 0, 1);
      speed = Phaser.Math.Linear(1, THINK_SPEED, smooth(k));
      if (k >= 1 && !th.open) this.openThink();
    }
    th.speed = speed;
    this.time.timeScale = speed;
    this.tweens.timeScale = speed;
    return speed;
  }

  /** The thought bubble rises from the core's head, with the line and the first three choices (leaning to the class). */
  private openThink() {
    const th = this.thinking!;
    th.open = true;
    const lines = thinkLines(th.trait);
    const fresh = lines.filter((l) => l !== this.thinkLine);
    this.thinkLine = Phaser.Utils.Array.GetRandom(fresh.length ? fresh : [...lines]);
    this.ui.updateHud(this.hudState());
    this.ui.showThink({
      trait: th.trait,
      line: this.thinkLine,
      picks: this.pendingLevels,
      roll: () => rollUpgrades(3, this.stats, th.trait),
      core: () => {
        const v = this.cameras.main.worldView;
        return { x: (this.player.x - v.x) / v.width, y: (this.player.y - v.y) / v.height, r: this.coreEdge() / v.height };
      },
      pick: (upgrade) => {
        upgrade.apply(this.stats, { heal: (n) => (this.hp = Math.min(this.stats.maxHp, this.hp + n)) });
        this.face.react('joy');
        this.pendingLevels = Math.max(0, this.pendingLevels - 1);
        this.ui.updateHud(this.hudState());
      },
      done: () => this.closeThink(),
    });
  }

  /** The last pick is made and the bubble has sunk back: the world eases back up, and the camera back to the core. */
  private closeThink() {
    const th = this.thinking;
    if (!th || th.closing >= 0) return;
    th.closing = 0;
    this.cameras.main.setFollowOffset(0, 0);
    restHum(false);
  }

  /** Back to the fight: full speed, physics on, the camera's usual easing; the stunned stay so a moment more, and the core has a moment's grace. */
  private endThink() {
    this.thinking = null;
    this.invuln = Math.max(this.invuln, GRACE_SECONDS);
    this.time.timeScale = 1;
    this.tweens.timeScale = 1;
    this.physics.resume();
    this.cameras.main.setLerp(0.15, 0.15);
    for (const obj of this.enemies.getChildren()) {
      const e = obj as Sprite;
      if (e.active && ((e.getData('stun') as number) || 0) > 0) e.setData('stun', STUN_AFTER);
    }
    return 1;
  }

  private gameOver() {
    this.frozen = true;
    this.endBulletTime();
    this.countdown.setVisible(false);
    setHum(false);
    this.physics.pause();
    this.hp = 0;
    this.ui.updateHud(this.hudState());
    sfx.gameOver();
    const newBest = recordRun({ time: this.elapsed, level: this.level, kills: this.kills });
    const outcome = this.outcome;
    const hud = this.hudState();
    // First the online board (Max, 2026-12-08: "the game isn't at MVP until there is a high score board"), then the death screen.
    this.ui.highScores(
      { class: this.strongestTrait() ?? 'none', time: this.elapsed, level: this.level, kills: this.kills, mode: hud.hell ? 'hell' : 'heaven', version: __APP_VERSION__ },
      () => this.ui.showGameOver(hud, newBest, outcome ? () => this.scene.restart({ resume: outcome }) : null, () => this.scene.restart({})),
    );
  }
}

/** Blends two 0xRRGGBB colours; p = 0 gives `a`, 1 gives `b`. */
/** A gem's tint: its colour, lifted a little, so the cube's lit top reads brighter than the colour itself. */
function gemTint(colour: number) {
  return lerpColor(colour, 0xffffff, 0.35);
}

function lerpColor(a: number, b: number, p: number) {
  const ch = (shift: number) => Math.round(Phaser.Math.Linear((a >> shift) & 0xff, (b >> shift) & 0xff, p)) << shift;
  return ch(16) | ch(8) | ch(0);
}
