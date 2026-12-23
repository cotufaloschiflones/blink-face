import { describe, expect, it } from 'vitest';
import { BlinkDetector } from '../src/face/blink';
import { computeFrame, toPixels, toUnits, type Point3 } from '../src/face/frame';
import { Inpainter } from '../src/render/inpaint';

/** Feeds a score curve at 30 fps and returns the blinks with their detection time. */
function detect(scores: number[], detector = new BlinkDetector()) {
  const blinks: { onset: number; at: number }[] = [];
  scores.forEach((s, i) => {
    const at = 1000 + i * 33;
    const blink = detector.update(at, s, s);
    if (blink) blinks.push({ ...blink, at });
  });
  return blinks;
}
const rest = (n: number, level = 0.08) => Array.from({ length: n }, (_, i) => level + (i % 3) * 0.01);

describe('BlinkDetector', () => {
  it('fires once per blink and dates it when the lids began to move', () => {
    const blinks = detect([...rest(30), 0.25, 0.45, 0.6, 0.5, 0.2, ...rest(20)]);
    expect(blinks).toHaveLength(1);
    // The last open look is the 30th, the first one on the move is the 31st.
    expect(blinks[0].onset).toBe(1000 + 29.5 * 33);
  });

  it('fires once while the eyes are held shut', () => {
    expect(detect([...rest(30), ...Array(60).fill(0.7), ...rest(10)])).toHaveLength(1);
  });

  it('tells two quick blinks apart', () => {
    const blink = [0.4, 0.6, 0.4];
    expect(detect([...rest(30), ...blink, ...rest(3), ...blink, ...rest(5)])).toHaveLength(2);
  });

  it('works for eyes that always score high, like behind glasses', () => {
    const narrow = rest(60, 0.32);
    expect(detect(narrow)).toHaveLength(0);
    expect(detect([...narrow, 0.55, 0.7, 0.68, 0.4, ...narrow])).toHaveLength(1);
  });

  it('ignores a wink', () => {
    const detector = new BlinkDetector();
    for (let i = 0; i < 30; i++) detector.update(i * 33, 0.05, 0.05);
    for (let i = 30; i < 40; i++) expect(detector.update(i * 33, 0.8, 0.1)).toBeNull();
  });

  it('recovers when the eyes stay half closed', () => {
    const detector = new BlinkDetector();
    detect([...rest(30), ...Array(150).fill(0.42)], detector);
    expect(detector.closed).toBe(false);
  });
});

describe('face frame', () => {
  const points = (angle: number, scale: number, x: number): Point3[] => {
    const all: Point3[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0, z: 0 }));
    const put = (i: number, px: number, py: number) => {
      all[i] = {
        x: x + scale * (px * Math.cos(angle) - py * Math.sin(angle)),
        y: 300 + scale * (px * Math.sin(angle) + py * Math.cos(angle)),
        z: 0,
      };
    };
    put(33, 50, 0);
    put(263, -50, 0);
    put(10, 0, -80);
    put(152, 0, 110);
    return all;
  };

  it('keeps an offset glued to the face as it moves, tilts and gets closer', () => {
    const d = { x: 0.3, y: -0.5 };
    const frame = computeFrame(points(0.4, 2, 700));
    const px = toPixels(frame, d);
    expect(Math.hypot(px.x, px.y)).toBeCloseTo(Math.hypot(d.x, d.y) * 200);
    expect(Math.atan2(px.y, px.x)).toBeCloseTo(Math.atan2(d.y, d.x) + 0.4);
    const back = toUnits(frame, px);
    expect(back.x).toBeCloseTo(d.x);
    expect(back.y).toBeCloseTo(d.y);
  });
});

describe('Inpainter', () => {
  it('bridges a hole with the colours around it', () => {
    const S = 64;
    const rgba = new Uint8ClampedArray(S * S * 4);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const hole = Math.hypot(x - 32, y - 32) < 14;
        // A left-to-right gradient with a black feature that must disappear.
        rgba.set(hole ? [0, 0, 0, 0] : [100 + x, 120, 90, 255], (y * S + x) * 4);
      }
    }
    const out = new Uint8Array(S * S * 4);
    new Inpainter(S).run(rgba, out);
    const red = (x: number, y: number) => out[(y * S + x) * 4];
    expect(red(32, 32)).toBeGreaterThan(125);
    expect(red(32, 32)).toBeLessThan(139);
    expect(red(24, 32)).toBeLessThan(red(40, 32));
    expect(red(5, 5)).toBe(105);
  });
});
