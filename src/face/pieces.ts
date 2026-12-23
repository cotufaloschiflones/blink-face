/** The six cut-outs. Left/right are the player's own, not the screen's. */
export const PIECES = ['browR', 'browL', 'eyeR', 'eyeL', 'nose', 'mouth'] as const;
export type PieceId = (typeof PIECES)[number];

interface PieceShape {
  /** Landmark indices of a simple polygon around the feature. */
  outline: number[];
  /** Landmarks whose average is the piece's home; chosen not to move on a blink. */
  anchor: number[];
  /** Solid margin and soft edge of the cut-out, in face units. */
  cut: { expand: number; feather: number };
  /** Same, for the area wiped to bare skin, which may need a wider outline. */
  erase: { expand: number; feather: number; outline?: number[] };
}

const EYE_CUT = { expand: 0.015, feather: 0.06 };
const EYE_ERASE = { expand: 0.05, feather: 0.07 };
const BROW_CUT = { expand: 0.02, feather: 0.06 };
const BROW_ERASE = { expand: 0.08, feather: 0.07 };

export const SHAPES: Record<PieceId, PieceShape> = {
  browR: {
    outline: [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
    anchor: [70, 107, 55, 46],
    cut: BROW_CUT,
    erase: BROW_ERASE,
  },
  browL: {
    outline: [300, 293, 334, 296, 336, 285, 295, 282, 283, 276],
    anchor: [300, 336, 285, 276],
    cut: BROW_CUT,
    erase: BROW_ERASE,
  },
  eyeR: {
    outline: [130, 247, 30, 29, 27, 28, 56, 190, 243, 112, 26, 22, 23, 24, 110, 25],
    anchor: [33, 133],
    cut: EYE_CUT,
    erase: EYE_ERASE,
  },
  eyeL: {
    outline: [359, 467, 260, 259, 257, 258, 286, 414, 463, 341, 256, 252, 253, 254, 339, 255],
    anchor: [263, 362],
    cut: EYE_CUT,
    erase: EYE_ERASE,
  },
  nose: {
    outline: [6, 122, 174, 198, 129, 64, 98, 97, 2, 326, 327, 294, 358, 420, 399, 351],
    anchor: [5, 4, 129, 358],
    cut: { expand: 0.03, feather: 0.08 },
    erase: {
      expand: 0.07,
      feather: 0.09,
      // Reaches up between the eyebrows, where the bridge still casts a shade.
      outline: [9, 107, 193, 174, 198, 129, 64, 98, 97, 2, 326, 327, 294, 358, 420, 399, 417, 336],
    },
  },
  mouth: {
    outline: [
      61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146,
    ],
    anchor: [61, 291],
    cut: { expand: 0.04, feather: 0.07 },
    erase: { expand: 0.09, feather: 0.1 },
  },
};

export const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
  176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
