// exportVideo.ts — renders an animation frame by frame into an encoder.
// Not tied to real time, so slow machines take longer but never drop frames.

import { FRAMES_PER_SECOND, frameCount, type Timeline } from './timeline';

// FrameEncoder uses the Strategy pattern: the export loop knows nothing about
// file formats, so GIF can be added as another implementation. A format flag
// inside the loop was rejected because it would mix encoder details into it.
export interface FrameEncoder {
  readonly fileExtension: string;
  // addFrame captures the canvas the encoder was created with.
  addFrame(timestampSeconds: number, durationSeconds: number): Promise<void>;
  finish(): Promise<Blob>;
  cancel(): Promise<void>;
}

export interface ExportVideoOptions {
  encoder:     FrameEncoder;
  timeline:    Timeline;
  drawFrameAt: (seconds: number) => void;
  onProgress:  (share: number) => void;
  signal:      AbortSignal;
}

export async function exportVideo(options: ExportVideoOptions): Promise<Blob> {
  const { encoder, timeline, drawFrameAt, onProgress, signal } = options;
  const totalFrames = frameCount(timeline);
  try {
    for (let frameIndex = 0; frameIndex < totalFrames; frameIndex++) {
      signal.throwIfAborted();
      const seconds = frameIndex / FRAMES_PER_SECOND;
      drawFrameAt(seconds);
      await encoder.addFrame(seconds, 1 / FRAMES_PER_SECOND);
      onProgress((frameIndex + 1) / totalFrames);
      await yieldToBrowser();
    }
    signal.throwIfAborted();
    const video = await encoder.finish();
    // Finishing flushes the encoder, which leaves time to press Cancel.
    signal.throwIfAborted();
    return video;
  } catch (error) {
    // A failure to release the encoder must not hide why the export stopped.
    await encoder.cancel().catch(() => {});
    throw error;
  }
}

// yieldToBrowser lets clicks (such as Cancel) and repaints through. A message
// channel is used because background tabs throttle setTimeout to about once a
// second, which would stall an export when the user switches tabs.
function yieldToBrowser(): Promise<void> {
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}
