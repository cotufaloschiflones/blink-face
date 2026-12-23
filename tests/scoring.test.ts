import { describe, expect, it } from 'vitest';
import { gradeOf, precisionOf, Session } from '../src/game/scoring';

describe('scoring', () => {
  it('drops with distance and tilt', () => {
    expect(precisionOf({ x: 0, y: 0 }, 0)).toBe(100);
    expect(precisionOf({ x: 0, y: 0 }, Math.PI * 2)).toBe(100);
    expect(precisionOf({ x: 0, y: 0.1 }, 0)).toBeGreaterThan(85);
    expect(precisionOf({ x: 0, y: 1 }, 0)).toBeLessThan(5);
    expect(precisionOf({ x: 0, y: 0 }, Math.PI)).toBeLessThan(10);
  });

  it('rewards streaks and takes lives for disasters', () => {
    const s = new Session();
    expect(s.record(100, gradeOf(100))).toBe(100);
    expect(s.record(100, gradeOf(100))).toBe(125);
    expect(s.record(100, gradeOf(100))).toBe(150);
    s.record(0, 'missed');
    expect(s.combo).toBe(0);
    expect(s.lives).toBe(2);
    expect(s.finishLevel(95)).toBe(true);
    expect(s.lives).toBe(3);
    expect(s.finishLevel(95)).toBe(false);
  });
});
