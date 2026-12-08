import Phaser from 'phaser';
import { TwinStick } from '../input/TwinStick';
import { sfx } from '../audio';
import { POWER } from '../controls';
import { pixelRatio } from '../display';
import { canFullscreen, toggleFullscreen } from '../fullscreen';
import { devLog } from '../devlog';
import { refreshMusic } from '../music';
import { bestRun, devFlareOn, devOn, devShotgunOn, isMuted, labelsOn, lastInitials, powerSpot, setDevFlare, setDevShotgun, setInitials, setMuted, setPowerSpot, type PowerSpot } from '../storage';
import { drawPixelText, GLYPH_H, pixelWidth } from '../pixelfont';
import { BOARD_SIZE, BOARD_TABS, initialsAllowed, makesBoard, type BoardTab, type NewScore, type Score, type ScoreClass } from '../scoreRules';
import { fetchBoard, postScore, scoresUrl } from '../scores';
import { CORE_WHITE, POWER_NAMES, POWER_TIPS, TRAIT_COLOURS, type Trait } from '../traits';
import type { HudState, MapState, ShopActions, ShopView } from './GameScene';
import type { CardIcon, Upgrade } from '../upgrades';
import { Starfield } from '../starfield';

const PAD = 32; // clears rounded corners and notches in landscape
/** Minimap: its radius on screen, and how far into the world its rim reaches. */
const MAP_R = 44;
const MAP_RANGE = 1400;
/**
 * The gem beside the purse in the shop, the same one that lies in the world, turning (Max, 2026-11-26:
 * "a gem just like the one on the map... to tie it to the item"): its size, and one turn in this many ms.
 */
const PURSE_GEM = 22;
const PURSE_GEM_TURN_MS = 1400;
/** Gem radar: how far in from the screen edge the arrow sits, its size, and how strongly it shows. */
const RADAR_INSET = 22;
const RADAR_SIZE = 9;
const RADAR_ALPHA = 0.7;
/** Ignore taps on a fresh menu briefly, so a thumb lifting mid-fight can't pick for you. */
const MENU_ARM_MS = 400;
/**
 * Menus answer the mouse and the keyboard as well as touch (Max, 2026-11-26: "this should be playable
 * for anybody"). One button at a time has the focus: it's the teal one; the rest are grey. Pointing
 * at a button moves the focus there; WASD or the arrow keys move it to the nearest button that way;
 * Enter presses it. (Space stays pause and resume.) Cards keep their colour and thicken instead.
 */
const FOCUS_TEAL = 0x5eead4;
const REST_GREY = 0x475569;
const MENU_KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

/** A button in the open menu: what it is, what pressing it does, and how it looks at rest. */
interface Focusable {
  target: Phaser.GameObjects.Shape;
  press: () => void;
  /** Plain buttons go teal with the focus; cards (the shop's, a think's choices) keep their own colour and thicken. */
  plain: boolean;
  colour: number;
  width: number;
  /** Runs as it takes the focus (a think's choice shows its plain words). */
  show?: () => void;
  /** Draws its own focus instead of the edge (a think's choice): on, it's lit; any, something in the menu is. */
  light?: (on: boolean, any: boolean) => void;
}
/** Behind a menu: the dimmed game. Menus hide it well; a big pause only dims it, tinted to the class. */
interface MenuDim {
  colour: number;
  alpha: number;
}
const MENU_DIM: MenuDim = { colour: 0x020617, alpha: 0.75 };
/**
 * The big pause's thought bubble (see GameScene's THINK_BANK). Per class: the dim behind it (the fight shows
 * through), the cloud's fill and edge, how wide its edge is, and how big its bumps are. Brace's is steady
 * and solid; phase's thin and wispy, and it bobs; rage's ragged, and it trembles.
 */
const THINK_LOOK = {
  hard: { dim: 0x0f141c, fill: 0x111827, edge: 3, bump: 1.25, ragged: 0 },
  calm: { dim: 0x06142a, fill: 0x0b1626, edge: 1.5, bump: 0.75, ragged: 0 },
  rage: { dim: 0x1c0610, fill: 0x1a0b10, edge: 2.5, bump: 1, ragged: 0.45 },
  none: { dim: 0x020617, fill: 0x0f172a, edge: 2, bump: 1, ragged: 0 },
} as const;
const THINK_DIM_ALPHA = 0.42;
/** The trail of dots from the core's head up to the cloud: room kept for it (px), and the dots' radii from the head up. */
const THINK_TRAIL = 36;
const THINK_DOTS = [3.5, 6, 9];
/** A choice bubble's size bounds (diameter, px), and the gap between them. */
const THINK_CHOICE_MIN = 96;
const THINK_CHOICE_MAX = 168;
const THINK_CHOICE_GAP = 14;
/**
 * A choice's fill, and the lit one's look: its fill this share of the way to its colour, its edge this wide, this
 * much bigger, in this long; while one is lit the others fade to this.
 */
const THINK_CHOICE_FILL = 0x1e293b;
const THINK_LIT_FILL = 0.3;
const THINK_LIT_EDGE = 5;
const THINK_LIT_SCALE = 1.08;
const THINK_LIT_MS = 120;
const THINK_UNLIT_ALPHA = 0.55;
/**
 * Each pick still to come after this one is a cloud behind it (at most THINK_STACK_MAX of them), up and to the right
 * of the one in front by this share of a bump, so its bumps clear the front one's; each a little darker than the one
 * in front (its fill times THINK_STACK_FILL).
 */
const THINK_STACK_SHIFT = 0.9;
const THINK_STACK_FILL = 0.8;
const THINK_STACK_MAX = 2;
const THINK_STACK_EDGE = [0.7, 0.4];
/** A pick made: the next cloud comes forward from behind, in this long. */
const THINK_FORWARD_MS = 220;
/** The cloud rising (ms), and sinking back into the head after the last pick. */
const THINK_RISE_MS = 220;
const THINK_SINK_MS = 280;
/** The HUD is hidden during the tutorial, then snaps in when the fight starts. */
const HUD_SNAP_MS = 140;
/** The pause and fullscreen buttons show plainly for this long, then fade back so they don't cover the field. */
const CORNER_AWAKE_MS = 3000;
const CORNER_REST_ALPHA = 0.2;
/** The power button's radius. Its colour comes from the trait driving it. */
const ABILITY_R = 22;
/** How far the button reaches from its centre, its outer ring included: a dragged button keeps all of that inside the margin. */
const ABILITY_RIM = ABILITY_R + 7;
/** How far its press area reaches from its centre. */
const ABILITY_HIT = ABILITY_R + 10;
/**
 * The power button's depth. In play it sits just under the pause and fullscreen buttons, so a button dragged over them
 * can't cover them. On the pause menu it sits over everything there, the fullscreen button too, so a drag never ends on another button.
 */
const ABILITY_DEPTH = 149;
const ABILITY_LIFTED = 215;
/**
 * The card that introduces a power: how long it ignores input after appearing (so a click
 * already on its way can't skip it), and how long it takes to shrink into the button.
 */
const CARD_ARM_MS = 600;
/** A photosensitivity heads-up (Max approved the words, 2026-11-26): once per device before play, and always on the pause menu. */
const HEADS_UP = 'heads up: bright flashes and moving patterns. if light affects you, play with care and stop if you feel unwell.';
/**
 * A caption under each of the run's buttons, always shown, so a phone can read them too (Max, 2026-11-26,
 * on resume, reorient and retire: "am I starting over or am I starting over"; then "Yes, as captions").
 * His approved words, exactly. The longer tips stay on hover. What carries over between runs: docs/runs.md.
 */
const CAPTIONS = {
  over: {
    resume: 'a new run as the same core. your class stays and orientation is skipped. levels, upgrades and gems start over.',
    reorient: 'a new run from orientation. you choose your class again. everything starts over.',
    retire: 'leave the game for the games page.',
  },
  pause: {
    resume: 'back to this run.',
    reorient: 'give up this run and start over from orientation.',
    retire: 'end this run and leave for the games page.',
  },
} as const;

/** The online board's ranks and inks, in its own pixel lettering (Max, 2026-12-08: "make it old school aesthetic"). */
const ORDINALS = ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH', '7TH', '8TH', '9TH', '10TH'];
const BOARD_GOLD = '#fbbf24';
const BOARD_WHITE = '#f8fafc';
const BOARD_DIM = '#64748b';
const BOARD_RED = '#f87171';
const BOARD_TEAL = '#5eead4';
/** Behind the board: near black, like an arcade screen (the dimmed core doesn't show through). */
const BOARD_BACKDROP: MenuDim = { colour: 0x020617, alpha: 0.94 };
/** A class on the board goes by its power's name, in its colour (Max: "display class by the score"); a run that never leaned, by a dash. */
const className = (c: ScoreClass) => (c === 'none' ? '-' : POWER_NAMES[c].toUpperCase());
const classColour = (c: ScoreClass) => (c === 'none' ? BOARD_WHITE : `#${TRAIT_COLOURS[c].toString(16).padStart(6, '0')}`);
/** Where a time places on a board: one more than the scores that beat or equal it. */
const placing = (time: number, board: readonly Score[]) => board.filter((s) => s.time >= time).length + 1;

/** A run on its way to the board: everything but the initials. */
export type BoardRun = Omit<NewScore, 'initials'>;
interface BoardState {
  run: BoardRun;
  /** On to the death screen. */
  then: () => void;
  /** Asking the board, typing initials, or showing the board. */
  stage: 'asking' | 'initials' | 'board';
  tab: BoardTab;
  /** Each tab's top 10 once asked for: loading, or null if it couldn't be reached. */
  rows: Partial<Record<BoardTab, Score[] | null | 'loading'>>;
  /** Your run's row in each tab it made. */
  marks: Partial<Record<BoardTab, number>>;
  letters: string[];
  /** Which letter is being set. */
  at: number;
  /** Where the run places: "#3", or "#2 PHASE" if only in its class. */
  place: string;
  /** A line in red: initials that won't do, or a score that didn't save. */
  note: string;
  /** When the screen last changed (keys and taps wait a moment after). */
  since: number;
}
/** A caption's size, its gap under its button, and the room kept between it and the next button down. */
const CAPTION_SIZE = 12;
const CAPTION_GAP = 4;
const CAPTION_ROOM = 10;
/** A menu button's height; on a short screen the pause menu's may shrink to the smaller one, so the captions fit. */
const MENU_BUTTON_H = 56;
const MENU_BUTTON_MIN_H = 40;
const CARD_SHRINK_MS = 420;
/** The third nudge for a player who hasn't done anything: one quiet word under the core. */
const NUDGE_WORD = 'move';
const FONT = 'system-ui, sans-serif';
/** Where "Exit to site" goes: the games page that links here. */
const SITE_URL = 'https://ledsec.dev/games/';
/** Half the centre-to-centre gap between two side-by-side menu buttons. */
const PAIR_OFFSET = 98;
/**
 * The shop: the gap between its cards, and the room kept clear above them for the corner buttons
 * (and the badges on the cards' top edges). The cards give up as much height as they move down,
 * so the buttons under them stay put.
 */
/** The pause menu's stars drift left: the far layer at 0.04 of this (px a second), the near one at 0.2. */
const STAR_TRAVEL = 100;
const SHOP_GAP = 12;
const SHOP_TOP_MIN = 88;
const SHOP_CARD_ROOM = 168;
/** The round badge on a card's top edge, and the icon inside it. */
const BADGE_R = 14;
const BADGE_ICON = 18;
/** How far a card's words move down to clear its badge. */
const BADGE_ROOM = 6;
/** A card that grows no tree (the second-wind cards) keeps the plain teal. */
const CARD_PLAIN = 0x5eead4;
const hexOf = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;

/** What a card shows: its name and lines, and optionally its tree's colour and its icon. */
interface CardFace {
  name: string;
  desc: string;
  tip?: string;
  trait?: Trait | null;
  icon?: CardIcon;
}

/** What a big pause's think needs from the game (GameScene.openThink). */
export interface ThinkSpec {
  trait: Trait | null;
  /** The core's line, already chosen. */
  line: string;
  /** How many picks: the levels banked. */
  picks: number;
  /** Three fresh choices, leaning to the class. */
  roll: () => Upgrade[];
  /** Where the core is: shares of the view across and down, and its radius as a share of the view's height. */
  core: () => { x: number; y: number; r: number };
  /** A choice taken: the game applies it. */
  pick: (u: Upgrade) => void;
  /** The last pick made and the bubble gone. */
  done: () => void;
}

/** A colour (0xRRGGBB) with each channel times k: below 1, darker. */
function shade(c: number, k: number) {
  const ch = (s: number) => Math.min(255, Math.round(((c >> s) & 255) * k)) << s;
  return ch(16) | ch(8) | ch(0);
}

/** Colour a moved k of the way (0..1) to colour b. */
function mix(a: number, b: number, k: number) {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k) << s;
  return ch(16) | ch(8) | ch(0);
}

