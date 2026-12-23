import type { Vec } from '../face/frame';

export type Grade = 'perfect' | 'great' | 'fine' | 'bad' | 'awful' | 'missed';

/** 0-100, from how far (in face units) and how tilted a piece ended up. */
export function precisionOf(offset: Vec, angle: number): number {
  const tilt = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
  const error = Math.hypot(offset.x, offset.y) + tilt * 0.3;
  return Math.round(100 * Math.exp(-((error / 0.42) ** 1.6)));
}

export function gradeOf(precision: number): Exclude<Grade, 'missed'> {
  if (precision >= 92) return 'perfect';
  if (precision >= 75) return 'great';
  if (precision >= 50) return 'fine';
  if (precision >= 25) return 'bad';
  return 'awful';
}

export const MAX_LIVES = 3;
/** Average precision that wins a life back at the end of a level. */
export const EXTRA_LIFE_AT = 90;

/** Score, combo and lives across the levels of one game. */
export class Session {
  score = 0;
  combo = 0;
  lives = MAX_LIVES;
  level = 1;

  /** Apply one piece's result and return the points it earned. */
  record(precision: number, grade: Grade): number {
    if (grade === 'perfect' || grade === 'great') this.combo++;
    else if (grade !== 'fine') this.combo = 0;
    if (grade === 'awful' || grade === 'missed') this.lives = Math.max(0, this.lives - 1);
    const multiplier = 1 + Math.max(0, this.combo - 1) * 0.25;
    const points = Math.round(precision * multiplier);
    this.score += points;
    return points;
  }

  /** Returns true when the level earned a life back. */
  finishLevel(likeness: number): boolean {
    this.level++;
    if (likeness < EXTRA_LIFE_AT || this.lives >= MAX_LIVES) return false;
    this.lives++;
    return true;
  }
}
