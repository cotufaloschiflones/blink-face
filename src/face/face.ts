import { centroid, computeFrame, type FaceFrame, type Point3, type Vec } from './frame';
import { PIECES, SHAPES, type PieceId } from './pieces';

/** A face found in a camera frame, in mirrored stage pixels. */
export interface Face {
  points: Point3[];
  frame: FaceFrame;
  homes: Record<PieceId, Vec>;
}

export function locateFace(points: Point3[]): Face {
  const homes = Object.fromEntries(
    PIECES.map((id) => [id, centroid(points, SHAPES[id].anchor)]),
  ) as Record<PieceId, Vec>;
  return { points, frame: computeFrame(points), homes };
}