/**
 * The bumps round a thought cloud's body (x, y, w, h): circles of radius r centred along its edges, about 1.6 r
 * apart. `ragged` (0..1) varies their sizes, the same way every time, so a rebuilt cloud doesn't flicker.
 */
function cloudBumps(x: number, y: number, w: number, h: number, r: number, ragged: number) {
  const out: { x: number; y: number; r: number }[] = [];
  let k = 0;
  const size = () => {
    const n = Math.sin(++k * 12.9898) * 43758.5453;
    return r * (1 + ragged * 2 * (n - Math.floor(n) - 0.5));
  };
  const nx = Math.max(2, Math.round(w / (r * 1.6)));
  const ny = Math.max(1, Math.round(h / (r * 1.6)));
  for (let i = 0; i <= nx; i++) out.push({ x: x + (w * i) / nx, y, r: size() }, { x: x + (w * i) / nx, y: y + h, r: size() });
  for (let j = 1; j < ny; j++) out.push({ x, y: y + (h * j) / ny, r: size() }, { x: x + w, y: y + (h * j) / ny, r: size() });
  return out;
}

/** An explanation, plain or with a bold title over it. */
type TipText = string | { title: string; text: string };

/** A power's explanation with its name as a bold title, rather than the "Burst: " it starts with. */
function powerTip(trait: Trait) {
  return { title: POWER_NAMES[trait], text: POWER_TIPS[trait].replace(/^\w+: /, '') };
}

