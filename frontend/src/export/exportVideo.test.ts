// Tests for: export/exportVideo.ts — the frame-by-frame export loop.
// A fake encoder is used; real MP4 output is checked in a browser.

import { describe, it, expect, vi } from 'vitest';
import { exportVideo } from './exportVideo';
import { createTimeline } from './timeline';

function setup() {
  const encoder = {
    fileExtension: 'mp4',
    addFrame: vi.fn().mockResolvedValue(undefined),
    finish:   vi.fn().mockResolvedValue(new Blob(['video'])),
    cancel:   vi.fn().mockResolvedValue(undefined),
  };
  return {
    encoder,
    timeline: createTimeline(10, 100),
    drawFrameAt: vi.fn(),
    onProgress: vi.fn(),
    signal: new AbortController().signal,
  };
}

describe('exportVideo', () => {
  it('draws and encodes every frame in order, then returns the file', async () => {
    const options = setup();

    const video = await exportVideo(options);

    expect(options.encoder.addFrame, '10 s at 30 fps').toHaveBeenCalledTimes(300);
    expect(options.drawFrameAt, 'frame 30 is one second in').toHaveBeenNthCalledWith(31, 1);
    expect(options.onProgress, 'progress ends at 100%').toHaveBeenLastCalledWith(1);
    expect(video).toBeInstanceOf(Blob);
  });

  it('stops and releases the encoder when cancelled', async () => {
    const abortController = new AbortController();
    const options = { ...setup(), signal: abortController.signal };
    options.drawFrameAt.mockImplementation((seconds: number) => {
      if (seconds >= 1) abortController.abort();
    });

    await expect(exportVideo(options)).rejects.toMatchObject({ name: 'AbortError' });

    expect(options.encoder.cancel, 'encoder resources must be freed').toHaveBeenCalledOnce();
    expect(options.encoder.finish, 'no partial file may be produced').not.toHaveBeenCalled();
  });

  it('releases the encoder and reports the cause when encoding fails', async () => {
    const options = setup();
    options.encoder.addFrame.mockRejectedValue(new Error('encoder crashed'));

    await expect(exportVideo(options)).rejects.toThrow('encoder crashed');

    expect(options.encoder.cancel).toHaveBeenCalledOnce();
  });

  it('reports the original cause even when releasing the encoder also fails', async () => {
    const options = setup();
    options.encoder.addFrame.mockRejectedValue(new Error('encoder crashed'));
    options.encoder.cancel.mockRejectedValue(new Error('already closed'));

    await expect(exportVideo(options)).rejects.toThrow('encoder crashed');
  });

  // Finishing flushes the encoder, which can take long enough to press Cancel.
  it('returns no file when cancelled while the encoder is finishing', async () => {
    const abortController = new AbortController();
    const options = { ...setup(), signal: abortController.signal };
    options.encoder.finish.mockImplementation(async () => {
      abortController.abort();
      return new Blob(['video']);
    });

    await expect(exportVideo(options)).rejects.toMatchObject({ name: 'AbortError' });
  });
});
