import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { isHandheld } from '../device';
import { Analyser, type Analysis } from './analyser';
import type { View } from './view';

/** Long side of the picture that is analysed. The model shrinks faces to 256 px anyway. */
const ANALYSED_SIDE = 640;
const FRAME_RATE = isHandheld ? 30 : 60;

export type CameraProblem = 'insecure' | 'denied' | 'missing' | 'busy' | 'model';
export class TrackerError extends Error {
  constructor(
    readonly problem: CameraProblem,
    cause?: unknown,
  ) {
    super(problem, { cause });
  }
}

/**
 * Owns the camera and the face analysis. Hand over a frame with `submit` when
 * there is a new one and collect what was found in it with `take`.
 */
export class Tracker {
  readonly video = document.createElement('video');
  private readonly picture = document.createElement('canvas');
  private readonly ctx = this.picture.getContext('2d', { alpha: false })!;
  private analyser: Analyser | null = null;
  private stream: MediaStream | null = null;
  private analysis: Analysis | null = null;
  private frameCallback = 0;
  /** Whether the browser announces camera frames, which not all of them do. */
  private announced = false;
  private newFrame = false;
  private lastVideoTime = -1;

  constructor() {
    this.video.playsInline = true;
    this.video.muted = true;
  }

  get running() {
    return this.stream !== null && this.analyser !== null;
  }

  async start() {
    await Promise.all([this.openCamera(), this.loadModel()]);
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.video.cancelVideoFrameCallback?.(this.frameCallback);
    this.analysis = null;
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
          frameRate: { ideal: FRAME_RATE, min: 24 },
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
    this.announced = false;
    this.listen();
  }

  private listen() {
    this.video.cancelVideoFrameCallback?.(this.frameCallback);
    this.frameCallback = this.video.requestVideoFrameCallback?.(() => {
      this.announced = this.newFrame = true;
      this.listen();
    });
  }

  private async loadModel() {
    if (this.analyser) return;
    try {
      this.analyser = await Analyser.create({ wasmLoaderPath, wasmBinaryPath }, () =>
        document.createElement('canvas'),
      );
    } catch (e) {
      throw new TrackerError('model', e);
    }
  }

  /** Whether there is a camera frame that has not been submitted yet. */
  get ready(): boolean {
    const { video } = this;
    if (!this.running || video.readyState < 2) return false;
    // The clock of a live video also moves between frames, so it is only the plan B.
    return this.announced ? this.newFrame : video.currentTime !== this.lastVideoTime;
  }

  /** Analyse the current camera frame, taken at `at` (ms) and shown as `view` says. */
  submit(view: View, at: number) {
    const { video, picture } = this;
    this.newFrame = false;
    this.lastVideoTime = video.currentTime;
    const scale = Math.min(1, ANALYSED_SIDE / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    if (picture.width !== w || picture.height !== h) {
      picture.width = w;
      picture.height = h;
    }
    this.ctx.drawImage(video, 0, 0, w, h);
    this.analysis = this.analyser!.analyse(picture, view, at);
  }

  /** What was found in the last submitted frame, once. */
  take(): Analysis | null {
    const { analysis } = this;
    this.analysis = null;
    return analysis;
  }
}
