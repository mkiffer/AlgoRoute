// Tests for: geo.ts — longitude normalisation.

import { describe, it, expect } from 'vitest';
import { wrapLongitude } from './geo';

describe('wrapLongitude', () => {
  it.each([
    [144.95752, 144.95752],
    [504.95752, 144.95752],
    [-215.04248, 144.95752],
    [864.95752, 144.95752],
    [-180, -180],
    [0, 0],
  ])('maps %d to %d', (longitude, expected) => {
    expect(wrapLongitude(longitude)).toBeCloseTo(expected, 6);
  });

  // Rounding noise would needlessly alter coordinates that are already valid.
  it('leaves valid longitudes exactly as they are', () => {
    expect(wrapLongitude(144.95752)).toBe(144.95752);
  });
});