/** Seconds as m:ss. */
function clock(seconds: number) {
  const t = Math.floor(seconds);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/**
 * Screen-space layer: HUD, touch sticks, and menus. Laid out in CSS pixels; the camera
 * zooms by the device pixel ratio so it stays sharp on dense screens.
 */
export class UIScene extends Phaser.Scene {
  sticks?: TwinStick;
  onPauseRequested?: () => void;
  onAbilityRequested?: () => void;
  /** Developer extra: the pause menu's shotgun switch was flipped. */
  onDevShotgun?: (on: boolean) => void;
  onDevFlare?: (on: boolean) => void;
  private ability!: Phaser.GameObjects.Container;
  private abilityGfx!: Phaser.GameObjects.Graphics;
  /** The power's name beside its button: always on desktop, and on phones when labels are on. */
  private abilityCaption!: Phaser.GameObjects.Text;
  private abilityReady = false;
  /**
   * The power button on the pause menu, where it can be dragged anywhere (Max, 2026-11-27): whether it's up there now,
   * and the drag under way: which pointer, where the button sits from it, and where the button has got to.
   */
  private powerLifted = false;
  private powerDrag?: { id: number; dx: number; dy: number; at?: PowerSpot };
  /** The power button's press area (a square round it, Phaser's default for a shape). */
  private abilityZone!: Phaser.GameObjects.Arc;
  /** Powers already introduced this visit. Each gets its card once, the first time it appears; the set outlives restarts. */
  private introduced = new Set<Trait>();
  private powerCard?: Phaser.GameObjects.Container;
  private hud!: Phaser.GameObjects.Graphics;
  private map!: Phaser.GameObjects.Graphics;
  private mapZone?: Phaser.GameObjects.Zone;
  private radar!: Phaser.GameObjects.Graphics;
  private pauseBtn!: Phaser.GameObjects.Container;
  /** Only where fullscreen is supported. */
  private fsBtn?: Phaser.GameObjects.Container;
  private fsIcon?: Phaser.GameObjects.Graphics;
  /** When the press now holding the mouse began on a button (its Pointer.downTime). That press belongs to the button: the game doesn't aim or fire with it. */
  buttonPressAt = -1;
  private cornerTimer?: Phaser.Time.TimerEvent;
  private tipBox?: Phaser.GameObjects.Container;
  private tipTimer?: Phaser.Time.TimerEvent;
  /** The trait behind the power button right now, for its hover explanation. */
  private abilityTrait?: Trait;
  /** Desktop: hover areas over the health bar and the experience strip. */
  private hpZone?: Phaser.GameObjects.Zone;
  private xpZone?: Phaser.GameObjects.Zone;
  /** The stars behind the pause menu: where they sit, the layer they're drawn on (while it's open), and how far they've drifted. */
  private starfield = new Starfield();
  private stars?: Phaser.GameObjects.Graphics;
  private starTravel = 0;
  private info!: Phaser.GameObjects.Text;
  /** Health as numbers beside its bar, and frames a second beside that (Max, 2026-11-26). */
  private vitals!: Phaser.GameObjects.Text;
  private fpsText!: Phaser.GameObjects.Text;
  private fpsAt = 0;
  /** Gems on screen that turn (the shop's, beside the purse). */
  private spinners: Phaser.GameObjects.Image[] = [];
  /** Whether the HUD (bars, info line, minimap, gem radar) is showing; off during the tutorial. */
  private hudShown = false;
  private hint?: Phaser.GameObjects.Text;
  private menu?: Phaser.GameObjects.Container;
  /** Rebuilds the open menu's contents for the current screen size. */
  private menuBuild?: () => Phaser.GameObjects.GameObject[];
  private menuOpenedAt = 0;
  private menuDim: MenuDim = MENU_DIM;
  /**
   * The big pause's think while it's up: what the game asked for, the choices showing, picks made, whether its
   * cloud has risen yet and is sinking now, and the cloud (with the trail and the line) for its motion each frame.
   */
  private thought?: {
    spec: ThinkSpec;
    choices: Upgrade[];
    done: number;
    risen: boolean;
    sinking: boolean;
    cloud?: Phaser.GameObjects.Container;
    trail?: Phaser.GameObjects.Graphics;
    line?: Phaser.GameObjects.Text;
    bubbles: Phaser.GameObjects.Container[];
    tip?: Phaser.GameObjects.Text;
    at: { x: number; y: number };
    /** How many clouds wait behind the front one; set when a pick is made, so the next comes forward. */
    stack?: number;
    forward?: boolean;
  };
  /** Dev builds only: what the tutorial noticed. */
  private debugText?: Phaser.GameObjects.Text;

  constructor() {
    super('ui');
  }

  /** Screen size in CSS pixels. */
  private get w() {
    return this.scale.width / this.cameras.main.zoom;
  }

  private get h() {
    return this.scale.height / this.cameras.main.zoom;
  }

  create() {
    this.input.keyboard?.on('keydown', (ev: KeyboardEvent) => this.menuKey(ev));
    this.menu = this.menuBuild = undefined;
    this.cameras.main.setOrigin(0, 0).setZoom(pixelRatio());
    // Right-click does nothing, including the browser's own menu.
    this.input.mouse?.disableContextMenu();
    this.scale.on('resize', this.onResize, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.onResize, this));
    this.sticks = new TwinStick(this);
    this.hud = this.add.graphics();
    this.map = this.add.graphics();
    this.radar = this.add.graphics();
    this.info =this.label(PAD, PAD + 22, '', { fontSize: '15px', color: '#cbd5e1' });
    this.vitals = this.label(0, PAD + 6, '', { fontSize: '12px', color: '#cbd5e1' }).setOrigin(0, 0.5);
    this.fpsText = this.label(0, PAD + 6, '', { fontSize: '12px', color: '#64748b' }).setOrigin(0, 0.5);

    const pauseBg = this.add.rectangle(0, 0, 44, 44, 0x1e293b, 0.7).setStrokeStyle(2, 0x334155);
    const pauseIcon = this.add.graphics().fillStyle(0xe2e8f0).fillRect(-8, -10, 5, 20).fillRect(3, -10, 5, 20);
    pauseBg.setInteractive({ useHandCursor: true }).on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p.button === 0) this.onPauseRequested?.();
    });
    this.pauseBtn = this.add.container(0, 0, [pauseBg, pauseIcon]).setDepth(150);
    this.tip(pauseBg, 'Pause. Esc, P and Space do the same.');
    this.tipBox = this.tipTimer = undefined;
    this.powerCard = undefined;
    this.hpZone = this.xpZone = this.mapZone = undefined;
    if (!this.sys.game.device.input.touch) {
      const shown = (text: string) => () => (this.hudShown && !this.menu ? text : '');
      this.hpZone = this.tip(this.add.zone(PAD, PAD - 6, 260, 24).setOrigin(0).setInteractive(), shown('Your energy. Hits take it, and so does every shot you fire. Firing alone can never take the last of it.'));
      this.xpZone = this.tip(this.add.zone(0, 0, 100, 10).setOrigin(0).setInteractive(), shown('Kills and souls fill this. When it is full you gain a level and choose a card.'));
      this.mapZone = this.tip(this.add.zone(-999, -999, MAP_R * 2, MAP_R * 2).setInteractive(), shown('A map of what is around you. Green dots are gems. White dots are energy, which heals you. Red dots are enemies.'));
    }

    // The ability button: tap (or right-click anywhere on desktop). Hidden until the core has a trait. On the pause menu, a press drags it instead.
    this.abilityGfx = this.add.graphics();
    const abilityZone = this.add.circle(0, 0, ABILITY_HIT, 0x000000, 0.001).setInteractive({ useHandCursor: true });
    this.abilityZone = abilityZone;
    abilityZone.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.button !== 0) return;
      if (this.powerLifted) this.grabPower(p);
      else this.onAbilityRequested?.();
    });
    this.tip(abilityZone, () => (this.abilityTrait && !this.powerDrag ? powerTip(this.abilityTrait) : ''));
    this.powerLifted = false;
    this.powerDrag = undefined;
    this.input.on('pointermove', this.dragPower, this);
    this.input.on('pointerup', this.dropPower, this);
    this.input.on('pointerupoutside', this.dropPower, this);
    // On desktop the button always carries the key that uses it.
    const abilityKey = this
      .label(0, 0, POWER.glyph, { fontSize: '16px', fontStyle: 'bold', color: '#f8fafc' })
      .setOrigin(0.5)
      .setAlpha(0.85)
      .setVisible(!this.sys.game.device.input.touch);
    this.ability = this.add.container(0, 0, [this.abilityGfx, abilityKey, abilityZone]).setDepth(ABILITY_DEPTH).setVisible(false);
    this.abilityCaption = this.label(0, 0, '', { fontSize: '13px', color: '#cbd5e1' }).setOrigin(1, 0.5).setDepth(150).setVisible(false);
    this.abilityReady = false;
    // The old scene's objects are gone after a restart.
    this.debugText = undefined;

    this.fsBtn = this.fsIcon = undefined;
    if (canFullscreen()) {
      const fsBg = this.add.rectangle(0, 0, 44, 44, 0x1e293b, 0.7).setStrokeStyle(2, 0x334155);
      this.fsIcon = this.add.graphics();
      fsBg.setInteractive({ useHandCursor: true }).on('pointerdown', (p: Phaser.Input.Pointer) => devLog(`fullscreen button down (${p.wasTouch ? 'touch' : 'mouse'})`));
      fsBg.on('pointerup', (p: Phaser.Input.Pointer) => {
        devLog(`fullscreen button up (${p.wasTouch ? 'touch' : `mouse button ${p.button}`})`);
        if (p.button !== 0) return;
        toggleFullscreen();
        this.wakeCorner();
      });
      this.tip(fsBg, 'Fullscreen, on or off. F does the same.');
      this.fsBtn = this.add.container(0, 0, [fsBg, this.fsIcon]).setDepth(150);
      this.drawFsIcon();
      document.addEventListener('fullscreenchange', this.drawFsIcon);
      this.events.once('shutdown', () => document.removeEventListener('fullscreenchange', this.drawFsIcon));
    }

    // Every button has a hand cursor. The hover areas (health bar, minimap) don't, so holding fire over them still works.
    this.input.on('gameobjectdown', (p: Phaser.Input.Pointer, obj: Phaser.GameObjects.GameObject) => {
      if (obj.input?.cursor) this.buttonPressAt = p.downTime;
    });

    this.wakeCorner();
    // A mouse coming near them brings them back.
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const zoom = this.cameras.main.zoom;
      if (!p.wasTouch && p.x / zoom > this.w - 190 && p.y / zoom < 110) this.wakeCorner();
    });

    this.hud.setAlpha(0);
    [this.info, this.vitals, this.fpsText].forEach((t) => t.setAlpha(0));
    this.hudShown = false;
    this.hint = this.label(this.w / 2, this.h - PAD, this.hintText(), { fontSize: '15px', color: '#94a3b8' }).setOrigin(0.5, 1);
    this.time.delayedCall(6000, () => this.dismissHint());
  }

  /** The controls, shown at the start of a game. */
  private hintText() {
    return this.sys.game.device.input.touch
      ? 'Left thumb: move   ·   Right thumb: aim'
      : 'WASD: move   ·   Hold mouse: aim   ·   Esc: pause';
  }

  /** First nudge: the control hint comes back a little brighter, then fades again. No new words. */
  nudgeHint() {
    if (this.menu || this.hint) return;
    const hint = this.label(this.w / 2, this.h - PAD, this.hintText(), { fontSize: '15px', color: '#e2e8f0' }).setOrigin(0.5, 1).setAlpha(0);
    this.hint = hint;
    this.tweens.add({
      targets: hint,
      alpha: 1,
      duration: 1200,
      hold: 2200,
      yoyo: true,
      onComplete: () => {
        if (this.hint === hint) this.hint = undefined;
        hint.destroy();
      },
    });
  }

  /** Third nudge: one quiet word under the core. */
  nudgeWord() {
    this.floatWord(NUDGE_WORD, 44);
  }

  /** A small word that fades in near the core (the middle of the screen) and out again. */
  floatWord(text: string, dy = -44) {
    if (this.menu) return;
    const word = this.label(this.w / 2, this.h / 2 + dy, text, { fontSize: '15px', color: '#94a3b8' }).setOrigin(0.5).setAlpha(0);
    this.tweens.add({ targets: word, alpha: 0.9, duration: dy > 0 ? 1000 : 180, hold: dy > 0 ? 2000 : 700, yoyo: true, onComplete: () => word.destroy() });
  }

  update(_time: number, delta: number) {
    if (this.hint && this.sticks?.touched) this.dismissHint();
    this.moveThought();
    // The shop's gem turns, like a coin seen edge-on; ones whose menu has closed drop out.
    if (this.spinners.length) {
      this.spinners = this.spinners.filter((g) => g.active);
      const turn = Math.abs(Math.cos((Math.PI * this.time.now) / PURSE_GEM_TURN_MS));
      for (const g of this.spinners) g.scaleX = g.scaleY * turn;
    }
    // The pause menu's stars drift.
    if (this.stars?.active) {
      this.starTravel += (delta / 1000) * STAR_TRAVEL;
      this.starfield.draw(this.stars.clear(), this.w, this.h, this.starTravel);
    }
  }

  private onResize() {
    this.cameras.main.setZoom(pixelRatio());
    this.hint?.setPosition(this.w / 2, this.h - PAD);
    if (this.powerCard && !this.powerCard.getData('closing')) this.powerCard.setPosition(this.w / 2, this.h / 2);
    if (this.menu) this.buildMenu();
    if (this.powerLifted) this.placePower();
  }

  updateHud(s: HudState) {
    const w = this.w;
    const g = this.hud.clear();
    const barW = Math.min(260, w * 0.3);
    this.hpZone?.setSize(barW, 24);
    this.xpZone?.setSize(w, 10);
    this.pauseBtn.setPosition(w - PAD - 22, PAD + 14);
    this.fsBtn?.setPosition(w - PAD - 22 - 54, PAD + 14);

    // The tutorial is quiet: no bars, no numbers. When the fight starts, they snap in.
    if (s.tutorial) {
      this.hudShown = false;
      this.hud.clear().setAlpha(0);
      [this.info, this.vitals, this.fpsText].forEach((t) => t.setAlpha(0));
      this.map.clear();
      this.radar.clear();
      this.drawAbility(null);
      return;
    }
    if (!this.hudShown) {
      this.hudShown = true;
      this.tweens.add({ targets: [this.hud, this.info, this.vitals, this.fpsText], alpha: { from: 0, to: 1 }, duration: HUD_SNAP_MS, ease: 'Cubic.Out' });
    }

    g.fillStyle(0x1e293b).fillRoundedRect(PAD, PAD, barW, 12, 6);
    const hpW = Math.max(0, (s.hp / s.maxHp) * barW);
    // Rounded rects glitch when narrower than their corner radius.
    if (hpW > 0) g.fillStyle(0xf43f5e).fillRoundedRect(PAD, PAD, hpW, 12, Math.min(6, hpW / 2));
    // The numbers beside the bar; frames a second beside them, redrawn twice a second (text costs a redraw each change).
    this.vitals.setText(`${Math.ceil(Math.max(0, s.hp))}/${Math.round(s.maxHp)}`).setX(PAD + barW + 10);
    if (this.time.now >= this.fpsAt) {
      this.fpsAt = this.time.now + 500;
      this.fpsText.setText(`${Math.round(this.game.loop.actualFps)} fps`);
    }
    this.fpsText.setX(this.vitals.x + this.vitals.width + 12);

    g.fillStyle(0x1e293b).fillRect(0, 0, w, 5);
    g.fillStyle(0x4ade80).fillRect(0, 0, (s.xp / s.xpNext) * w, 5);
    // Levels banked for the next big pause: a pip each, just under the strip's start (no words).
    for (let i = 0; i < Math.min(s.banked, 9); i++) g.fillCircle(PAD + 4 + i * 11, 13, 3);

    this.info.setText(`lv ${s.level}   ${clock(s.elapsed)}   ${s.kills} ${s.hell ? 'kills' : 'souls'}   ${s.gems} gems`);
    this.drawRadar(s.gemArrow);
    this.drawAbility(s.ability);
  }

  private drawRadar(arrow: HudState['gemArrow']) {
    const g = this.radar.clear();
    if (!arrow) return;
    const { w, h } = this;
    const m = RADAR_INSET;
    const ox = Phaser.Math.Clamp(arrow.px * w, m, w - m);
    const oy = Phaser.Math.Clamp(arrow.py * h, m, h - m);
    const dx = Math.cos(arrow.angle);
    const dy = Math.sin(arrow.angle);
    // Walk from the player along the direction until the inset edge.
    const tx = dx > 0 ? (w - m - ox) / dx : dx < 0 ? (m - ox) / dx : Infinity;
    const ty = dy > 0 ? (h - m - oy) / dy : dy < 0 ? (m - oy) / dy : Infinity;
    const t = Math.min(tx, ty);
    const x = ox + dx * t;
    const y = oy + dy * t;
    const s = RADAR_SIZE;
    const side = arrow.angle + Math.PI / 2;
    // Long and narrow, so the point reads clearly at any angle.
    const bx = x - dx * s;
    const by = y - dy * s;
    const half = s * 0.55;
    g.fillStyle(0x4ade80, RADAR_ALPHA).fillTriangle(
      x + dx * s, y + dy * s,
      bx + Math.cos(side) * half, by + Math.sin(side) * half,
      bx - Math.cos(side) * half, by - Math.sin(side) * half,
    );
  }

  /** A round button in the trait's colour, with a ring that fills as it recharges and a pulse when ready. */
  private drawAbility(a: HudState['ability']) {
    // Hidden until there is a power, and until its card has introduced it.
    if (!a || !this.introduced.has(a.trait)) {
      this.ability.setVisible(false);
      this.abilityCaption.setVisible(false);
      this.abilityReady = false;
      return;
    }
    const touch = this.sys.game.device.input.touch;
    const { x, y } = this.abilitySpot();
    const appearing = !this.ability.visible;
    this.abilityTrait = a.trait;
    const colour = TRAIT_COLOURS[a.trait];
    const ready = a.charge >= 1;
    // Once ready, the button carries its trait's temperament, like the seeds: rage trembles, calm bobs, hard holds still.
    const shake = ready && a.trait === 'rage' ? 0.8 : 0;
    const bob = ready && a.trait === 'calm' ? Math.sin(this.time.now / 450) * 2 : 0;
    this.ability.setVisible(true).setPosition(x + Phaser.Math.FloatBetween(-shake, shake), y + bob + Phaser.Math.FloatBetween(-shake, shake));
    // The power is named beside its button: always on desktop, and on phones when labels are on.
    this.abilityCaption
      .setVisible(labelsOn() || !touch)
      .setText(POWER_NAMES[a.trait])
      .setAngle(Phaser.Math.FloatBetween(-shake, shake) * 2.5)
      .setAlpha(ready ? 1 : 0.5);
    this.placeAbilityCaption(x, y + bob);
    const g = this.abilityGfx.clear();
    g.fillStyle(colour, ready ? 0.45 : 0.14).fillCircle(0, 0, ABILITY_R);
    g.lineStyle(3, colour, 0.2).strokeCircle(0, 0, ABILITY_R + 5);
    if (a.charge > 0) {
      g.lineStyle(3, colour, 0.9).beginPath();
      g.arc(0, 0, ABILITY_R + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, a.charge), false);
      g.strokePath();
    }
    if (ready && (!this.abilityReady || appearing)) this.pulseAbility(appearing);
    this.abilityReady = ready;
  }

  /** One soft pulse. When the button first appears, also a quiet chime. */
  private pulseAbility(appearing: boolean) {
    this.tweens.add({ targets: this.ability, scale: { from: 1, to: 1.25 }, duration: 160, yoyo: true, ease: 'Sine.Out' });
    if (appearing) sfx.ready();
  }

  /**
   * Where the power button sits. Phones: just above where the right thumb rests. Desktop: top left, under the health bar,
   * where the eye already goes. Once dragged on the pause menu, wherever it was left (powerRoom).
   */
  private abilitySpot() {
    const spot = this.powerDrag?.at ?? powerSpot();
    if (spot) {
      const r = this.powerRoom();
      return { x: r.x + spot.x * r.w, y: r.y + spot.y * r.h };
    }
    const touch = this.sys.game.device.input.touch;
    return { x: touch ? this.w - PAD - 64 : PAD + ABILITY_R + 5, y: touch ? this.h - PAD - 150 : PAD + 58 + ABILITY_R };
  }

  /**
   * The room the power button's centre can move in: the screen, less the margin and the button's own reach, so all of
   * it stays on screen. On phones only the right half, with all of its press area right of the middle: the left half
   * is where the move thumb lands (Max, 2026-11-28: "it should remain on the right side"). A dragged spot is kept as
   * shares of this, so it holds its place through a resize or a turn.
   */
  private powerRoom() {
    const edge = PAD + ABILITY_RIM;
    const x = this.sys.game.device.input.touch ? Math.max(edge, this.w / 2 + ABILITY_HIT) : edge;
    return { x, y: edge, w: Math.max(0, this.w - edge - x), h: Math.max(0, this.h - 2 * edge) };
  }

  /** The power's name beside its button: on its left on phones, on its right on desktop; on the other side where there's no room. */
  private placeAbilityCaption(x: number, y: number) {
    const c = this.abilityCaption;
    const gap = ABILITY_R + 14;
    let left = this.sys.game.device.input.touch;
    if (left && x - gap - c.width < PAD) left = false;
    else if (!left && x + gap + c.width > this.w - PAD) left = true;
    c.setOrigin(left ? 1 : 0, 0.5).setPosition(left ? x - gap : x + gap, y);
  }

  /** The power button and its name at their spot, still (no tremble or bob): on the pause menu. */
  private placePower() {
    const { x, y } = this.abilitySpot();
    this.ability.setPosition(x, y);
    this.placeAbilityCaption(x, y);
    this.abilityCaption.setAngle(0);
  }

  /**
   * The pause menu is up: the power button (and its name, where it shows) comes up over it, where it can be dragged
   * anywhere (Max, 2026-11-27). Only if it was showing in play.
   */
  private liftPower(shown: boolean, named: boolean) {
    if (!shown) return;
    this.powerLifted = true;
    this.ability.setDepth(ABILITY_LIFTED).setVisible(true);
    this.abilityCaption.setDepth(ABILITY_LIFTED).setVisible(named);
    this.placePower();
  }

  /** The pause menu is gone: the button goes back under, hidden until the next frame of play draws it, as after any menu. */
  private lowerPower() {
    if (!this.powerLifted) return;
    this.dropPower();
    this.powerLifted = false;
    this.ability.setDepth(ABILITY_DEPTH).setVisible(false);
    this.abilityCaption.setDepth(150).setVisible(false);
  }

  /** A press on the lifted button: it follows that pointer, keeping where it was held. */
  private grabPower(p: Phaser.Input.Pointer) {
    if (this.powerDrag) return;
    const zoom = this.cameras.main.zoom;
    const { x, y } = this.abilitySpot();
    this.powerDrag = { id: p.id, dx: x - p.x / zoom, dy: y - p.y / zoom };
    this.hideTip();
    this.capturePointer(true);
  }

  /**
   * While it's dragged, the button's press area covers the whole screen (it sits over everything on the pause menu), so the
   * pointer can never slip off it onto another button: nothing else is hovered, takes the focus, explains itself or hears the
   * pointer let go. Then it's its own size again.
   */
  private capturePointer(on: boolean) {
    const area = this.abilityZone.input?.hitArea as Phaser.Geom.Rectangle | undefined;
    const z = this.abilityZone;
    const reach = on ? 4 * Math.max(this.w, this.h) : 0;
    area?.setTo(-reach, -reach, z.width + 2 * reach, z.height + 2 * reach);
  }

  private dragPower(p: Phaser.Input.Pointer) {
    const d = this.powerDrag;
    if (!d || d.id !== p.id || !this.powerLifted) return;
    const zoom = this.cameras.main.zoom;
    const r = this.powerRoom();
    const share = (at: number, from: number, size: number) => (size > 0 ? Phaser.Math.Clamp((at - from) / size, 0, 1) : 0.5);
    d.at = { x: share(p.x / zoom + d.dx, r.x, r.w), y: share(p.y / zoom + d.dy, r.y, r.h) };
    this.placePower();
  }

  /** The drag ends: the spot is kept on this device. A press that never moved leaves the button where it was. */
  private dropPower(p?: Phaser.Input.Pointer) {
    const d = this.powerDrag;
    if (!d || (p && d.id !== p.id)) return;
    this.powerDrag = undefined;
    this.capturePointer(false);
    if (d.at) setPowerSpot(d.at);
  }

  /** Whether this power still needs its card this visit. */
  needsIntro(trait: Trait) {
    return !this.introduced.has(trait);
  }

  /**
   * The first time a power appears this visit, a card in the middle of the screen names it, says
   * what it does and how to use it, and holds the game until the player is ready. Then it
   * shrinks into the power button, which appears in its place. `done` runs once it has landed.
   */
  introducePower(trait: Trait, done: () => void) {
    const touch = this.sys.game.device.input.touch;
    const colour = TRAIT_COLOURS[trait];
    const width = Math.min(340, this.w - 2 * PAD);
    const r = ABILITY_R + 5;
    // The power button in miniature, beside its name: the card becomes it.
    const badge = this.add
      .graphics()
      .fillStyle(colour, 0.45)
      .fillCircle(0, 0, ABILITY_R)
      .lineStyle(3, colour, 0.9)
      .strokeCircle(0, 0, r);
    const glyph = this.label(0, 0, touch ? '' : POWER.glyph, { fontSize: '16px', fontStyle: 'bold', color: '#f8fafc' }).setOrigin(0.5).setAlpha(0.85);
    const name = this.label(0, 0, POWER_NAMES[trait], { fontSize: '22px', fontStyle: 'bold', color: '#f8fafc' }).setOrigin(0, 0.5);
    const what = this.label(0, 0, powerTip(trait).text, { fontSize: '14px', color: '#e2e8f0', wordWrap: { width: width - 40 }, lineSpacing: 3, align: 'center' }).setOrigin(0.5, 0);
    const how = this.label(0, 0, touch ? 'tap to begin' : `press ${POWER.glyph} or ${POWER.mouse}`, { fontSize: '13px', color: '#94a3b8' }).setOrigin(0.5, 0);
    // Laid out around the card's middle, so it shrinks toward its centre.
    const rowW = r * 2 + 12 + name.width;
    const height = 20 + r * 2 + 14 + what.height + 14 + how.height + 20;
    let y = -height / 2 + 20 + r;
    badge.setPosition(-rowW / 2 + r, y);
    glyph.setPosition(badge.x, y);
    name.setPosition(badge.x + r + 12, y);
    y += r + 14;
    what.setPosition(0, y);
    how.setPosition(0, y + what.height + 14);
    const bg = this.add.rectangle(0, 0, width, height, 0x0b1222, 0.95).setStrokeStyle(1.5, colour, 0.8);
    const card = this.add.container(this.w / 2, this.h / 2, [bg, badge, glyph, name, what, how]).setDepth(450).setScale(0.9).setAlpha(0);
    this.powerCard = card;
    this.tweens.add({ targets: card, scale: 1, alpha: 1, duration: 200, ease: 'Back.Out' });
    // Any click or tap, or the power's key, Enter or Space, sends it to its place.
    const keys = [POWER.key, 'ENTER', 'SPACE'];
    const close = () => {
      if (!card.active || card.getData('closing')) return;
      card.setData('closing', true);
      this.input.off('pointerdown', close);
      keys.forEach((k) => this.input.keyboard?.off(`keydown-${k}`, close));
      const spot = this.abilitySpot();
      this.tweens.add({
        targets: card,
        x: spot.x,
        y: spot.y,
        scale: (ABILITY_R * 2) / width,
        alpha: 0.4,
        duration: CARD_SHRINK_MS,
        ease: 'Cubic.In',
        onComplete: () => {
          card.destroy();
          if (this.powerCard === card) this.powerCard = undefined;
          this.introduced.add(trait);
          done();
        },
      });
    };
    this.time.delayedCall(CARD_ARM_MS, () => {
      if (!card.active) return;
      this.input.on('pointerdown', close);
      keys.forEach((k) => this.input.keyboard?.on(`keydown-${k}`, close));
    });
  }

  /** Once per device, before anything moves: the heads-up about flashes on a card, held until a tap, click, Enter or Space. */
  showHeadsUp(done: () => void) {
    const touch = this.sys.game.device.input.touch;
    const width = Math.min(380, this.w - 2 * PAD);
    const what = this.label(0, 0, HEADS_UP, { fontSize: '15px', color: '#e2e8f0', wordWrap: { width: width - 40 }, lineSpacing: 4, align: 'center' }).setOrigin(0.5, 0);
    const how = this.label(0, 0, touch ? 'tap to begin' : 'click to begin', { fontSize: '13px', color: '#94a3b8' }).setOrigin(0.5, 0);
    const height = 24 + what.height + 16 + how.height + 22;
    what.setPosition(0, -height / 2 + 24);
    how.setPosition(0, what.y + what.height + 16);
    const bg = this.add.rectangle(0, 0, width, height, 0x0b1222, 0.95).setStrokeStyle(1.5, 0x94a3b8, 0.6);
    const card = this.add.container(this.w / 2, this.h / 2, [bg, what, how]).setDepth(450).setAlpha(0);
    this.tweens.add({ targets: card, alpha: 1, duration: 200 });
    const keys = ['ENTER', 'SPACE'];
    const close = () => {
      if (!card.active || card.getData('closing')) return;
      card.setData('closing', true);
      this.input.off('pointerdown', close);
      keys.forEach((k) => this.input.keyboard?.off(`keydown-${k}`, close));
      this.tweens.add({ targets: card, alpha: 0, duration: 200, onComplete: () => { card.destroy(); done(); } });
    };
    this.time.delayedCall(CARD_ARM_MS, () => {
      if (!card.active) return;
      this.input.on('pointerdown', close);
      keys.forEach((k) => this.input.keyboard?.on(`keydown-${k}`, close));
    });
  }

  /**
   * The minimap: what is around the core, out to MAP_RANGE. Gems beyond that sit on the rim, so
   * it still points the way to them. Phones keep the right side for the power button, so there it
   * sits under the bars; on desktop it takes the corner under the buttons.
   */
  updateMap(m: MapState) {
    const g = this.map.clear();
    if (!this.hudShown) return;
    const touch = this.sys.game.device.input.touch;
    const cx = touch ? PAD + MAP_R : this.w - PAD - MAP_R;
    const cy = touch ? PAD + 52 + MAP_R : PAD + 50 + MAP_R;
    this.mapZone?.setPosition(cx, cy);
    const k = MAP_R / MAP_RANGE;
    const near = (x: number, y: number) => x * x + y * y < MAP_RANGE * MAP_RANGE;
    g.fillStyle(0x020617, 0.6).fillCircle(cx, cy, MAP_R);
    g.lineStyle(1, 0x334155, 0.9).strokeCircle(cx, cy, MAP_R);
    // The patch of it that is on screen.
    g.lineStyle(1, 0x94a3b8, 0.25).strokeRect(cx - (m.viewW * k) / 2, cy - (m.viewH * k) / 2, m.viewW * k, m.viewH * k);
    g.fillStyle(0xf43f5e, 0.55);
    for (let i = 0; i < m.enemies.length; i += 2) {
      const x = m.enemies[i], y = m.enemies[i + 1];
      if (near(x, y)) g.fillRect(cx + x * k - 1, cy + y * k - 1, 2, 2);
    }
    g.fillStyle(0xf8fafc, 0.9);
    for (let i = 0; i < m.motes.length; i += 2) {
      const x = m.motes[i], y = m.motes[i + 1];
      if (near(x, y)) g.fillRect(cx + x * k - 1, cy + y * k - 1, 2, 2);
    }
    // Gems: in reach at their place, bigger the more they are worth; beyond it, one dot per direction on the rim.
    const rim = new Set<number>();
    for (let i = 0; i < m.gems.length; i += 3) {
      const x = m.gems[i], y = m.gems[i + 1], worth = m.gems[i + 2];
      const size = 2 + Math.min(3, Math.log2(worth));
      if (near(x, y)) {
        g.fillStyle(0x4ade80, 1).fillRect(cx + x * k - size / 2, cy + y * k - size / 2, size, size);
        continue;
      }
      const a = Math.atan2(y, x);
      const bucket = Math.round(a / (Math.PI / 18));
      if (rim.has(bucket)) continue;
      rim.add(bucket);
      g.fillStyle(0x4ade80, 0.75).fillRect(cx + Math.cos(a) * (MAP_R - 3) - 1.5, cy + Math.sin(a) * (MAP_R - 3) - 1.5, 3, 3);
    }
    g.fillStyle(m.colour, 1).fillCircle(cx, cy, 2.5);
  }

  /**
   * The big pause's think (see GameScene's THINK_BANK): a thought bubble rising from the core's head, with the
   * core's line, the choices inside it as smaller bubbles in their tree's colour, a cloud behind it for each pick
   * still to come after this one (Max, 2026-11-27: the dots were too subtle), and the focused choice's plain words
   * under them. The fight shows through around it, dimmed. Each pick floats into
   * the core and three new choices come, until the bank is spent; then the cloud sinks back into the head.
   * Desktop: hovering (or the keys) lights a choice and shows its words, a click (or Enter) takes it. Phone: nothing
   * is lit at first; a tap lights a choice and shows its words, and a tap on the lit one takes it.
   */
  showThink(spec: ThinkSpec) {
    this.thought = { spec, choices: spec.roll(), done: 0, risen: false, sinking: false, bubbles: [], at: { x: 0, y: 0 } };
    this.openMenu(() => this.thinkItems(), { colour: THINK_LOOK[spec.trait ?? 'none'].dim, alpha: THINK_DIM_ALPHA });
  }

  /** The think's cloud, laid out for the screen: as big as fits between the top and a trail's room above the core's head. */
  private thinkItems(): Phaser.GameObjects.GameObject[] {
    const th = this.thought!;
    const { spec } = th;
    const { w, h } = this;
    const look = THINK_LOOK[spec.trait ?? 'none'];
    const colour = spec.trait ? TRAIT_COLOURS[spec.trait] : CORE_WHITE;
    const core = spec.core();
    const cx = core.x * w;
    const head = (core.y - core.r) * h;
    const bump = Phaser.Math.Clamp(h * 0.035, 9, 20) * look.bump;
    const bottom = Math.max(200, head - THINK_TRAIL);
    // The clouds behind, one per pick still to come after this one. Room for as many as the think began with, above and
    // to the right, so the cloud keeps its size and place from pick to pick.
    const behind = Phaser.Math.Clamp(spec.picks - th.done - 1, 0, THINK_STACK_MAX);
    const step = Math.round(bump * THINK_STACK_SHIFT);
    const lift = Phaser.Math.Clamp(spec.picks - 1, 0, THINK_STACK_MAX) * step;
    // Inside the body: the line, the choices (with room for their badges), two lines of plain words.
    // Under the line, room for the choices' badges above their bubbles.
    const fixed = 10 + 26 + BADGE_R + BADGE_ROOM + 8 + 32 + 8;
    const wide = Math.min(w - 2 * PAD, 640) - 2 * bump - lift;
    const d = Phaser.Math.Clamp(Math.min(bottom - 6 - 2 * bump - fixed - lift, (wide - 2 * THINK_CHOICE_GAP - 40) / 3), THINK_CHOICE_MIN, THINK_CHOICE_MAX);
    const bodyW = Math.min(wide, Math.max(3 * d + 2 * THINK_CHOICE_GAP + 40, 380));
    const bodyH = fixed + d;
    // The cloud hangs from its bottom middle, just above the trail, over the core (kept on screen).
    const ax = Phaser.Math.Clamp(cx, PAD + bodyW / 2 + bump, w - PAD - bodyW / 2 - bump - lift);
    const ay = bottom;
    const top = -bump - bodyH;
    const g = this.add.graphics();
    // Bumps all round the body. Its edge: every bump and the body a little larger in the class colour, then the fill over them, so only the outer line shows.
    const bumps = cloudBumps(-bodyW / 2, top, bodyW, bodyH, bump, look.ragged);
    const corner = Math.min(bump * 2, 24);
    // The clouds behind, the furthest first: the same cloud, its edge fainter the further back.
    const backs: Phaser.GameObjects.Graphics[] = [];
    for (let k = behind; k >= 1; k--) {
      const b = this.add.graphics().setPosition(k * step, -k * step);
      b.fillStyle(colour, THINK_STACK_EDGE[k - 1]);
      for (const p of bumps) b.fillCircle(p.x, p.y, p.r + look.edge);
      b.fillRoundedRect(-bodyW / 2 - look.edge, top - look.edge, bodyW + 2 * look.edge, bodyH + 2 * look.edge, corner);
      b.fillStyle(shade(look.fill, THINK_STACK_FILL ** k), 1);
      for (const p of bumps) b.fillCircle(p.x, p.y, p.r);
      b.fillRoundedRect(-bodyW / 2, top, bodyW, bodyH, corner);
      backs.push(b);
    }
    g.fillStyle(colour, 1);
    for (const b of bumps) g.fillCircle(b.x, b.y, b.r + look.edge);
    g.fillRoundedRect(-bodyW / 2 - look.edge, top - look.edge, bodyW + 2 * look.edge, bodyH + 2 * look.edge, corner);
    g.fillStyle(look.fill, 1);
    for (const b of bumps) g.fillCircle(b.x, b.y, b.r);
    g.fillRoundedRect(-bodyW / 2, top, bodyW, bodyH, corner);
    const line = this.label(0, top + 10, spec.line, { fontSize: '20px', fontStyle: 'bold', color: '#f8fafc' }).setOrigin(0.5, 0);
    const tip = this
      .label(0, top + 10 + 26 + BADGE_R + BADGE_ROOM + d + 8, '', { fontSize: '12px', color: '#cbd5e1', align: 'center', wordWrap: { width: bodyW - 24 }, lineSpacing: 2 })
      .setOrigin(0.5, 0);
    th.tip = tip;
    const cy = top + 10 + 26 + BADGE_R + BADGE_ROOM + d / 2;
    th.bubbles = th.choices.map((u, i) => this.thinkChoice(u, i, (i - (th.choices.length - 1) / 2) * (d + THINK_CHOICE_GAP), cy, d));
    const front = this.add.container(0, 0, [g, line, tip, ...th.bubbles]);
    const cloud = this.add.container(ax, ay, [...backs, front]);
    th.stack = behind;
    if (th.forward) {
      // A pick made: the next cloud comes forward from behind.
      th.forward = false;
      front.setPosition(step, -step).setAlpha(0.6);
      this.tweens.add({ targets: front, x: 0, y: 0, alpha: 1, duration: THINK_FORWARD_MS, ease: 'Cubic.Out' });
    }
    th.cloud = cloud;
    th.line = line;
    th.at = { x: ax, y: ay };
    // The trail: dots rising from the core's head to the cloud, bigger as they go.
    const trail = this.add.graphics();
    THINK_DOTS.forEach((r, i) => {
      const k = (i + 1) / (THINK_DOTS.length + 1);
      const x = Phaser.Math.Linear(cx, ax, k);
      const y = Phaser.Math.Linear(head - 4, ay + bump * 0.4, k);
      trail.fillStyle(colour, 1).fillCircle(x, y, r + look.edge).fillStyle(look.fill, 1).fillCircle(x, y, r);
    });
    th.trail = trail;
    if (!th.risen) {
      // It rises: the trail first, then the cloud swelling out of it.
      th.risen = true;
      trail.setAlpha(0);
      cloud.setAlpha(0).setScale(0.5);
      this.tweens.add({ targets: trail, alpha: 1, duration: 160 });
      this.tweens.add({ targets: cloud, alpha: 1, scale: 1, delay: 120, duration: THINK_RISE_MS, ease: 'Back.Out' });
    }
    return [trail, cloud, this.versionLabel()];
  }

  /** One choice in the cloud: a round bubble in its tree's colour, its name and what it does, and its icon badge on top. */
  private thinkChoice(u: Upgrade, i: number, x: number, y: number, d: number) {
    const th = this.thought!;
    const colour = u.trait ? TRAIT_COLOURS[u.trait] : CARD_PLAIN;
    const big = d >= 140;
    const bubble = this.add.circle(0, 0, d / 2, THINK_CHOICE_FILL).setStrokeStyle(2, colour);
    const name = this.label(0, 0, u.name, { fontSize: big ? '15px' : '14px', fontStyle: 'bold', color: '#f8fafc', align: 'center', wordWrap: { width: d * 0.8 } }).setOrigin(0.5, 0);
    const desc = this.label(0, 0, u.desc, { fontSize: big ? '13px' : '12px', color: hexOf(colour), align: 'center', wordWrap: { width: d * 0.76 }, lineSpacing: 1 }).setOrigin(0.5, 0);
    // The words sit a little below the middle, clear of the badge; centred when they fill the bubble.
    const words = name.height + 3 + desc.height;
    name.setY(Phaser.Math.Clamp((d * 0.8 - words) / 2, 0, 4) - words / 2);
    desc.setY(name.y + name.height + 3);
    const group = this.add.container(x, y, [bubble, name, desc, ...this.cardBadge(0, -d / 2, u.icon, colour)]).setData('y', y);
    bubble.setInteractive({ hitArea: new Phaser.Geom.Circle(d / 2, d / 2, d / 2), hitAreaCallback: Phaser.Geom.Circle.Contains, useHandCursor: true });
    // Lit, it fills with its colour, its edge thickens and it swells; the others fade (Max, 2026-11-27: "make it obvious").
    const light = (on: boolean, any: boolean) => {
      bubble.setFillStyle(on ? mix(THINK_CHOICE_FILL, colour, THINK_LIT_FILL) : THINK_CHOICE_FILL).setStrokeStyle(on ? THINK_LIT_EDGE : 2, colour);
      // (Its words go white on the lit fill, to stay readable.)
      desc.setColor(on ? '#f8fafc' : hexOf(colour));
      this.tweens.killTweensOf(group);
      this.tweens.add({ targets: group, scale: on ? THINK_LIT_SCALE : 1, alpha: on || !any ? 1 : THINK_UNLIT_ALPHA, duration: THINK_LIT_MS, ease: 'Back.Out' });
    };
    const f: Focusable = { target: bubble, press: () => this.takeThought(i), plain: false, colour, width: 2, show: () => th.tip?.setText(u.tip.toLowerCase()), light };
    this.focusables.push(f);
    let armed = false;
    let focusedAtDown = -1;
    bubble.on('pointerdown', (p: Phaser.Input.Pointer) => {
      armed = p.button === 0 && this.time.now - this.menuOpenedAt > MENU_ARM_MS;
      focusedAtDown = this.focused;
    });
    bubble.on('pointerout', () => (armed = false));
    bubble.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (!armed) return;
      armed = false;
      const at = this.focusables.indexOf(f);
      // On a phone the first tap lights a choice and shows its words; a tap on the lit one takes it.
      if (p.wasTouch && focusedAtDown !== at) return this.focus(at);
      this.takeThought(i);
    });
    bubble.on('pointerover', (p: Phaser.Input.Pointer) => {
      if (!p.wasTouch) this.focus(this.focusables.indexOf(f));
    });
    return group;
  }

  /** A choice taken: the game applies it, it floats into the core, and three new ones come (or, with the bank spent, the cloud sinks). */
  private takeThought(i: number) {
    const th = this.thought;
    const u = th?.choices[i];
    if (!th || !u || th.sinking) return;
    sfx.click();
    th.spec.pick(u);
    th.done++;
    const from = th.bubbles[i]?.getBounds();
    const core = th.spec.core();
    if (from) {
      const mote = this.add.circle(from.centerX, from.centerY, from.width / 2, u.trait ? TRAIT_COLOURS[u.trait] : CARD_PLAIN, 0.7).setDepth(205);
      this.tweens.add({ targets: mote, x: core.x * this.w, y: core.y * this.h, scale: 0.08, alpha: 0.2, duration: 380, ease: 'Cubic.In', onComplete: () => mote.destroy() });
    }
    if (th.done >= th.spec.picks) return this.sinkThought();
    th.choices = th.spec.roll();
    this.focusAt = null;
    this.menuOpenedAt = this.time.now;
    th.forward = true;
    this.buildMenu();
  }

  /** The last pick made: the cloud sinks back into the core's head, then the game takes over again. */
  private sinkThought() {
    const th = this.thought!;
    th.sinking = true;
    if (th.cloud) this.tweens.add({ targets: th.cloud, scale: 0.2, alpha: 0, x: th.spec.core().x * this.w, y: th.at.y + THINK_TRAIL, duration: THINK_SINK_MS, ease: 'Cubic.In' });
    if (th.trail) this.tweens.add({ targets: th.trail, alpha: 0, duration: THINK_SINK_MS });
    this.time.delayedCall(THINK_SINK_MS, () => {
      if (this.thought === th) this.thought = undefined;
      this.closeMenu();
      th.spec.done();
    });
  }

  /** The cloud's motion while it's up: phase's bobs and its choices drift; rage's trembles, its line shaking. Brace's holds still. */
  private moveThought() {
    const th = this.thought;
    if (!th?.cloud?.active || th.sinking) return;
    const t = this.time.now;
    if (th.spec.trait === 'rage') {
      th.cloud.setPosition(th.at.x + Phaser.Math.FloatBetween(-0.8, 0.8), th.at.y + Phaser.Math.FloatBetween(-0.8, 0.8));
      th.line?.setAngle(Phaser.Math.FloatBetween(-3, 3));
    } else if (th.spec.trait === 'calm') {
      th.cloud.y = th.at.y + Math.sin(t / 650) * 3;
      th.bubbles.forEach((b, i) => (b.y = (b.getData('y') as number) + Math.sin(t / 820 + i * 2.1) * 2));
    }
  }

  /** A row of cards under a title; picking one closes the screen. */
  showCards<T extends CardFace>(title: string, cards: T[], onPick: (card: T) => void) {
    this.openMenu(() => this.cardItems(title, cards, onPick));
  }

  private cardItems<T extends CardFace>(title: string, choices: T[], onPick: (card: T) => void) {
    const { w, h } = this;
    const items: Phaser.GameObjects.GameObject[] = [this.title(title, h * 0.13)];
    const cardW = Math.min(230, (w - PAD * 2 - 32) / 3);
    const cardH = Math.min(230, h * 0.62);
    const top = h * 0.57 - cardH / 2;
    choices.forEach((u, i) => {
      const x = w / 2 + (i - (choices.length - 1) / 2) * (cardW + 16);
      // Each card wears the colour of the tree it grows, like the shop's.
      const colour = u.trait ? TRAIT_COLOURS[u.trait] : CARD_PLAIN;
      const card = this.add.rectangle(x, top + cardH / 2, cardW, cardH, 0x1e293b).setStrokeStyle(2, colour);
      const name = this.label(x, top + 14 + BADGE_ROOM, u.name, { fontSize: '19px', fontStyle: 'bold', color: '#f8fafc' }).setOrigin(0.5, 0);
      // What it does, then what it is in plain words.
      const desc = this
        .label(x, top + 46 + BADGE_ROOM, u.desc, { fontSize: '15px', color: hexOf(colour), align: 'center', wordWrap: { width: cardW - 24 } })
        .setOrigin(0.5, 0);
      const tip = this
        .label(x, desc.y + desc.height + 10, u.tip ?? '', { fontSize: '13px', color: '#cbd5e1', align: 'center', wordWrap: { width: cardW - 24 }, lineSpacing: 2 })
        .setOrigin(0.5, 0);
      this.makeButton(card, () => onPick(u), false, true);
      items.push(card, name, desc, tip, ...this.cardBadge(x, top, u.icon, colour));
    });
    items.push(this.versionLabel());
    return items;
  }

  /** A round badge on a card's top edge holding the icon for what the card does, in the card's colour. */
  private cardBadge(x: number, y: number, icon: CardIcon | undefined, colour: number, alpha = 1): Phaser.GameObjects.GameObject[] {
    if (!icon) return [];
    const ring = this.add.circle(x, y, BADGE_R, 0x0f172a).setStrokeStyle(2, colour, alpha);
    const mark = this.add.image(x, y, `icon-${icon}`).setDisplaySize(BADGE_ICON, BADGE_ICON).setTint(colour).setAlpha(alpha);
    return [ring, mark];
  }

  /** The shop between waves: the offers, a reroll, and the way on. Buying or rerolling redraws it in place. */
  showShop(view: () => ShopView, act: ShopActions) {
    this.openMenu(() => this.shopItems(view(), act));
  }

  private shopItems(v: ShopView, act: ShopActions) {
    const { w, h } = this;
    const n = Math.max(1, v.offers.length);
    const cardW = Math.min(210, (w - PAD * 2 - SHOP_GAP * (n - 1)) / n);
    const cardH = Math.min(250, h - SHOP_CARD_ROOM);
    const top = Math.max(SHOP_TOP_MIN, (h - cardH) / 2 - 10);
    const span = n * cardW + (n - 1) * SHOP_GAP;
    const redraw = () => this.buildMenu();
    // No title: "shop" isn't a word from the game's world (Max, 2026-11-25). The offers speak for themselves.
    const items: Phaser.GameObjects.GameObject[] = [];
    v.offers.forEach((o, i) => {
      const x = w / 2 + (i - (n - 1) / 2) * (cardW + SHOP_GAP);
      const y = top + cardH / 2;
      // Bought: an empty place.
      if (!o) return items.push(this.add.rectangle(x, y, cardW, cardH, 0x0f172a, 0.5).setStrokeStyle(1, 0x334155));
      const afford = v.gems >= o.price;
      // Each card wears the colour of the trait it leans to.
      const colour = o.trait ? TRAIT_COLOURS[o.trait] : CARD_PLAIN;
      const hex = hexOf(colour);
      const wrap = { width: cardW - 20 };
      const card = this.add.rectangle(x, y, cardW, cardH, 0x1e293b).setStrokeStyle(2, colour, afford ? 1 : 0.35);
      const name = this.label(x, top + 12 + BADGE_ROOM, o.name, { fontSize: '17px', fontStyle: 'bold', color: '#f8fafc', align: 'center', wordWrap: wrap }).setOrigin(0.5, 0);
      const desc = this.label(x, name.y + name.height + 8, o.desc, { fontSize: '14px', color: hex, align: 'center', wordWrap: wrap }).setOrigin(0.5, 0);
      const tip = this.label(x, desc.y + desc.height + 8, o.tip, { fontSize: '12px', color: '#cbd5e1', align: 'center', wordWrap: wrap, lineSpacing: 2 }).setOrigin(0.5, 0);
      const price = this
        .label(x, top + cardH - 12, `${o.price} gems`, { fontSize: '16px', fontStyle: 'bold', color: afford ? '#4ade80' : '#64748b' })
        .setOrigin(0.5, 1);
      // On a small screen the plain-words line gives way rather than run into the price.
      tip.setVisible(tip.y + tip.height < price.y - price.height - 6);
      if (!afford) for (const t of [name, desc, tip]) t.setAlpha(0.5);
      this.makeButton(card, () => {
        if (act.buy(i)) sfx.gem();
        redraw();
      }, true, true);
      items.push(card, name, desc, tip, price, ...this.cardBadge(x, top, o.icon, colour, afford ? 1 : 0.4));
    });
    // Underneath: what you have, a reroll, and the next wave.
    const by = top + cardH + 40;
    const purse = this.label(w / 2 - span / 2, by, `${v.gems} gems`, { fontSize: '20px', fontStyle: 'bold', color: '#4ade80' }).setOrigin(0, 0.5);
    const gem = this.add.image(purse.x + purse.width + 8 + PURSE_GEM / 2, by, 'gem').setDisplaySize(PURSE_GEM, PURSE_GEM).setTint(v.gemTint);
    this.spinners.push(gem);
    items.push(purse, gem);
    const canReroll = v.gems >= v.reroll;
    items.push(
      ...this.menuButton(`reroll · ${v.reroll} gems`, by, () => {
        if (act.reroll()) sfx.click();
        redraw();
      }, { dx: 0.001, quiet: !canReroll, keepOpen: true, height: 44, tip: 'New offers. Costs more each time.' }),
      ...this.menuButton('next wave', by, () => act.next(), { dx: span / 2 - 90, height: 44, tip: 'The next wave starts.' }),
      this.versionLabel(this.h - 3),
    );
    return items;
  }

  /** `onAgain` starts the next run right after orientation, as the same core; `onStart` goes back to the very beginning. */
  showGameOver(s: HudState, newBest: boolean, onAgain: (() => void) | null, onStart: () => void) {
    const text = `Survived ${clock(s.elapsed)}  ·  Level ${s.level}  ·  ${s.kills} ${s.hell ? 'kills' : 'souls'}`;
    const best = bestRun();
    // The best run doesn't remember which way it went, so its count is left out.
    const bestText = newBest ? 'New best!' : best ? `Best ${clock(best.time)}  ·  Level ${best.level}` : '';
    this.openMenu(() => {
      const { w, h } = this;
      const summary = this.label(w / 2, h * 0.43, text, { fontSize: '18px', color: '#cbd5e1' }).setOrigin(0.5);
      const record = this
        .label(w / 2, h * 0.51, bestText, { fontSize: '15px', color: newBest ? '#fbbf24' : '#94a3b8' })
        .setOrigin(0.5);
      const y = h * 0.64;
      // Each button's caption under it (CAPTIONS), wrapped to the button's width.
      const under = (text: string, dx: number) => this.caption(text, w / 2 + dx, y + MENU_BUTTON_H / 2 + CAPTION_GAP, 180);
      return [
        this.title('Game over', h * 0.28),
        summary,
        record,
        // The same three words as the pause menu (Max, 2026-11-25). Without a core to go back in as, reorient and retire.
        ...(onAgain
          ? [
              ...this.menuButton('resume', y, onAgain, { dx: -PAIR_OFFSET * 2, tip: 'Straight back in as the same core, skipping orientation.' }),
              under(CAPTIONS.over.resume, -PAIR_OFFSET * 2),
              ...this.menuButton('reorient', y, onStart, { dx: 0.001, quiet: true, tip: 'Through orientation again. You could become something else.' }),
              under(CAPTIONS.over.reorient, 0),
              ...this.exitButton(y, PAIR_OFFSET * 2, 'retire'),
              under(CAPTIONS.over.retire, PAIR_OFFSET * 2),
            ]
          : [
              ...this.menuButton('reorient', y, onStart, { dx: -PAIR_OFFSET, tip: 'Through orientation again. You could become something else.' }),
              under(CAPTIONS.over.reorient, -PAIR_OFFSET),
              ...this.exitButton(y, PAIR_OFFSET, 'retire'),
              under(CAPTIONS.over.retire, PAIR_OFFSET),
            ]),
        // The version, as on every other menu.
        this.versionLabel(),
      ];
    });
  }

  showPause(onResume: () => void, onRestart: () => void) {
    // The power button, as it showed in play (openMenu hides it), comes up over the menu to be dragged.
    const power = this.ability.visible;
    const named = this.abilityCaption.visible;
    this.openMenu(() => {
      const { w, h } = this;
      // Behind it all, over the dimmed game: the stars (drawn each frame in update).
      this.stars = this.add.graphics();
      this.starfield.draw(this.stars, w, h, this.starTravel);
      // Each button's caption under it (CAPTIONS). Where they fit, the buttons keep their places. On a short
      // screen (a phone) the two rows close up between the title and the heads-up line, shrinking a little if need be.
      const capResume = this.caption(CAPTIONS.pause.resume, w / 2, 0, 200);
      const capReorient = this.caption(CAPTIONS.pause.reorient, w / 2 - PAIR_OFFSET, 0, 180);
      const capRetire = this.caption(CAPTIONS.pause.retire, w / 2 + PAIR_OFFSET, 0, 180);
      const c1 = capResume.height;
      const c2 = Math.max(capReorient.height, capRetire.height);
      const top = h * 0.25 + 24;
      const bottom = h * 0.8 - 8;
      let bh = MENU_BUTTON_H;
      let y1 = h * 0.47;
      let y2 = h * 0.68;
      const fits = y1 + bh / 2 + CAPTION_GAP + c1 + CAPTION_ROOM <= y2 - bh / 2 && y2 + bh / 2 + CAPTION_GAP + c2 <= bottom;
      if (!fits) {
        const words = 2 * CAPTION_GAP + c1 + c2 + CAPTION_ROOM;
        bh = Phaser.Math.Clamp((bottom - top - words) / 2, MENU_BUTTON_MIN_H, MENU_BUTTON_H);
        y1 = top + Math.max(0, (bottom - top - words - 2 * bh) / 2) + bh / 2;
        y2 = y1 + bh / 2 + CAPTION_GAP + c1 + CAPTION_ROOM + bh / 2;
      }
      capResume.setY(y1 + bh / 2 + CAPTION_GAP);
      capReorient.setY(y2 + bh / 2 + CAPTION_GAP);
      capRetire.setY(y2 + bh / 2 + CAPTION_GAP);
      return [
        this.stars,
        this.title('Paused', h * 0.25),
        ...this.menuButton('Resume', y1, onResume, { tip: 'Back to it. Esc, P and Space do the same.', height: bh }),
        capResume,
        // Only resume is teal; reorient and retire are the quieter pair, as on the death screen (Max, 2026-11-26).
        ...this.menuButton('reorient', y2, onRestart, { dx: -PAIR_OFFSET, quiet: true, tip: 'Give up this run and start over from orientation.', height: bh }),
        capReorient,
        // Max, 2026-11-25: "it should say resume reorient and retire".
        ...this.exitButton(y2, PAIR_OFFSET, 'retire', bh),
        capRetire,
        ...this.resumeCorner(onResume),
        ...this.soundButton(),
        ...(devOn() ? [...this.devShotgunButton(), ...this.devFlareButton()] : []),
        this.label(this.w / 2, h * 0.8, HEADS_UP, { fontSize: '11px', color: '#64748b', wordWrap: { width: Math.min(520, this.w - 2 * PAD) }, align: 'center' }).setOrigin(0.5, 0),
        this.versionLabel(),
        // Developer extra (only with `?dev`): how fast it's running and on what, for chasing down lag.
        ...(devOn() ? [this.label(PAD, this.h - 14, this.speedReadout(), { fontSize: '11px', color: '#475569' }).setOrigin(0, 1)] : []),
      ];
    });
    this.liftPower(power, named);
  }

  /**
   * The version, small in the bottom-right corner of the pause menu, level-ups and the shop (Max,
   * 2026-11-26: "I want to see the version numbers"). The shop's buttons sit low on a phone, so there
   * it hugs the bottom edge.
   */
  private versionLabel(bottom = this.h - 14) {
    return this.label(this.w - PAD, bottom, `v${__APP_VERSION__} · ${__APP_COMMIT__}`, { fontSize: '11px', color: '#475569' }).setOrigin(1, 1);
  }

  /** Flips mute and saves it. Bound to M, and to the button on the pause menu. */
  toggleSound() {
    setMuted(!isMuted());
    refreshMusic();
    sfx.click();
    if (this.menu) this.buildMenu();
  }

  /** Frames per second, the size being drawn, and the graphics device doing it. */
  private speedReadout() {
    const r = this.game.renderer;
    let device = 'canvas';
    if (r instanceof Phaser.Renderer.WebGL.WebGLRenderer) {
      const info = r.gl.getExtension('WEBGL_debug_renderer_info');
      device = String(r.gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : r.gl.RENDERER));
    }
    return `${Math.round(this.game.loop.actualFps)} fps  ·  ${this.scale.width}x${this.scale.height}  ·  ${device}`;
  }

  /** Top-right of the pause menu, exactly where the pause button sits: the thumb that paused resumes. */
  private resumeCorner(onResume: () => void) {
    const x = this.w - PAD - 22;
    const y = PAD + 14;
    const btn = this.add.rectangle(x, y, 44, 44, 0x1e293b, 0.7).setStrokeStyle(2, 0x5eead4);
    const icon = this.add.graphics().fillStyle(0xe2e8f0).fillTriangle(x - 6, y - 10, x - 6, y + 10, x + 10, y);
    this.makeButton(btn, onResume);
    this.tip(btn, 'Back to it.');
    return [btn, icon];
  }

  /** Top-left corner of the pause menu. */
  private soundButton() {
    const x = PAD + 60;
    const y = PAD + 14;
    const btn = this.add.rectangle(x, y, 120, 44, 0x1e293b).setStrokeStyle(2, 0x475569);
    const label = this.label(x, y, isMuted() ? 'Sound: off' : 'Sound: on', { fontSize: '16px', color: '#cbd5e1' }).setOrigin(0.5);
    this.makeButton(btn, () => this.toggleSound(), true);
    this.tip(btn, 'All sound, on or off. M does the same.');
    return [btn, label];
  }

  /** Developer extra (only with `?dev`): right of the background button, the auto shotgun on or off. Saved, so every run starts with it. */
  private devShotgunButton() {
    const x = PAD + 60 + 440;
    const y = PAD + 14;
    const btn = this.add.rectangle(x, y, 120, 44, 0x1e293b).setStrokeStyle(2, 0x475569);
    const label = this.label(x, y, devShotgunOn() ? 'Shotgun: on' : 'Shotgun: off', { fontSize: '16px', color: '#cbd5e1' }).setOrigin(0.5);
    this.makeButton(
      btn,
      () => {
        setDevShotgun(!devShotgunOn());
        this.onDevShotgun?.(devShotgunOn());
        sfx.click();
        if (this.menu) this.buildMenu();
      },
      true,
    );
    return [btn, label];
  }

  /** Developer extra (only with `?dev`): right of the shotgun switch, the flare on or off. Saved. */
  private devFlareButton() {
    const x = PAD + 60 + 570;
    const y = PAD + 14;
    const btn = this.add.rectangle(x, y, 120, 44, 0x1e293b).setStrokeStyle(2, 0x475569);
    const label = this.label(x, y, devFlareOn() ? 'Flare: on' : 'Flare: off', { fontSize: '16px', color: '#cbd5e1' }).setOrigin(0.5);
    this.makeButton(
      btn,
      () => {
        setDevFlare(!devFlareOn());
        this.onDevFlare?.(devFlareOn());
        sfx.click();
        if (this.menu) this.buildMenu();
      },
      true,
    );
    return [btn, label];
  }

  /** Dev builds only: a small line at the top showing what the tutorial noticed. */
  showDebug(text: string) {
    if (!import.meta.env.DEV) return;
    this.debugText ??= this.label(0, 12, '', { fontSize: '12px', color: '#94a3b8' }).setOrigin(0.5, 0).setDepth(300);
    this.debugText.setText(text).setPosition(this.w / 2, 12);
    console.info('[tutorial]', text);
  }

  /** Shows the pause and fullscreen buttons plainly, then lets them fade back. They still work while faded. */
  private wakeCorner() {
    // While a menu is open the fullscreen button simply stays lit.
    if (this.menu) return;
    const buttons = [this.pauseBtn, ...(this.fsBtn ? [this.fsBtn] : [])];
    this.tweens.killTweensOf(buttons);
    for (const b of buttons) b.setAlpha(1);
    this.cornerTimer?.remove();
    this.cornerTimer = this.time.delayedCall(CORNER_AWAKE_MS, () => this.tweens.add({ targets: buttons, alpha: CORNER_REST_ALPHA, duration: 700 }));
  }

  closeMenu() {
    this.keyHook = null;
    this.board = null;
    this.hideTip();
    this.lowerPower();
    this.menu?.destroy();
    this.menu = this.menuBuild = undefined;
    this.focusables = [];
    this.focused = -1;
    this.focusAt = null;
    this.pauseBtn.setVisible(true);
    this.fsBtn?.setDepth(150);
    this.wakeCorner();
    if (this.sticks) this.sticks.enabled = true;
  }

  /** Leaves the game for the site. Sits to the right of another button, styled quieter. */
  private exitButton(y: number, dx = PAIR_OFFSET, text = 'Exit to site', height?: number) {
    return this.menuButton(text, y, () => window.location.assign(SITE_URL), { dx, quiet: true, tip: 'Leave the game for the games page.', height });
  }

  /** A small caption under a button, centred and wrapped to the button's width (see CAPTIONS). */
  private caption(text: string, x: number, top: number, width: number) {
    return this
      .label(x, top, text, { fontSize: `${CAPTION_SIZE}px`, color: '#94a3b8', align: 'center', wordWrap: { width: width - 12 }, lineSpacing: 1 })
      .setOrigin(0.5, 0);
  }

  private menuButton(
    text: string,
    y: number,
    action: () => void,
    opts: { dx?: number; quiet?: boolean; tip?: string; keepOpen?: boolean; height?: number } = {},
  ) {
    const x = this.w / 2 + (opts.dx ?? 0);
    const width = opts.dx ? 180 : 200;
    const btn = this.add.rectangle(x, y, width, opts.height ?? MENU_BUTTON_H, 0x1e293b).setStrokeStyle(2, opts.quiet ? 0x475569 : 0x5eead4);
    const label = this.label(x, y, text, { fontSize: '20px', color: opts.quiet ? '#cbd5e1' : '#f8fafc' }).setOrigin(0.5);
    this.makeButton(btn, action, opts.keepOpen);
    if (opts.tip) this.tip(btn, opts.tip);
    return [btn, label];
  }

  /** Desktop: resting the mouse on `target` explains it. (Phones have no hover; cards and the power carry their own explanations.) */
  private tip<T extends Phaser.GameObjects.GameObject>(target: T, text: TipText | (() => TipText)) {
    if (this.sys.game.device.input.touch) return target;
    target.on('pointerover', (p: Phaser.Input.Pointer) => {
      const zoom = this.cameras.main.zoom;
      this.showTip(typeof text === 'function' ? text() : text, p.x / zoom, p.y / zoom);
    });
    target.on('pointerout', () => this.hideTip());
    return target;
  }

  /** A small box of explanation just below (x, y), kept on screen, with a bold title if it has one. With `seconds` it goes away by itself. */
  showTip(tip: TipText, x: number, y: number, seconds?: number) {
    this.hideTip();
    const { title, text } = typeof tip === 'string' ? { title: '', text: tip } : tip;
    if (!text) return;
    const head = title ? this.label(10, 7, title, { fontSize: '14px', fontStyle: 'bold', color: '#f8fafc' }) : null;
    const label = this.label(10, head ? head.y + head.height + 3 : 7, text, { fontSize: '13px', color: '#e2e8f0', wordWrap: { width: 250 }, lineSpacing: 2 });
    const w = Math.max(label.width, head?.width ?? 0) + 20;
    const h = label.y + label.height + 7;
    const bg = this.add.rectangle(0, 0, w, h, 0x0b1222, 0.95).setOrigin(0).setStrokeStyle(1, 0x475569);
    const bx = Phaser.Math.Clamp(x + 14, 8, Math.max(8, this.w - w - 8));
    const by = y + 20 + h > this.h - 8 ? y - h - 12 : y + 20;
    this.tipBox = this.add.container(bx, by, head ? [bg, head, label] : [bg, label]).setDepth(400);
    if (seconds) this.tipTimer = this.time.delayedCall(seconds * 1000, () => this.hideTip());
  }

  hideTip() {
    this.tipTimer?.remove();
    this.tipTimer = undefined;
    this.tipBox?.destroy();
    this.tipBox = undefined;
  }

  /** Text rasterised at device resolution, so the zoomed camera doesn't blur it. */
  /** All in-game text is lowercase (a style choice), so it's lowered here rather than at each call. */
  private label(x: number, y: number, text: string, style: Phaser.Types.GameObjects.Text.TextStyle) {
    return this.add.text(x, y, text.toLowerCase(), { fontFamily: FONT, resolution: pixelRatio(), ...style });
  }

  private title(text: string, y: number) {
    return this
      .label(this.w / 2, y, text, { fontSize: '32px', fontStyle: 'bold', color: '#f8fafc' })
      .setOrigin(0.5);
  }

  /** The online board while it's up (Max, 2026-12-08), and the key handler the menu's own keys give way to. */
  private board: BoardState | null = null;
  private keyHook: ((ev: KeyboardEvent) => boolean) | null = null;

  /** While initials are being typed: the game's own letter keys (M for sound) keep out of the way. */
  get typing() {
    return this.board?.stage === 'initials';
  }

  /**
   * After a death, the online board: your initials first if the run made it (the top 10, overall or in its
   * class), then the board, then `then` (the death screen). With no board to reach, straight to `then`.
   */
  async highScores(run: BoardRun, then: () => void) {
    if (!scoresUrl()) return then();
    const b: BoardState = { run, then, stage: 'asking', tab: 'all', rows: {}, marks: {}, letters: (lastInitials() ?? 'AAA').split(''), at: 0, place: '', note: '', since: 0 };
    this.board = b;
    this.openMenu(() => this.boardBuild(), BOARD_BACKDROP);
    const [all, mine] = await Promise.all([fetchBoard('all'), run.class === 'none' ? Promise.resolve(null) : fetchBoard(run.class)]);
    if (this.board !== b) return;
    if (!all) return this.leaveBoard();
    b.rows.all = all;
    if (run.class !== 'none') b.rows[run.class] = mine;
    const made = makesBoard(run.time, all);
    const madeClass = run.class !== 'none' && !!mine && makesBoard(run.time, mine);
    if (made || madeClass) {
      b.stage = 'initials';
      b.place = made ? `#${placing(run.time, all)}` : `#${placing(run.time, mine!)} ${className(run.class)}`;
    } else b.stage = 'board';
    b.since = this.time.now;
    this.keyHook = (ev) => this.boardKey(ev);
    this.buildMenu();
  }

  /** On to the death screen. */
  private leaveBoard() {
    const b = this.board;
    this.board = null;
    this.keyHook = null;
    b?.then();
  }

  /** Whether the board has been up long enough to take a key or tap (so a held key doesn't skip it). */
  private boardArmed() {
    return !!this.board && this.time.now - this.board.since > MENU_ARM_MS;
  }

  private stepLetter(i: number, by: number) {
    const b = this.board;
    if (b?.stage !== 'initials') return;
    b.letters[i] = String.fromCharCode(((b.letters[i].charCodeAt(0) - 65 + by + 26) % 26) + 65);
    b.at = i;
    b.note = '';
    sfx.click();
    this.buildMenu();
  }

  private async submitInitials() {
    const b = this.board;
    if (b?.stage !== 'initials') return;
    const initials = b.letters.join('');
    if (!initialsAllowed(initials)) {
      b.note = 'TRY OTHER LETTERS';
      return this.buildMenu();
    }
    sfx.click();
    setInitials(initials);
    b.stage = 'board';
    b.since = this.time.now;
    b.rows = { [b.tab]: 'loading' };
    this.buildMenu();
    const placed = await postScore({ ...b.run, initials });
    const tabs: BoardTab[] = b.run.class === 'none' ? ['all'] : ['all', b.run.class];
    const got = await Promise.all(tabs.map((t) => fetchBoard(t)));
    if (this.board !== b) return;
    tabs.forEach((t, i) => (b.rows[t] = got[i]));
    if (placed) {
      if (placed.rank <= BOARD_SIZE) b.marks.all = placed.rank - 1;
      if (b.run.class !== 'none' && placed.classRank <= BOARD_SIZE) b.marks[b.run.class] = placed.classRank - 1;
      b.tab = placed.rank <= BOARD_SIZE || b.run.class === 'none' ? 'all' : b.run.class;
    } else b.note = "COULDN'T SAVE IT";
    this.buildMenu();
  }

  private async showTab(tab: BoardTab) {
    const b = this.board;
    if (b?.stage !== 'board' || b.tab === tab) return;
    b.tab = tab;
    sfx.click();
    if (b.rows[tab] === undefined) {
      b.rows[tab] = 'loading';
      this.buildMenu();
      const rows = await fetchBoard(tab);
      if (this.board !== b) return;
      b.rows[tab] = rows;
    }
    this.buildMenu();
  }

  /** Keys on the board. Typing: letters, the arrows, Backspace, Enter. The board: left and right for the tabs, Enter to go on. */
  private boardKey(ev: KeyboardEvent) {
    const b = this.board;
    if (!b) return false;
    if (b.stage === 'initials') {
      if (/^Key[A-Z]$/.test(ev.code)) {
        b.letters[b.at] = ev.code.slice(3);
        b.at = Math.min(2, b.at + 1);
        b.note = '';
        sfx.click();
        this.buildMenu();
      } else if (ev.code === 'ArrowUp') this.stepLetter(b.at, 1);
      else if (ev.code === 'ArrowDown') this.stepLetter(b.at, -1);
      else if (ev.code === 'ArrowLeft' || ev.code === 'Backspace') {
        b.at = Math.max(0, b.at - 1);
        this.buildMenu();
      } else if (ev.code === 'ArrowRight') {
        b.at = Math.min(2, b.at + 1);
        this.buildMenu();
      } else if ((ev.code === 'Enter' || ev.code === 'NumpadEnter') && this.boardArmed()) this.submitInitials();
    } else if (b.stage === 'board') {
      const i = BOARD_TABS.indexOf(b.tab);
      if (ev.code === 'ArrowLeft' || ev.code === 'KeyA') this.showTab(BOARD_TABS[(i + BOARD_TABS.length - 1) % BOARD_TABS.length]);
      else if (ev.code === 'ArrowRight' || ev.code === 'KeyD') this.showTab(BOARD_TABS[(i + 1) % BOARD_TABS.length]);
      else if (['Enter', 'NumpadEnter', 'Space', 'Escape'].includes(ev.code) && this.boardArmed()) this.leaveBoard();
    }
    return true;
  }

  /** The board's scale: 1 on a phone held sideways (390 high), more on a taller screen. */
  private get boardScale() {
    return Math.max(1, Math.min(2, Math.floor((this.h / 390) * 4) / 4));
  }

  /** A height laid out for a 390-high screen, placed on this one. */
  private by(y: number) {
    return (y / 390) * this.h;
  }

  /**
   * A line of the board's pixel font (pixelfont.ts) with its top at y, drawn at the screen's own resolution
   * with hard edges: each font pixel `px` points wide. `originX` 0.5 centres it on x, 0 starts it there, 1 ends it there.
   */
  private pixel(x: number, y: number, text: string, px: number, colour: string, originX = 0.5) {
    const r = this.cameras.main.zoom;
    const d = Math.max(1, Math.round(px * r));
    const key = `pixel:${d}:${colour}:${text}`;
    if (!this.textures.exists(key)) {
      const t = this.textures.createCanvas(key, Math.max(1, pixelWidth(text, d)), GLYPH_H * d);
      if (t) {
        drawPixelText(t.getContext(), text, 0, 0, d, colour);
        t.refresh();
        t.setFilter(Phaser.Textures.FilterMode.NEAREST);
      }
    }
    const img = this.add.image(0, Math.round(y * r) / r, key).setScale(1 / r).setOrigin(originX, 0);
    return img.setX(Math.round((x - img.displayWidth * originX) * r) / r + img.displayWidth * originX);
  }

  /** An invisible place to tap (or click): `action` runs when a press starts and ends on it. */
  private hitArea(x: number, y: number, w: number, h: number, action: () => void) {
    const zone = this.add.rectangle(x, y, w, h, 0x000000, 0.001);
    this.makeButton(zone, action, true);
    return zone;
  }

  private boardBuild(): Phaser.GameObjects.GameObject[] {
    const b = this.board;
    if (!b) return [];
    const s = this.boardScale;
    if (b.stage === 'asking') return [this.pixel(this.w / 2, this.by(150), 'GAME OVER', 5 * s, BOARD_WHITE)];
    return b.stage === 'initials' ? this.initialsBuild(b, s) : this.tableBuild(b, s);
  }

  /** Three letters, each with an arrow above (the next letter) and below (the one before), and OK. */
  private initialsBuild(b: BoardState, s: number) {
    const { w } = this;
    const run = b.run;
    const out: Phaser.GameObjects.GameObject[] = [this.pixel(w / 2, this.by(26), 'GAME OVER', 5 * s, BOARD_WHITE)];
    // The run, its class in its colour.
    const stats = this.pixel(0, this.by(80), `TIME ${clock(run.time)}   LV ${run.level}   `, 2 * s, BOARD_DIM, 0);
    const cls = this.pixel(0, this.by(80), className(run.class), 2 * s, classColour(run.class), 0);
    const left = w / 2 - (stats.displayWidth + cls.displayWidth) / 2;
    stats.setX(left);
    cls.setX(left + stats.displayWidth);
    out.push(stats, cls);
    out.push(this.pixel(w / 2, this.by(112), `NEW HIGH SCORE!  ${b.place}`, 3 * s, BOARD_GOLD));
    out.push(this.pixel(w / 2, this.by(150), 'ENTER YOUR INITIALS', 2 * s, BOARD_WHITE));
    b.letters.forEach((ch, i) => {
      const cx = w / 2 + (i - 1) * 64 * s;
      const lit = i === b.at;
      const up = this.pixel(cx, this.by(180), '^', 4 * s, lit ? BOARD_GOLD : BOARD_DIM);
      const letter = this.pixel(cx, this.by(212), ch, 8 * s, lit ? BOARD_GOLD : BOARD_WHITE);
      const down = this.pixel(cx, this.by(270), 'v', 4 * s, lit ? BOARD_GOLD : BOARD_DIM);
      out.push(up, letter, down);
      if (lit) out.push(this.add.rectangle(cx, letter.y + letter.displayHeight + 6 * s, 44 * s, 4 * s, 0xfbbf24));
      out.push(
        this.hitArea(cx, up.y + up.displayHeight / 2, 56 * s, 36 * s, () => this.stepLetter(i, 1)),
        this.hitArea(cx, letter.y + letter.displayHeight / 2, 56 * s, letter.displayHeight + 8 * s, () => {
          b.at = i;
          this.buildMenu();
        }),
        this.hitArea(cx, down.y + down.displayHeight / 2, 56 * s, 36 * s, () => this.stepLetter(i, -1)),
      );
    });
    if (b.note) out.push(this.pixel(w / 2, this.by(300), b.note, 2 * s, BOARD_RED));
    const okY = this.by(333);
    const ok = this.add.rectangle(w / 2, okY, 84 * s, 34 * s, 0x0b1120, 0.6).setStrokeStyle(2, FOCUS_TEAL);
    this.makeButton(ok, () => this.submitInitials(), true);
    out.push(ok, this.pixel(w / 2, okY - 7 * s, 'OK', 2 * s, BOARD_TEAL));
    return out;
  }

  /** The board: a tab for everyone and one per class, the top 10 (yours in gold), then on to the death screen. */
  private tableBuild(b: BoardState, s: number) {
    const { w, h } = this;
    // Anywhere that isn't a tab goes on.
    const out: Phaser.GameObjects.GameObject[] = [this.hitArea(w / 2, h / 2, w, h, () => this.boardArmed() && this.leaveBoard())];
    out.push(this.pixel(w / 2, this.by(18), 'HIGH SCORES', 4 * s, BOARD_GOLD));
    const tabs = BOARD_TABS.map((t) => this.pixel(0, this.by(64), t === 'all' ? 'ALL' : className(t), 2 * s, t === 'all' ? BOARD_WHITE : classColour(t), 0));
    const gap = 36 * s;
    let x = w / 2 - (tabs.reduce((sum, t) => sum + t.displayWidth, 0) + gap * (tabs.length - 1)) / 2;
    tabs.forEach((img, i) => {
      const tab = BOARD_TABS[i];
      img.setX(x);
      out.push(img, this.hitArea(x + img.displayWidth / 2, img.y + img.displayHeight / 2, img.displayWidth + gap * 0.8, img.displayHeight + 24 * s, () => this.showTab(tab)));
      if (tab === b.tab) out.push(this.add.rectangle(x - 2 * s, img.y + img.displayHeight + 4 * s, img.displayWidth + 4 * s, 2 * s, tab === 'all' ? 0xf8fafc : TRAIT_COLOURS[tab]).setOrigin(0, 0));
      else img.setAlpha(0.6);
      x += img.displayWidth + gap;
    });
    // RANK NAME CLASS LV TIME; the level and time line up on their right.
    const col = { rank: 0, name: 76, cls: 150, lv: 284, time: 376 };
    const left = w / 2 - (col.time * s) / 2;
    const at = (c: number) => left + c * s;
    out.push(
      this.pixel(at(col.rank), this.by(98), 'RANK', 2 * s, BOARD_DIM, 0),
      this.pixel(at(col.name), this.by(98), 'NAME', 2 * s, BOARD_DIM, 0),
      this.pixel(at(col.cls), this.by(98), 'CLASS', 2 * s, BOARD_DIM, 0),
      this.pixel(at(col.lv), this.by(98), 'LV', 2 * s, BOARD_DIM, 1),
      this.pixel(at(col.time), this.by(98), 'TIME', 2 * s, BOARD_DIM, 1),
    );
    const rows = b.rows[b.tab];
    const say = (text: string) => out.push(this.pixel(w / 2, this.by(190), text, 2 * s, BOARD_DIM));
    if (rows === undefined || rows === 'loading') say('LOADING...');
    else if (rows === null) say("CAN'T REACH THE BOARD");
    else if (!rows.length) say('NO SCORES YET');
    else
      rows.forEach((score, i) => {
        const y = this.by(122 + i * 21);
        const ink = b.marks[b.tab] === i ? BOARD_GOLD : BOARD_WHITE;
        out.push(
          this.pixel(at(col.rank), y, ORDINALS[i], 2 * s, ink, 0),
          this.pixel(at(col.name), y, score.initials, 2 * s, ink, 0),
          this.pixel(at(col.cls), y, className(score.class), 2 * s, classColour(score.class), 0),
          this.pixel(at(col.lv), y, String(score.level), 2 * s, ink, 1),
          this.pixel(at(col.time), y, clock(score.time), 2 * s, ink, 1),
        );
        if (b.marks[b.tab] === i) out.push(this.pixel(at(col.time) + 12 * s, y, '<', 2 * s, BOARD_GOLD, 0));
      });
    if (b.note) out.push(this.pixel(w / 2, this.by(334), b.note, 2 * s, BOARD_RED));
    out.push(this.pixel(w / 2, this.by(352), this.sys.game.device.input.touch ? 'TAP TO GO ON' : 'CLICK TO GO ON', 2 * s, BOARD_DIM));
    return out;
  }

  private openMenu(build: () => Phaser.GameObjects.GameObject[], dim: MenuDim = MENU_DIM) {
    this.keyHook = null;
    this.menuDim = dim;
    this.lowerPower();
    this.dismissHint();
    this.sticks?.reset();
    if (this.sticks) this.sticks.enabled = false;
    this.pauseBtn.setVisible(false);
    // Fullscreen stays in reach on every menu: shown plainly, above the dimmed screen.
    this.cornerTimer?.remove();
    if (this.fsBtn) {
      this.tweens.killTweensOf([this.pauseBtn, this.fsBtn]);
      this.fsBtn.setDepth(210).setAlpha(1);
    }
    this.ability.setVisible(false);
    this.abilityCaption.setVisible(false);
    this.menuBuild = build;
    this.menuOpenedAt = this.time.now;
    this.focusAt = null;
    this.buildMenu();
  }

  /** The open menu's buttons, which has the focus, and where it was (so a rebuilt menu keeps it). */
  private focusables: Focusable[] = [];
  private focused = -1;
  private focusAt: { x: number; y: number } | null = null;

  /** Gives a button the focus: teal (or, for a card, a thicker edge in its colour); every other at rest. */
  private focus(i: number) {
    this.focused = i;
    this.focusables.forEach((f, j) => {
      const on = j === i;
      if (f.light) f.light(on, i >= 0);
      else if (f.plain) f.target.setStrokeStyle(f.width, on ? FOCUS_TEAL : REST_GREY);
      else f.target.setStrokeStyle(on ? f.width + 2 : f.width, f.colour);
    });
    const f = this.focusables[i];
    if (f) this.focusAt = { x: f.target.getBounds().centerX, y: f.target.getBounds().centerY };
    f?.show?.();
  }

  /** Moves the focus to the nearest button in a direction (dx, dy), favouring ones straight that way. */
  private moveFocus(dx: number, dy: number) {
    const from = this.focusables[this.focused]?.target.getBounds();
    if (!from) return this.focus(0);
    let best = -1;
    let bestScore = Infinity;
    this.focusables.forEach((f, i) => {
      if (i === this.focused) return;
      const b = f.target.getBounds();
      const vx = b.centerX - from.centerX;
      const vy = b.centerY - from.centerY;
      const along = vx * dx + vy * dy;
      if (along <= 1) return;
      const score = along + 2 * Math.abs(vx * dy - vy * dx);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    if (best >= 0) this.focus(best);
  }

  /** WASD and the arrows move the focus in the open menu; Enter presses the focused button. */
  private menuKey(ev: KeyboardEvent) {
    // The board takes its own keys (typing initials, its tabs).
    if (this.keyHook?.(ev)) return;
    if (!this.menu || !this.focusables.length) return;
    const dir = MENU_KEYS[ev.code];
    if (dir) return this.moveFocus(dir[0], dir[1]);
    if ((ev.code === 'Enter' || ev.code === 'NumpadEnter') && this.time.now - this.menuOpenedAt > MENU_ARM_MS) this.focusables[this.focused]?.press();
  }

  private buildMenu() {
    if (!this.menuBuild) return;
    this.hideTip();
    this.menu?.destroy();
    const dim = this.add.rectangle(0, 0, this.w, this.h, this.menuDim.colour, this.menuDim.alpha).setOrigin(0);
    this.focusables = [];
    this.menu = this.add.container(0, 0, [dim, ...this.menuBuild()]).setDepth(200);
    // The focus: where it was before a rebuild; on a fresh menu, the first card, else the first teal button. A phone's
    // think starts with nothing lit, so every choice takes two taps (the first lights it).
    const at = this.focusAt;
    const kept = at ? this.focusables.findIndex((f) => Math.hypot(f.target.getBounds().centerX - at.x, f.target.getBounds().centerY - at.y) < 2) : -1;
    const card = this.focusables.findIndex((f) => !f.plain);
    const teal = this.focusables.findIndex((f) => f.colour === FOCUS_TEAL);
    const unlit = this.sys.game.device.input.touch && this.focusables.some((f) => f.light);
    this.focus(kept >= 0 ? kept : unlit ? -1 : card >= 0 ? card : Math.max(0, teal));
  }

  /** Fires only when a press both starts and ends on the button, after the arm delay. */
  private makeButton(target: Phaser.GameObjects.Shape, action: () => void, keepOpen = false, card = false) {
    let armed = false;
    // A keepOpen action rebuilds the menu itself.
    const press = () => {
      if (keepOpen) return action();
      sfx.click();
      this.closeMenu();
      action();
    };
    target.setInteractive({ useHandCursor: true });
    target.on('pointerdown', (p: Phaser.Input.Pointer) => {
      // Left button or touch only.
      armed = p.button === 0 && this.time.now - this.menuOpenedAt > MENU_ARM_MS;
    });
    target.on('pointerout', () => (armed = false));
    target.on('pointerup', () => {
      if (armed) press();
    });
    // In a menu, a button with an edge can take the focus (invisible hit areas can't show it).
    if (!this.menuBuild || !target.isStroked) return;
    const colour = target.strokeColor;
    const f: Focusable = { target, press, plain: !card, colour, width: target.lineWidth };
    this.focusables.push(f);
    target.on('pointerover', () => this.focus(this.focusables.indexOf(f)));
  }

  /** Four corner brackets: pointing out to go fullscreen, pointing in to leave it. */
  private drawFsIcon = () => {
    const g = this.fsIcon?.clear();
    if (!g) return;
    const full = !!document.fullscreenElement;
    const r = 9;
    const arm = 6;
    g.lineStyle(2.5, 0xe2e8f0);
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      // The bracket's corner: at the box corner when expanding, pulled toward the centre when shrinking.
      const cx = sx * (full ? r - arm : r);
      const cy = sy * (full ? r - arm : r);
      const dx = full ? sx * arm : -sx * arm;
      const dy = full ? sy * arm : -sy * arm;
      g.beginPath();
      g.moveTo(cx + dx, cy);
      g.lineTo(cx, cy);
      g.lineTo(cx, cy + dy);
      g.strokePath();
    }
  };

  private dismissHint() {
    if (!this.hint) return;
    const hint = this.hint;
    this.hint = undefined;
    this.tweens.killTweensOf(hint);
    this.tweens.add({ targets: hint, alpha: 0, duration: 400, onComplete: () => hint.destroy() });
  }
}
