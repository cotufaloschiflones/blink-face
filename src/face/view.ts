import type { Point3 } from './frame';

/** How the camera frame is mirrored and scaled to cover the stage, in CSS pixels. */
export interface View {
  stageW: number;
  stageH: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Canvas pixels per CSS pixel. A 720p camera filling a phone has about this much
 * detail, so drawing any finer only costs time.
 */
export const pixelRatio = () => Math.min(window.devicePixelRatio || 1, 1.5);

export function coverView(stageW: number, stageH: number, frameW: number, frameH: number): View {
  const scale = Math.max(stageW / frameW, stageH / frameH);
  const w = frameW * scale;
  const h = frameH * scale;
  return { stageW, stageH, x: (stageW - w) / 2, y: (stageH - h) / 2, w, h };
}

/** Normalised landmarks to mirrored stage pixels. */
export function toStage(view: View, landmarks: Point3[]): Point3[] {
  return landmarks.map((p) => ({
    x: view.x + (1 - p.x) * view.w,
    y: view.y + p.y * view.h,
    z: p.z * view.w,
  }));
}
