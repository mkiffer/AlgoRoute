// mp4Encoder.ts — H.264/MP4 output using the browser's built-in video encoder.
// mediabunny only wraps the compressed frames in an MP4 file. It is imported
// on demand so visitors who never export do not download it.

import type { FrameEncoder } from './exportVideo';
import { VIDEO_HEIGHT, VIDEO_WIDTH } from './framing';
import { FRAMES_PER_SECOND } from './timeline';

const CODEC = 'avc';
// High enough that fine tendrils survive the re-compression done by social apps.
const BITRATE = 10_000_000;

export async function isMp4ExportSupported(): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  const { canEncodeVideo } = await import('mediabunny');
  return canEncodeVideo(CODEC, {
    width: VIDEO_WIDTH, height: VIDEO_HEIGHT, bitrate: BITRATE, frameRate: FRAMES_PER_SECOND,
  });
}

export async function createMp4Encoder(canvas: HTMLCanvasElement): Promise<FrameEncoder> {
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output } = await import('mediabunny');
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const source = new CanvasSource(canvas, { codec: CODEC, bitrate: BITRATE });
  output.addVideoTrack(source, { frameRate: FRAMES_PER_SECOND });
  await output.start();

  return {
    fileExtension: 'mp4',
    addFrame: (timestampSeconds, durationSeconds) => source.add(timestampSeconds, durationSeconds),
    finish: async () => {
      await output.finalize();
      return new Blob([target.buffer!], { type: 'video/mp4' });
    },
    cancel: () => output.cancel(),
  };
}
