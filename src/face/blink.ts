/** Tuning knobs. Scores go from 0 (wide open) to 1 (shut). */
export const BLINK = {
  /** Rise over the player's resting score that counts as closed. */
  closeRise: 0.3,
  /** Rise under which the eyes count as open again. */
  openRise: 0.17,
  /** Rise that marks the moment the lids started to move. */
  onsetRise: 0.1,
  closeMin: 0.36,
  closeMax: 0.75,
  /** Eyes "closed" longer than this are probably just narrowed, so re-learn the baseline. */
  stuckMs: 1300,
  /** Longest delay compensated between the lids moving and the blink being detected. */
  maxLookbackMs: 180,
};

export interface Blink {
  /** When the lids started to close, which is when the player decided to blink. */
  onset: number;
}

/**
 * Turns the noisy per-eye closure score into single blink events. Resting
 * scores vary a lot between people, glasses and lighting, so thresholds are
 * relative to a baseline learnt while the eyes are open.
 */
export class BlinkDetector {
  closed = false;
  private baseline: number | null = null;
  private lastOpenAt = 0;
  private movedAt = 0;
  private closedAt = 0;
  private lastTime = 0;

  reset() {
    this.closed = false;
    this.baseline = null;
  }

  update(now: number, left: number, right: number): Blink | null {
    // The more open eye decides, so a wink is not a blink.
    const score = Math.min(left, right);
    const dt = this.baseline === null ? 0 : Math.min(now - this.lastTime, 200);
    this.lastTime = now;
    if (this.baseline === null) {
      this.baseline = Math.min(score, 0.35);
      this.lastOpenAt = now;
      return null;
    }

    const closeAt = Math.min(
      Math.max(this.baseline + BLINK.closeRise, BLINK.closeMin),
      BLINK.closeMax,
    );
    // `movedAt` ends up being the first look at the lids on the move.
    if (score < this.baseline + BLINK.onsetRise) this.lastOpenAt = now;
    else if (this.movedAt <= this.lastOpenAt) this.movedAt = now;

    let blink: Blink | null = null;
    if (!this.closed && score >= closeAt) {
      this.closed = true;
      this.closedAt = now;
      // They started somewhere between two looks, which are far apart on slow phones.
      const onset = (this.lastOpenAt + this.movedAt) / 2;
      blink = { onset: Math.max(onset, now - BLINK.maxLookbackMs) };
    } else if (this.closed && score < this.baseline + BLINK.openRise) {
      this.closed = false;
    }

    const stuck = this.closed && now - this.closedAt > BLINK.stuckMs;
    if (stuck || (!this.closed && score < this.baseline + BLINK.openRise)) {
      const tau = score < this.baseline ? 250 : stuck ? 1200 : 2500;
      this.baseline += (Math.min(score, 0.5) - this.baseline) * (1 - Math.exp(-dt / tau));
    }
    return blink;
  }
}
