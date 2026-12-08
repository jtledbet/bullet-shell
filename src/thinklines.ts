import type { Trait } from './traits';

/**
 * What the core thinks as the big pause begins (Max's words, 2026-11-27). One is picked at random,
 * never the same twice in a row. To add a line, add it to a list.
 */

/** Any class. */
export const THINK_ANY = ['now what', 'what now', 'useful', "what's this?", 'i wonder'];

/** Rage's swearing: keyboard symbols only. */
export const RAGE_SWEARS = ['$*%@', '#@!*', '%&#!', '@#$%', '!*&#'];

/** Each class's own. */
export const THINK_LINES: Record<Trait | 'none', string[]> = {
  hard: ['ow', 'so tired', 'so it goes', "i'm hungry"],
  calm: ['where was i', 'i have an idea', 'home sounds nice'],
  rage: [...RAGE_SWEARS, 'more', "who's next", 'angry'],
  none: [],
};

/** Every line a core of this class may think. */
export const thinkLines = (trait: Trait | null) => [...THINK_ANY, ...THINK_LINES[trait ?? 'none']];
