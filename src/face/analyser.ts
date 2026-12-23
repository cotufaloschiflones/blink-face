import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { SkinBuilder, type Skin } from '../render/skin';
import { locateFace, type Face } from './face';
import { toStage, type View } from './view';

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export interface WasmFiles {
  wasmLoaderPath: string;
  wasmBinaryPath: string;
}

export interface Analysis {
  /** When the frame was taken (ms) and how it is shown on the stage. */
  at: number;
  view: View;
  /** Null when no face is visible. */
  face: Face | null;
  /** Null when it was not asked for. */
  skin: Skin | null;
  blinkLeft: number;
  blinkRight: number;
}

/** Finds the face in a camera frame and, when asked to, its bare skin. */
export class Analyser {
  private lastTimestamp = 0;

  private constructor(
    private readonly landmarker: FaceLandmarker,
    private readonly skin: SkinBuilder,
  ) {}

  static async create(
    files: WasmFiles,
    createCanvas: () => HTMLCanvasElement | OffscreenCanvas,
  ): Promise<Analyser> {
    const landmarker = await FaceLandmarker.createFromOptions(files, {
      // Phones take longer with the GPU (78 ms against 50 on an Adreno 618), which
      // is also busy drawing. Computers do not notice the difference.
      baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
      canvas: createCanvas(),
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
    });
    return new Analyser(landmarker, new SkinBuilder(createCanvas()));
  }

  analyse(
    picture: HTMLCanvasElement | OffscreenCanvas | ImageBitmap,
    view: View,
    at: number,
    wantSkin: boolean,
  ): Analysis {
    // MediaPipe rejects timestamps that do not increase.
    this.lastTimestamp = Math.max(at, this.lastTimestamp + 1);
    const result = this.landmarker.detectForVideo(picture, this.lastTimestamp);
    const landmarks = result.faceLandmarks[0];
    const shapes = result.faceBlendshapes[0]?.categories ?? [];
    const score = (name: string) => shapes.find((c) => c.categoryName === name)?.score ?? 0;
    const face = landmarks ? locateFace(toStage(view, landmarks)) : null;
    return {
      at,
      view,
      face,
      skin: face && wantSkin ? this.skin.build(picture, view, face) : null,
      blinkLeft: score('eyeBlinkLeft'),
      blinkRight: score('eyeBlinkRight'),
    };
  }
}
