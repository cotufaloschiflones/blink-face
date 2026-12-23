export type Twist = 'sway' | 'loose' | 'spin' | 'rise' | 'ghost';
export type LevelName = 'warmup' | 'noGuides' | Twist | 'chaos' | 'free';

export interface Level {
  /** 1-based; 0 in free play. */
  number: number;
  name: LevelName;
  /** Falling speed over the face, in face units per second. */
  speed: number;
  twists: Twist[];
  /** Show outlines where each piece belongs. */
  guides: boolean;
}

const INTRO: Omit<Level, 'number'>[] = [
  { name: 'warmup', speed: 0.75, twists: [], guides: true },
  { name: 'noGuides', speed: 0.9, twists: [], guides: false },
  { name: 'sway', speed: 0.85, twists: ['sway'], guides: false },
  { name: 'loose', speed: 0.8, twists: ['loose'], guides: false },
  { name: 'spin', speed: 0.9, twists: ['spin'], guides: false },
  { name: 'rise', speed: 1.05, twists: ['rise'], guides: false },
  { name: 'ghost', speed: 1, twists: ['ghost'], guides: false },
];

const CHAOS: Twist[][] = [
  ['sway', 'spin'],
  ['rise', 'ghost'],
  ['loose', 'spin'],
  ['sway', 'rise'],
  ['spin', 'ghost'],
  ['loose', 'rise'],
];

const MAX_SPEED = 2.1;

export function getLevel(number: number): Level {
  const intro = INTRO[number - 1];
  if (intro) return { number, ...intro };
  const extra = number - INTRO.length;
  return {
    number,
    name: 'chaos',
    speed: Math.min(1 + extra * 0.08, MAX_SPEED),
    twists: CHAOS[(extra - 1) % CHAOS.length],
    guides: false,
  };
}

export const FREE_PLAY: Level = {
  number: 0,
  name: 'free',
  speed: 0.95,
  twists: [],
  guides: false,
};
