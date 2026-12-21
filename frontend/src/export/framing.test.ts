// Tests for: export/framing.ts — fitting a search into the portrait frame and
// choosing the map tiles that cover it.

import { describe, it, expect } from 'vitest';
import { fitFrame, projectToFrame, tilesCoveringFrame, VIDEO_WIDTH, VIDEO_HEIGHT, CONTENT_INSETS } from './framing';
import { TILE_LAYERS } from '../config';

const ELSTERNWICK = { lat: -37.885, lon: 145.0 };
const SOUTH_YARRA = { lat: -37.838, lon: 144.99 };
const FAR_EAST    = { lat: -37.86, lon: 145.15 };

describe('fitFrame', () => {
  it.each([
    ['north-south', [ELSTERNWICK, SOUTH_YARRA]],
    ['east-west',   [ELSTERNWICK, FAR_EAST]],
  ])('keeps a %s search clear of the text overlays', (_name, coords) => {
    const frame = fitFrame(coords);

    for (const coord of coords) {
      const { x, y } = projectToFrame(coord, frame);
      expect(x, 'left inset').toBeGreaterThanOrEqual(CONTENT_INSETS.left - 0.01);
      expect(x, 'right inset').toBeLessThanOrEqual(VIDEO_WIDTH - CONTENT_INSETS.right + 0.01);
      expect(y, 'top inset').toBeGreaterThanOrEqual(CONTENT_INSETS.top - 0.01);
      expect(y, 'bottom inset').toBeLessThanOrEqual(VIDEO_HEIGHT - CONTENT_INSETS.bottom + 0.01);
    }
  });

  it('keeps north up and east right', () => {
    const frame = fitFrame([ELSTERNWICK, SOUTH_YARRA, FAR_EAST]);

    expect(projectToFrame(SOUTH_YARRA, frame).y, 'the northern point must be higher')
      .toBeLessThan(projectToFrame(ELSTERNWICK, frame).y);
    expect(projectToFrame(FAR_EAST, frame).x, 'the eastern point must be further right')
      .toBeGreaterThan(projectToFrame(ELSTERNWICK, frame).x);
  });

  // A zero-size bounding box would otherwise produce an infinite zoom.
  it('stays finite for a single point', () => {
    const frame = fitFrame([ELSTERNWICK]);

    expect(Number.isFinite(frame.zoom), 'zoom must be capped').toBe(true);
  });

  it('rejects an empty search', () => {
    expect(() => fitFrame([])).toThrow('at least one coordinate');
  });
});

describe('tilesCoveringFrame', () => {
  it.each(['dark', 'standard'] as const)('covers the whole frame with %s tiles', (style) => {
    const tiles = tilesCoveringFrame(fitFrame([ELSTERNWICK, SOUTH_YARRA]), TILE_LAYERS[style]);

    expect(Math.min(...tiles.map(t => t.x)), 'left edge').toBeLessThanOrEqual(0);
    expect(Math.min(...tiles.map(t => t.y)), 'top edge').toBeLessThanOrEqual(0);
    expect(Math.max(...tiles.map(t => t.x + t.size)), 'right edge').toBeGreaterThanOrEqual(VIDEO_WIDTH);
    expect(Math.max(...tiles.map(t => t.y + t.size)), 'bottom edge').toBeGreaterThanOrEqual(VIDEO_HEIGHT);
  });

  it('fills in every URL placeholder and asks for sharp tiles when offered', () => {
    const tiles = tilesCoveringFrame(fitFrame([ELSTERNWICK]), TILE_LAYERS.dark);

    expect(tiles[0]!.url, 'no template placeholders may remain').not.toMatch(/[{}]/);
    expect(tiles[0]!.url, 'CARTO offers double-resolution tiles').toContain('@2x.png');
  });
});
