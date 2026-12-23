export interface Vec {
  x: number;
  y: number;
}
export interface Point3 extends Vec {
  z: number;
}

/**
 * Coordinate system glued to the face. Offsets between a piece and its home are
 * stored in it, so pieces follow the head as it moves, tilts, turns or gets closer.
 * One unit is the distance between the outer corners of the eyes (about 9 cm).
 */
export interface FaceFrame {
  origin: Vec;
  unit: number;
  /** Screen projection of the face's own right/down unit vectors. */
  ax: Vec;
  ay: Vec;
}

const EYE_OUTER_R = 33;
const EYE_OUTER_L = 263;
const FOREHEAD = 10;
const CHIN = 152;

const distance3 = (a: Point3, b: Point3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** `points` are landmarks in mirrored screen pixels, so the player's right is on the right. */
export function computeFrame(points: Point3[]): FaceFrame {
  const r = points[EYE_OUTER_R];
  const l = points[EYE_OUTER_L];
  const top = points[FOREHEAD];
  const chin = points[CHIN];
  // Distances are 3D: turning the head shortens the axes instead of the unit.
  const unit = distance3(r, l) || 1;
  const height = distance3(top, chin) || 1;
  return {
    origin: { x: (r.x + l.x) / 2, y: (r.y + l.y) / 2 },
    unit,
    ax: { x: (r.x - l.x) / unit, y: (r.y - l.y) / unit },
    ay: { x: (chin.x - top.x) / height, y: (chin.y - top.y) / height },
  };
}

/** Face units to screen pixels (a displacement, not a position). */
export function toPixels(f: FaceFrame, d: Vec): Vec {
  return {
    x: f.unit * (d.x * f.ax.x + d.y * f.ay.x),
    y: f.unit * (d.x * f.ax.y + d.y * f.ay.y),
  };
}

/** Screen pixels to face units (a displacement, not a position). */
export function toUnits(f: FaceFrame, d: Vec): Vec {
  const det = f.ax.x * f.ay.y - f.ay.x * f.ax.y;
  // A head in full profile has no usable x axis; keep the numbers finite.
  const k = 1 / (f.unit * (Math.abs(det) < 0.2 ? 0.2 : det));
  return {
    x: k * (d.x * f.ay.y - d.y * f.ay.x),
    y: k * (d.y * f.ax.x - d.x * f.ax.y),
  };
}

export function centroid(points: Vec[], indices: readonly number[]): Vec {
  let x = 0;
  let y = 0;
  for (const i of indices) {
    x += points[i].x;
    y += points[i].y;
  }
  return { x: x / indices.length, y: y / indices.length };
}
