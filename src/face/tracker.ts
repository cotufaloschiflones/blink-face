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
/** An analysis slower than this cannot keep up with the camera, so a second worker helps. */
const SLOW_MS = 1000 / 30;
/** Analyses to look at before deciding it. */
const TRIAL = 8;
/** Skin tones change slowly, and rebuilding them takes a slow phone almost 20 ms. */
const SKIN_EVERY_MS = 250;

export type CameraProblem = 'insecure' | 'denied' | 'missing' | 'busy' | 'model';
export class TrackerError extends Error {
  constructor(
    readonly problem: CameraProblem,
    cause?: unknown,
  ) {
    super(problem, { cause });
  }
}

interface Helper {
  worker: Worker;
  /** When its current job was sent, or null if it has none. */
  since: number | null;
}

/**
 * Owns the camera and the face analysis. Hand over a frame with `submit` when
 * it is `ready` and collect what was found in it with `take`, some time later.
 * The analysis runs in workers, or in this thread where that is not possible.
 */
export class Tracker {
  readonly video = document.createElement('video');
  /** Called as soon as it may be `ready` again, without waiting for the next refresh. */
  onready = () => {};
  private picture: HTMLCanvasElement | OffscreenCanvas = document.createElement('canvas');
  private helpers: Helper[] = [];
  /** How long the first analyses took, until it is clear whether one worker is enough. */
  private trial: number[] | null = [];
  /** Does the work where there are no workers. */
  private analyser: Analyser | null = null;
  private stream: MediaStream | null = null;
  private analysis: Analysis | null = null;
  private takenAt = 0;
  private lastSkinAt = -Infinity;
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
    return this.stream !== null && (this.helpers.length > 0 || this.analyser !== null);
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
      this.onready();
    });
  }

  private async loadModel() {
    if (this.helpers.length > 0 || this.analyser) return;
    try {
      await this.addHelper();
    } catch (e) {
      console.info('Analysing in the main thread:', e);
      await this.loadHere();
    }
  }

  private async loadHere() {
    try {
      this.analyser = await Analyser.create({ wasmLoaderPath, wasmBinaryPath }, () =>
        document.createElement('canvas'),
      );
      this.picture = document.createElement('canvas');
    } catch (e) {
      throw new TrackerError('model', e);
    }
  }

  private addHelper(): Promise<void> {
    return new Promise((resolve, reject) => {
      const helper: Helper = { worker: new AnalysisWorker(), since: null };
      const { worker } = helper;
      const fail = (reason: unknown) => {
        worker.terminate();
        reject(reason);
        // It broke halfway through a game.
        if (!this.helpers.includes(helper)) return;
        this.helpers = this.helpers.filter((h) => h !== helper);
        if (this.helpers.length === 0) this.loadHere().catch(console.error);
      };
      worker.onerror = (e) => fail(e.message);
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        if (data.type === 'loaded') {
          if (!('transferToImageBitmap' in this.picture)) this.picture = new OffscreenCanvas(1, 1);
          this.helpers.push(helper);
          resolve();
        } else if (data.type === 'failed') fail(data.reason);
        else {
          this.time(performance.now() - helper.since!);
          helper.since = null;
          this.receive(data.analysis);
          this.onready();
        }
      };
      const files = {
        wasmLoaderPath: absolute(workerWasmLoaderPath),
        wasmBinaryPath: absolute(workerWasmBinaryPath),
      };
      worker.postMessage({ type: 'load', files } satisfies WorkerRequest);
    });
  }

  /** Bring in a second worker if the first one turns out to be slow. */
  private time(ms: number) {
    if (!this.trial || this.trial.push(ms) < TRIAL) return;
    const median = this.trial.sort((a, b) => a - b)[TRIAL >> 1];
    this.trial = null;
    if (median > SLOW_MS && navigator.hardwareConcurrency >= 4) {
      this.addHelper().catch((e) => console.info('One worker will have to do:', e));
    }
  }

  private receive(analysis: Analysis) {
    // With two workers, a frame may be overtaken by the next one.
    if (!this.stream || analysis.at <= (this.analysis?.at ?? this.takenAt)) return;
    // One that nobody took yet may have brought a new skin.
    const skin = analysis.skin ?? this.analysis?.skin ?? null;
    this.analysis = { ...analysis, skin };
    if (analysis.skin) this.lastSkinAt = analysis.at;
  }

  /** Whether there is a camera frame that has not been submitted yet, and someone to do it. */
  get ready(): boolean {
    const { video } = this;
    if (!this.running || video.readyState < 2) return false;
    if (!this.analyser && this.helpers.every((h) => h.since !== null)) return false;
    // The clock of a live video also moves between frames, so it is only the plan B.
    return this.announced ? this.newFrame : video.currentTime !== this.lastVideoTime;
  }

  /** When the current camera frame was taken (ms). */
  get now(): number {
    return this.announced ? this.frameAt : performance.now();
  }

  /** Analyse the current camera frame, taken at `at` and shown on the stage as `view` says. */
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
    // Asking again returns the same context.
    const ctx = picture.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
    ctx.drawImage(video, 0, 0, w, h);
    const wantSkin = at - this.lastSkinAt >= SKIN_EVERY_MS;

    const helper = this.helpers.find((h) => h.since === null);
    if (helper && 'transferToImageBitmap' in picture) {
      const bitmap = picture.transferToImageBitmap();
      const request: WorkerRequest = { type: 'analyse', picture: bitmap, view, at, wantSkin };
      helper.worker.postMessage(request, [bitmap]);
      helper.since = performance.now();
    } else {
      this.receive(this.analyser!.analyse(picture, view, at, wantSkin));
    }
  }

  /** The latest news about the submitted frames, once. */
  take(): Analysis | null {
    const { analysis } = this;
    if (analysis) this.takenAt = analysis.at;
    this.analysis = null;
    return analysis;
  }
}
