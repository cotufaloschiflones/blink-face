import { describe, expect, it } from 'vitest';
import type { FaceFrame, Vec } from '../src/face/frame';
import { FREE_PLAY, getLevel, type Level } from '../src/game/levels';
import { Round, type RoundEvent, type Surroundings } from '../src/game/round';

const UNIT = 100;
const straight: FaceFrame = {
  origin: { x: 500, y: 400 },
  unit: UNIT,
  ax: { x: 1, y: 0 },
  ay: { x: 0, y: 1 },
};
const around = (home: Vec = { x: 500, y: 400 }): Surroundings => ({
  frame: straight,
  home,
  screenTop: -4,
  screenBottom: 4,
  forehead: -0.9,
  chin: 1.1,
  stageWidth: 1000,
});

function rng(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** Runs a round at 60 fps with a player who acts on every frame. */
function play(
  level: Level,
  player: (round: Round, now: number) => RoundEvent | null | void,
  home: (round: Round, now: number) => Vec = () => ({ x: 500, y: 400 }),
) {
  const round = new Round(level, rng(7));
  const events: RoundEvent[] = [];
  for (let now = 0; now < 120_000 && !round.done; now += 1000 / 60) {
    events.push(...round.update(1 / 60, now, false, () => around(home(round, now))));
    const event = player(round, now);
    if (event) events.push(event);
  }
  return { round, events };
}

/** Drops each piece at its closest approach. */
const sharp = (round: Round, now: number) => {
  const p = round.falling;
  return p && p.time >= p.arrival ? round.drop(now) : null;
};

describe('Round', () => {
  it('drops each of the six pieces once and then ends', () => {
    const { events, round } = play(FREE_PLAY, sharp);
    const placed = events.filter((e) => e.type === 'placed');
    expect(new Set(placed.map((e) => e.id)).size).toBe(6);
    expect(events.at(-1)).toEqual({ type: 'done', likeness: round.likeness });
    expect(round.likeness).toBeGreaterThan(95);
  });

  it('counts pieces nobody stops as missed and still ends', () => {
    const { events, round } = play(FREE_PLAY, () => null);
    expect(events.filter((e) => e.type === 'missed')).toHaveLength(6);
    expect(round.likeness).toBe(0);
    expect(round.placed).toHaveLength(0);
  });

  it('ignores blinks until the piece reaches the face', () => {
    let early = 0;
    play(FREE_PLAY, (round, now) => {
      if (round.falling && !round.falling.armed) {
        expect(round.drop(now)).toBeNull();
        early++;
      }
    });
    expect(early).toBeGreaterThan(0);
  });

  it('leaves the piece where the player sees it, however late the blink is noticed', () => {
    const round = new Round(FREE_PLAY, rng(1));
    let now = 0;
    while (!round.falling || round.falling.time < round.falling.arrival + 0.2) {
      now += 1000 / 60;
      round.update(1 / 60, now, false, () => around());
    }
    const seen = round.falling.offset;
    round.drop(now - 250);
    expect(round.placed[0].offset).toEqual(seen);
  });

  it('ignores a blink that began before the piece reached the face', () => {
    const round = new Round(FREE_PLAY, rng(1));
    let now = 0;
    while (!round.falling?.armed) round.update(1 / 60, (now += 1000 / 60), false, () => around());
    expect(round.drop(now - 50)).toBeNull();
    expect(round.falling).not.toBeNull();
    expect(round.drop(now)?.type).toBe('placed');
  });

  it('waits for the eyes to open before sending the next piece', () => {
    const round = new Round(FREE_PLAY, rng(1));
    for (let i = 0; i < 300; i++) expect(round.update(1 / 60, i * 16, true, () => around())).toEqual([]);
    expect(round.falling).toBeNull();
  });

  it.each([3, 5, 6, 7, 8, 9, 11, 12])('level %i can be played well', (n) => {
    const { round } = play(getLevel(n), sharp);
    expect(round.likeness).toBeGreaterThan(75);
  });

  it.each([4, 10, 13])('level %i needs the player to move under the piece', (n) => {
    const still = play(getLevel(n), sharp).round.likeness;
    // Lean sideways until the piece is right above its home.
    let x = 500;
    const moving = play(getLevel(n), sharp, (round) => {
      const p = round.falling;
      if (p?.loose) x = p.loose.home.x + p.loose.dx * UNIT;
      return { x, y: 400 };
    }).round.likeness;
    expect(still).toBeLessThan(45);
    expect(moving).toBeGreaterThan(80);
  });

  it('hides ghost pieces before they arrive', () => {
    play(getLevel(7), (round) => {
      const p = round.falling;
      if (p && Math.abs(p.offset.y) < 0.15) expect(p.opacity).toBe(0);
    });
  });
});
