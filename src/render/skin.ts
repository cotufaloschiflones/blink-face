import type { Face } from '../face/face';
import type { Vec } from '../face/frame';
import { FACE_OVAL, PIECES, SHAPES } from '../face/pieces';
import type { View } from '../face/view';
import { Inpainter } from './inpaint';

export const SKIN_SIZE = 128;

/** The player's face without features: a small picture stretched over `skinArea`. */
export type Skin = Uint8Array<ArrayBuffer>;

export type Rect = [x: number, y: number, w: number, h: number];

/** The face and a little margin, in stage pixels. */
export function skinArea(face: Face): Rect {
  const oval = FACE_OVAL.map((i) => face.points[i]);
  const xs = oval.map((p) => p.x);
  const ys = oval.map((p) => p.y);
  const margin = face.frame.unit * 0.1;
  const x = Math.min(...xs) - margin;
  const y = Math.min(...ys) - margin;
  return [x, y, Math.max(...xs) + margin - x, Math.max(...ys) + margin - y];
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export class SkinBuilder {
  private readonly ctx: Context;
  private readonly inpainter = new Inpainter(SKIN_SIZE);

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    canvas.width = canvas.height = SKIN_SIZE;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true }) as Context;
  }

  build(picture: CanvasImageSource, view: View, face: Face): Skin {
    const oval = FACE_OVAL.map((i) => face.points[i]);
    const [x, y, w, h] = skinArea(face);
    const { ctx } = this;
    const S = SKIN_SIZE;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, S, S);
    // Stage pixels to skin texels, then the mirrored camera picture on the stage.
    ctx.setTransform(S / w, 0, 0, S / h, (-x * S) / w, (-y * S) / h);
    ctx.save();
    ctx.translate(view.x + view.w, view.y);
    ctx.scale(-1, 1);
    ctx.drawImage(picture, 0, 0, view.w, view.h);
    ctx.restore();

    // Keep only skin: inside the face, away from hair, background and features.
    ctx.globalCompositeOperation = 'destination-in';
    trace(ctx, oval);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineJoin = 'round';
    trace(ctx, oval);
    ctx.lineWidth = face.frame.unit * 0.12;
    ctx.stroke();
    for (const id of PIECES) {
      const { outline, erase } = SHAPES[id];
      trace(
        ctx,
        (erase.outline ?? outline).map((i) => face.points[i]),
      );
      ctx.lineWidth = (erase.expand + erase.feather) * 2 * face.frame.unit;
      ctx.fill();
      ctx.stroke();
    }

    const pixels = new Uint8Array(S * S * 4);
    this.inpainter.run(ctx.getImageData(0, 0, S, S).data, pixels);
    return pixels;
  }
}

export function trace(ctx: Context, points: Vec[]) {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
}
