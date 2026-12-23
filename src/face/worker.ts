import { Analyser, type Analysis, type WasmFiles } from './analyser';
import type { View } from './view';

/** Runs the analysis in its own thread, so that pieces keep falling smoothly meanwhile. */
export type WorkerRequest =
  | { type: 'load'; files: WasmFiles }
  | { type: 'analyse'; picture: ImageBitmap; view: View; at: number; wantSkin: boolean };

export type WorkerReply =
  | { type: 'loaded' }
  | { type: 'analysis'; analysis: Analysis }
  | { type: 'failed'; reason: string };

let analyser: Analyser | null = null;

const reply = (message: WorkerReply, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer });

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    if (data.type === 'load') {
      analyser = await Analyser.create(data.files, () => new OffscreenCanvas(1, 1));
      reply({ type: 'loaded' });
    } else {
      const analysis = analyser!.analyse(data.picture, data.view, data.at, data.wantSkin);
      data.picture.close();
      reply({ type: 'analysis', analysis }, analysis.skin ? [analysis.skin.buffer] : []);
    }
  } catch (e) {
    reply({ type: 'failed', reason: String(e) });
  }
};
