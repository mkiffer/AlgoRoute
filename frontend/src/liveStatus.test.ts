// Tests for: liveStatus.ts — showing that a slow step is still running.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { LiveStatus } from './liveStatus';

describe('LiveStatus', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('shows a new step immediately', () => {
    const show = vi.fn();

    new LiveStatus(show).update('Downloading road data…');

    expect(show).toHaveBeenLastCalledWith('Downloading road data…');
  });

  // Overpass can take 30 s to answer; a frozen message looks like a crash.
  it('counts seconds while a step is slow, restarting for the next step', () => {
    const show = vi.fn();
    const status = new LiveStatus(show);
    status.update('Downloading road data…');

    vi.advanceTimersByTime(5000);
    expect(show).toHaveBeenLastCalledWith('Downloading road data… (5 s)');

    status.update('Calculating the route…');
    expect(show).toHaveBeenLastCalledWith('Calculating the route…');
  });

  it('stays silent after it is stopped', () => {
    const show = vi.fn();
    const status = new LiveStatus(show);
    status.update('Downloading road data…');
    status.stop();
    show.mockClear();

    vi.advanceTimersByTime(10_000);

    expect(show, 'it must not overwrite the final result').not.toHaveBeenCalled();
  });
});
