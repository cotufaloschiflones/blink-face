import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import workerWasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url';
import workerWasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url';
import { isHandheld } from '../device';
import { Analyser, type Analysis } from './analyser';
import type { View } from './view';
import type { WorkerReply, WorkerRequest } from './worker';
// Inlined, because only workers started from a blob obey the page's content security policy.
import AnalysisWorker from './worker?worker&inline';

const absolute = (path: string) => new URL(path, document.baseURI).href;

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
 * it is `ready` and collect what was found in it with `take`, some time later.
 * The analysis runs in a worker, or in this thread where that is not possible.
 */
export class Tracker {
  readonly video = document.createElement('video');
  private picture: HTMLCanvasElement | OffscreenCanvas = document.createElement('canvas');
  private worker: Worker | null = null;
  private analyser: Analyser | null = null;
  private busy = false;
  private stream: MediaStream | null = null;
  private analysis: Analysis | null = null;
  private frameCallback = 0;
  /** Whether the browser announces camera frames, which not all of them do. */
  private announced = false;
  private newFrame = false;
  private frameAt = 0;
  private lastVideoTime = -1;

  constructor() {
    this.video.playsInline = true;
    this.video.muted = true;
  }

  get running() {
    return this.stream !== null && (this.worker !== null || this.analyser !== null);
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
      this.frameAt = performance.now();
      this.listen();
    });
  }

  private async loadModel() {
    if (this.worker || this.analyser) return;
    try {
      this.worker = await this.startWorker();
      this.picture = new OffscreenCanvas(1, 1);
    } catch (e) {
      console.info('Analysing in the main thread:', e);
      await this.loadHere();
    }
  }

  private async loadHere() {
    this.picture = document.createElement('canvas');
    try {
      this.analyser = await Analyser.create({ wasmLoaderPath, wasmBinaryPath }, () =>
        document.createElement('canvas'),
      );
    } catch (e) {
      throw new TrackerError('model', e);
    }
  }

  private startWorker(): Promise<Worker> {
    return new Promise((resolve, reject) => {
      const worker = new AnalysisWorker();
      const fail = (reason: unknown) => {
        worker.terminate();
        reject(reason);
        // It broke halfway through a game.
        if (this.worker === worker) {
          this.worker = null;
          this.busy = false;
          this.loadHere().catch(console.error);
        }
      };
      worker.onerror = (e) => fail(e.message);
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        if (data.type === 'loaded') resolve(worker);
        else if (data.type === 'failed') fail(data.reason);
        else {
          this.busy = false;
          if (this.stream) this.analysis = data.analysis;
        }
      };
      const files = {
        wasmLoaderPath: absolute(workerWasmLoaderPath),
        wasmBinaryPath: absolute(workerWasmBinaryPath),
      };
      worker.postMessage({ type: 'load', files } satisfies WorkerRequest);
    });
  }

  /** Whether there is a camera frame that has not been submitted yet, and time for it. */
  get ready(): boolean {
    const { video } = this;
    if (!this.running || this.busy || video.readyState < 2) return false;
    // The clock of a live video also moves between frames, so it is only the plan B.
    return this.announced ? this.newFrame : video.currentTime !== this.lastVideoTime;
  }

  /** Analyse the current camera frame, which is shown on the stage as `view` says. */
  submit(view: View) {
    const { video, picture } = this;
    const at = this.announced ? this.frameAt : performance.now();
    this.newFrame = false;
    this.lastVideoTime = video.currentTime;
    const scale = Math.min(1, ANALYSED_SIDE / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    if (picture.width !== w || picture.height !== h) {
      picture.width = w;
      picture.height = h;
    }
    // Asking again returns the same context.
    const ctx = picture.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
    ctx.drawImage(video, 0, 0, w, h);
    if (this.worker && 'transferToImageBitmap' in picture) {
      const bitmap = picture.transferToImageBitmap();
      const request: WorkerRequest = { type: 'analyse', picture: bitmap, view, at };
      this.worker.postMessage(request, [bitmap]);
      this.busy = true;
    } else {
      this.analysis = this.analyser!.analyse(picture, view, at);
    }
  }

  /** What was found in the last submitted frame, once. */
  take(): Analysis | null {
    const { analysis } = this;
    this.analysis = null;
    return analysis;
  }
}
