import { toPixels, toUnits, type FaceFrame, type Vec } from '../face/frame';
import { PIECES, type PieceId } from '../face/pieces';
import type { Level } from './levels';
import { gradeOf, precisionOf, type Grade } from './scoring';

/** Where a piece's home is right now and how far things are from it, in face units. */
export interface Surroundings {
  frame: FaceFrame;
  home: Vec;
  /** Vertical offsets (negative is up) of the screen edges and the ends of the face. */
  screenTop: number;
  screenBottom: number;
  forehead: number;
  chin: number;
  stageWidth: number;
}

export interface PlacedPiece {
  id: PieceId;
  offset: Vec;
  angle: number;
}

export type RoundEvent =
  | { type: 'spawned'; id: PieceId }
  | { type: 'armed'; id: PieceId }
  | { type: 'placed'; id: PieceId; precision: number; grade: Grade }
  | { type: 'missed'; id: PieceId }
  | { type: 'done'; likeness: number };

interface Falling {
  id: PieceId;
  time: number;
  /** 1 falls, -1 rises. `along` is measured in this direction and is 0 at home. */
  direction: 1 | -1;
  start: number;
  arm: number;
  end: number;
  /** Moment at which the piece passes over its home. */
  arrival: number;
  sway: { amplitude: number; period: number; shift: number } | null;
  spin: { speed: number; shift: number } | null;
  /** Loose pieces fall down the screen from here and ignore the face. */
  loose: { home: Vec; unit: number; dx: number } | null;
  offset: Vec;
  angle: number;
  opacity: number;
  armed: boolean;
  /** 0 at the start of the fall, 1 when it is lost. */
  progress: number;
}

/** Blinks are free until a piece is this close to the face. */
const SAFE_GAP = 0.12;
const LEAD = 1.6;
const MIN_LEAD = 0.6;
const OVERSHOOT = 0.35;
/** Pieces travel faster before they reach the face. */
const APPROACH = 1.7;
/** Time to enjoy the result after the eyes open again. */
const SETTLE = 0.65;
const FIRST_DELAY = 0.4;
/** Has to outlast a blink, plus the time a slow phone takes to notice it. */
const HISTORY_MS = 700;

export class Round {
  readonly placed: PlacedPiece[] = [];
  readonly results = new Map<PieceId, number>();
  falling: Falling | null = null;
  done = false;
  private readonly queue: PieceId[];
  private wait = FIRST_DELAY;
  private history: { at: number; offset: Vec; angle: number; armed: boolean }[] = [];

  constructor(
    readonly level: Level,
    private readonly random: () => number = Math.random,
  ) {
    this.queue = shuffle([...PIECES], random);
  }

  get likeness(): number {
    let sum = 0;
    for (const precision of this.results.values()) sum += precision;
    return Math.round(sum / PIECES.length);
  }

  /** Advance `dt` seconds. `now` is the wall clock in ms that blinks refer to. */
  update(
    dt: number,
    now: number,
    eyesClosed: boolean,
    around: (id: PieceId) => Surroundings,
  ): RoundEvent[] {
    if (this.done) return [];
    if (!this.falling) {
      // The player cannot see anything while blinking, so wait for them.
      if (!eyesClosed) this.wait -= dt;
      if (this.wait > 0) return [];
      const id = this.queue.shift();
      if (!id) {
        this.done = true;
        return [{ type: 'done', likeness: this.likeness }];
      }
      this.falling = this.spawn(id, around(id));
      this.history = [];
      return [{ type: 'spawned', id }];
    }

    const piece = this.falling;
    const here = around(piece.id);
    piece.time += dt;
    this.move(piece, here);
    this.history.push({
      at: now,
      offset: piece.offset,
      angle: piece.angle,
      armed: piece.armed,
    });
    while (this.history[0].at < now - HISTORY_MS) this.history.shift();

    const along = piece.offset.y * piece.direction;
    if (!piece.armed && along >= piece.arm) {
      piece.armed = true;
      return [{ type: 'armed', id: piece.id }];
    }
    if (along >= piece.end) {
      this.results.set(piece.id, 0);
      this.next();
      return [{ type: 'missed', id: piece.id }];
    }
    return [];
  }

