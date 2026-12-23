import { isHandheld } from '../device';
import type { FaceFrame } from '../face/frame';
import type { View } from '../face/view';

const W = 1080;
const H = 1350;
const MARGIN = 60;
const PICTURE = { w: W - MARGIN * 2, h: 1020 };

/** Portrait of the finished face with its verdict, ready to save or share. */
export function makePhoto(
  source: HTMLCanvasElement,
  view: View,
  frame: FaceFrame,
  caption: { title: string; detail: string },
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e5352b';
  ctx.fillRect(0, 0, W, H);

  // Crop around the face, with some air above it, without leaving the picture.
  const aspect = PICTURE.w / PICTURE.h;
  const h = Math.min(frame.unit * 3.5, view.stageH, view.stageW / aspect);
  const w = h * aspect;
  const x = clamp(frame.origin.x - w / 2, 0, view.stageW - w);
  const y = clamp(frame.origin.y + frame.unit * 0.15 - h / 2, 0, view.stageH - h);
  const dpr = source.width / view.stageW;
  ctx.drawImage(source, x * dpr, y * dpr, w * dpr, h * dpr, MARGIN, MARGIN, PICTURE.w, PICTURE.h);

  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  const baseline = MARGIN + PICTURE.h;
  fitText(ctx, caption.title, 84, baseline + 122);
  fitText(ctx, caption.detail, 44, baseline + 204);
  return canvas;
}

function fitText(ctx: CanvasRenderingContext2D, value: string, size: number, y: number) {
  ctx.font = `${size}px "Dela Gothic One", sans-serif`;
  const scale = Math.min(1, PICTURE.w / ctx.measureText(value).width);
  ctx.font = `${size * scale}px "Dela Gothic One", sans-serif`;
  ctx.fillText(value, W / 2, y);
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

const toFile = async (canvas: HTMLCanvasElement) => {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.92));
  return new File([blob!], 'blink-face.jpg', { type: 'image/jpeg' });
};

/** Phones get the share sheet, which can also save; computers get a download. */
export const canShare =
  isHandheld &&
  !!navigator.canShare?.({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] });

export async function exportPhoto(canvas: HTMLCanvasElement) {
  const file = await toFile(canvas);
  if (canShare) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      // Sharing failed for another reason, so fall back to a download.
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
