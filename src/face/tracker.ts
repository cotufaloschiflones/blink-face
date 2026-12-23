import { FaceLandmarker, type FaceLandmarkerResult } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
/** Long side of the frames we analyse and draw. */
const MAX_FRAME = 1280;

export type CameraProblem = 'insecure' | 'denied' | 'missing' | 'busy' | 'model';
export class TrackerError extends Error {
  constructor(
    readonly problem: CameraProblem,
    cause?: unknown,
  ) {
    super(problem, { cause });
  }
}

export interface Detection {
  /** Unmirrored, normalised to the frame. Null when no face is visible. */
  landmarks: { x: number; y: number; z: number }[] | null;
  blinkLeft: number;
  blinkRight: number;
}

/**
 * Owns the camera and the face model. Each camera frame is copied once to
 * `frame`, and both the detection and the drawing use that copy, so patches
 * never slip against the picture when the head moves.
 */
export class Tracker {
  readonly frame = document.createElement('canvas');
  private readonly ctx = this.frame.getContext('2d', { alpha: false })!;
  private readonly video = document.createElement('video');
  private landmarker: FaceLandmarker | null = null;
  private stream: MediaStream | null = null;
  private lastVideoTime = -1;
  private lastTimestamp = 0;

  constructor() {
    this.video.playsInline = true;
    this.video.muted = true;
  }

  get running() {
    return this.stream !== null && this.landmarker !== null;
  }

  async start() {
    await Promise.all([this.openCamera(), this.loadModel()]);
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  private async openCamera() {
    if (this.stream?.active) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new TrackerError('insecure');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 60, min: 24 },
        },
      });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      if (name === 'NotAllowedError') throw new TrackerError('denied', e);
      if (name === 'NotFoundError') throw new TrackerError('missing', e);
      // Some webcams cannot meet the frame rate, so take whatever they offer.
      if (name === 'OverconstrainedError') {
        this.stream = await navigator.mediaDevices
          .getUserMedia({ audio: false, video: { facingMode: 'user' } })
          .catch((cause) => {
            throw new TrackerError('busy', cause);
          });
      } else throw new TrackerError('busy', e);
    }
    this.video.srcObject = this.stream;
    try {
      await this.video.play();
    } catch (e) {
      throw new TrackerError('busy', e);
    }
    this.lastVideoTime = -1;
  }

  private async loadModel() {
    if (this.landmarker) return;
    const create = (delegate: 'GPU' | 'CPU') =>
      FaceLandmarker.createFromOptions(
        { wasmLoaderPath, wasmBinaryPath },
        {
          baseOptions: { modelAssetPath: MODEL_URL, delegate },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: true,
        },
      );
    try {
      this.landmarker = await create('GPU').catch(() => create('CPU'));
    } catch (e) {
      throw new TrackerError('model', e);
    }
  }

  /** Analyse the next camera frame. Null when there is no new frame yet. */
  poll(now: number): Detection | null {
    const { video } = this;
    if (!this.running || video.readyState < 2 || video.currentTime === this.lastVideoTime) {
      return null;
    }
    this.lastVideoTime = video.currentTime;

    const scale = Math.min(1, MAX_FRAME / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    if (this.frame.width !== w || this.frame.height !== h) {
      this.frame.width = w;
      this.frame.height = h;
    }
    this.ctx.drawImage(video, 0, 0, w, h);

    // MediaPipe rejects timestamps that do not increase.
    this.lastTimestamp = Math.max(now, this.lastTimestamp + 1);
    return read(this.landmarker!.detectForVideo(this.frame, this.lastTimestamp));
  }
}

function read(result: FaceLandmarkerResult): Detection {
  const landmarks = result.faceLandmarks[0] ?? null;
  const shapes = result.faceBlendshapes[0]?.categories ?? [];
  const score = (name: string) => shapes.find((c) => c.categoryName === name)?.score ?? 0;
  return {
    landmarks,
    blinkLeft: score('eyeBlinkLeft'),
    blinkRight: score('eyeBlinkRight'),
  };
}
