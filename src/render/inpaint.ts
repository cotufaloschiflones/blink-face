/**
 * Fills the holes of a small image with a smooth membrane stretched between the
 * known pixels around them (pull-push pyramid plus a few relaxation passes).
 * The alpha channel says how much each pixel is known.
 */
export class Inpainter {
  private readonly levels: { size: number; color: Float32Array; weight: Float32Array }[] = [];

  constructor(readonly size: number) {
    for (let s = size; s >= 1; s >>= 1) {
      this.levels.push({
        size: s,
        color: new Float32Array(s * s * 3),
        weight: new Float32Array(s * s),
      });
    }
  }

  run(rgba: Uint8ClampedArray, out: Uint8Array) {
    const base = this.levels[0];
    const count = this.size * this.size;
    for (let i = 0; i < count; i++) {
      base.weight[i] = rgba[i * 4 + 3] / 255;
      for (let c = 0; c < 3; c++) base.color[i * 3 + c] = rgba[i * 4 + c];
    }
    for (let l = 1; l < this.levels.length; l++) this.pull(l);
    for (let l = this.levels.length - 2; l >= 0; l--) this.push(l);
    this.relax(12);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < 3; c++) out[i * 4 + c] = base.color[i * 3 + c] + 0.5;
      out[i * 4 + 3] = 255;
    }
  }

  /** Average known pixels into the next, coarser level. */
  private pull(l: number) {
    const fine = this.levels[l - 1];
    const coarse = this.levels[l];
    for (let y = 0; y < coarse.size; y++) {
      for (let x = 0; x < coarse.size; x++) {
        let w = 0;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let k = 0; k < 4; k++) {
          const i = (y * 2 + (k >> 1)) * fine.size + x * 2 + (k & 1);
          const wi = fine.weight[i];
          w += wi;
          r += wi * fine.color[i * 3];
          g += wi * fine.color[i * 3 + 1];
          b += wi * fine.color[i * 3 + 2];
        }
        const i = y * coarse.size + x;
        const inv = w > 0 ? 1 / w : 0;
        coarse.weight[i] = Math.min(1, w);
        coarse.color[i * 3] = r * inv;
        coarse.color[i * 3 + 1] = g * inv;
        coarse.color[i * 3 + 2] = b * inv;
      }
    }
  }

  /** Complete unknown pixels with the bilinearly upsampled coarser level. */
  private push(l: number) {
    const fine = this.levels[l];
    const coarse = this.levels[l + 1];
    const max = coarse.size - 1;
    for (let y = 0; y < fine.size; y++) {
      const fy = Math.min(Math.max((y - 0.5) / 2, 0), max);
      const y0 = Math.floor(fy);
      const y1 = Math.min(y0 + 1, max);
      const ty = fy - y0;
      for (let x = 0; x < fine.size; x++) {
        const i = y * fine.size + x;
        const w = fine.weight[i];
        if (w >= 1) continue;
        const fx = Math.min(Math.max((x - 0.5) / 2, 0), max);
        const x0 = Math.floor(fx);
        const x1 = Math.min(x0 + 1, max);
        const tx = fx - x0;
        for (let c = 0; c < 3; c++) {
          const a = coarse.color[(y0 * coarse.size + x0) * 3 + c];
          const b = coarse.color[(y0 * coarse.size + x1) * 3 + c];
          const d = coarse.color[(y1 * coarse.size + x0) * 3 + c];
          const e = coarse.color[(y1 * coarse.size + x1) * 3 + c];
          const up = (a + (b - a) * tx) * (1 - ty) + (d + (e - d) * tx) * ty;
          fine.color[i * 3 + c] = fine.color[i * 3 + c] * w + up * (1 - w);
        }
      }
    }
  }

  /** Smooth the filled area so the pyramid's blocks do not show. */
  private relax(passes: number) {
    const { size, color, weight } = this.levels[0];
    for (let p = 0; p < passes; p++) {
      for (let y = 1; y < size - 1; y++) {
        for (let x = 1; x < size - 1; x++) {
          const i = y * size + x;
          if (weight[i] > 0.5) continue;
          for (let c = 0; c < 3; c++) {
            const k = i * 3 + c;
            color[k] =
              (color[k - 3] + color[k + 3] + color[k - size * 3] + color[k + size * 3]) / 4;
          }
        }
      }
    }
  }
}
