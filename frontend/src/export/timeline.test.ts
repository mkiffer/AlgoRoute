// Tests for: export/timeline.ts — mapping video time to animation state.
// Coverage intent: phase boundaries, exact video length, and empty searches.

import { describe, it, expect } from 'vitest';
import { createTimeline, timelineStateAt, frameCount, FINAL_HOLD_SECONDS } from './timeline';

describe('timelineStateAt', () => {
  it('starts with nothing explored and no route drawn', () => {
    const state = timelineStateAt(createTimeline(15, 1000), 0);

    expect(state, 'the first frame must be an untouched map')
      .toEqual({ exploredCount: 0, retreatProgress: 0, routeProgress: 0 });
  });

  it('explores nodes in proportion to elapsed time', () => {
    const timeline = createTimeline(15, 1000);

    const state = timelineStateAt(timeline, timeline.explorationSeconds / 2);

    expect(state.exploredCount, 'half the exploration time should reveal half the nodes').toBe(500);
    expect(state.routeProgress, 'the route must wait until exploration ends').toBe(0);
  });

  it('retreats and draws the route together once every node is explored', () => {
    const timeline = createTimeline(15, 1000);

    const state = timelineStateAt(timeline, timeline.explorationSeconds + timeline.routeDrawSeconds / 2);

    expect(state.exploredCount, 'all nodes are explored before the route starts').toBe(1000);
    expect(state.retreatProgress, 'retreat should be half done').toBeCloseTo(0.5);
    expect(state.routeProgress, 'route drawing stays in step with the retreat').toBeCloseTo(0.5);
  });

  // The hold gives viewers time to read the result before a social feed loops.
  it('holds the finished route at the end', () => {
    const state = timelineStateAt(createTimeline(10, 50), 10 - FINAL_HOLD_SECONDS);

    expect(state.routeProgress, 'the route must be complete when the hold starts').toBeCloseTo(1);
  });

  it('draws the route immediately when no nodes were explored', () => {
    const timeline = createTimeline(10, 0);

    expect(timeline.explorationSeconds, 'an empty search must not leave dead air').toBe(0);
    expect(timelineStateAt(timeline, 1).routeProgress, 'route should already be drawing').toBeGreaterThan(0);
  });
});

describe('frameCount', () => {
  it('produces exactly the chosen length at 30 fps', () => {
    expect(frameCount(createTimeline(15, 1000)), '15 s at 30 fps').toBe(450);
  });
});