  /**
   * Stick the falling piece where it was at `at` (ms), the moment the lids began
   * to close. Ignored while the piece is still away from the face.
   */
  drop(at: number): RoundEvent | null {
    const piece = this.falling;
    if (!piece?.armed) return null;
    const then = this.history.findLast((h) => h.at <= at) ?? this.history[0];
    if (!then?.armed) return null;
    const precision = precisionOf(then.offset, then.angle);
    this.placed.push({ id: piece.id, offset: then.offset, angle: then.angle });
    this.results.set(piece.id, precision);
    this.next();
    return { type: 'placed', id: piece.id, precision, grade: gradeOf(precision) };
  }

  private next() {
    this.falling = null;
    this.wait = SETTLE;
  }

  private spawn(id: PieceId, here: Surroundings): Falling {
    const { twists, speed } = this.level;
    const direction = twists.includes('rise') ? -1 : 1;
    const [near, far, edge] =
      direction === 1
        ? [here.forehead, here.chin, here.screenTop]
        : [-here.chin, -here.forehead, -here.screenBottom];
    const arm = near - SAFE_GAP;
    const start = Math.min(Math.max(arm - LEAD, edge - 0.2), arm - MIN_LEAD);
    const side = this.random() < 0.5 ? -1 : 1;

    let loose: Falling['loose'] = null;
    if (twists.includes('loose')) {
      const reach = side * (0.5 + this.random() * 0.5);
      const lean = (d: number) => leanWithin(d, here);
      // Go to the other side when there is no room left on this one.
      const dx = Math.abs(lean(reach)) >= 0.3 ? lean(reach) : lean(-reach);
      loose = { home: here.home, unit: here.frame.unit, dx };
    }

    const piece: Falling = {
      id,
      time: 0,
      direction,
      start,
      arm,
      end: far + OVERSHOOT,
      arrival: (arm - start) / (speed * APPROACH) - arm / speed,
      // Small random shifts keep the best moment from always being the same one.
      sway: twists.includes('sway')
        ? { amplitude: 0.5 * side, period: 1.9, shift: this.jitter(0.09) }
        : null,
      spin: twists.includes('spin')
        ? { speed: side * (1.7 + this.random() * 0.8), shift: this.jitter(0.07) }
        : null,
      loose,
      offset: { x: 0, y: start * direction },
      angle: 0,
      opacity: 0,
      armed: false,
      progress: 0,
    };
    this.move(piece, here);
    return piece;
  }

  private move(piece: Falling, here: Surroundings) {
    const { speed, twists } = this.level;
    const approach = (piece.arm - piece.start) / (speed * APPROACH);
    const along =
      piece.time < approach
        ? piece.start + piece.time * speed * APPROACH
        : piece.arm + (piece.time - approach) * speed;
    const late = piece.time - piece.arrival;

    const path: Vec = { x: 0, y: along * piece.direction };
    if (piece.sway) {
      const { amplitude, period, shift } = piece.sway;
      path.x = amplitude * Math.sin(((late - shift) / period) * Math.PI * 2);
    }
    if (piece.loose) {
      const { home, unit, dx } = piece.loose;
      piece.offset = toUnits(here.frame, {
        x: home.x + (path.x + dx) * unit - here.home.x,
        y: home.y + path.y * unit - here.home.y,
      });
    } else {
      piece.offset = path;
    }
    piece.angle = piece.spin ? piece.spin.speed * (late - piece.spin.shift) : 0;
    piece.progress = clamp01((along - piece.start) / (piece.end - piece.start));

    const fadeIn = clamp01(piece.time / 0.15);
    const solid = piece.armed ? 1 : 0.55;
    // Ghosts vanish between the edge of the face and their home.
    const ghost = twists.includes('ghost') ? clamp01((along / piece.arm - 0.4) / 0.35) : 1;
    piece.opacity = fadeIn * solid * (along > 0 && twists.includes('ghost') ? 0 : ghost);
  }

  private jitter(range: number) {
    return (this.random() * 2 - 1) * range;
  }
}

/** Screen position of an offset from a piece's home. */
export function positionOf(here: { frame: FaceFrame; home: Vec }, offset: Vec): Vec {
  const d = toPixels(here.frame, offset);
  return { x: here.home.x + d.x, y: here.home.y + d.y };
}

/** Shorten a sideways lean, in face units, so the whole face stays on the screen. */
function leanWithin(dx: number, { frame, stageWidth }: Surroundings): number {
  const margin = Math.min(frame.unit * 0.75, stageWidth / 2);
  const x = Math.min(Math.max(frame.origin.x + dx * frame.unit, margin), stageWidth - margin);
  return (x - frame.origin.x) / frame.unit;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
