// Tests for: export/mapBackground.ts — composing the static map image.

import { describe, it, expect, vi } from 'vitest';
import { drawMapBackground, attributionText } from './mapBackground';
import { fitFrame, tilesCoveringFrame } from './framing';
import { TILE_LAYERS } from '../config';

const frame = fitFrame([{ lat: -37.88, lon: 145 }, { lat: -37.84, lon: 145.02 }]);

describe('drawMapBackground', () => {
  it('draws every tile that covers the frame', async () => {
    const context = { drawImage: vi.fn() } as unknown as CanvasRenderingContext2D;
    const loadImage = vi.fn().mockResolvedValue({});

    await drawMapBackground(context, frame, TILE_LAYERS.dark, loadImage);

    expect(context.drawImage).toHaveBeenCalledTimes(tilesCoveringFrame(frame, TILE_LAYERS.dark).length);
  });

  // A video with holes in the map is worse than a clear error the user can retry.
  it('fails when a tile cannot be loaded', async () => {
    const context = { drawImage: vi.fn() } as unknown as CanvasRenderingContext2D;
    const loadImage = vi.fn().mockRejectedValue(new Error('offline'));

    await expect(drawMapBackground(context, frame, TILE_LAYERS.dark, loadImage))
      .rejects.toThrow('Could not load the map');
  });
});

describe('attributionText', () => {
  it('turns the licence HTML into plain text', () => {
    expect(attributionText(TILE_LAYERS.dark)).toBe('© OpenStreetMap contributors © CARTO');
  });
});
