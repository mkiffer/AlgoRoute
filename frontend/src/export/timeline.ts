// timeline.ts — maps a moment in the exported video to the animation state.
// Pure functions of time (rather than the live animation's setInterval ticks)
// so the preview and the encoder show identical frames at any speed.

export const FRAMES_PER_SECOND = 30;

// Time spent on the finished route so viewers can read the result.
export const FINAL_HOLD_SECONDS = 2;

// Longer than the live app's 800 ms retreat: on a phone-sized video the route
// reveal is the payoff and is easy to miss at full speed.
const ROUTE_DRAW_SECONDS = 1.5;

export interface Timeline {
  totalSeconds:       number;
  explorationSeconds: number;
  routeDrawSeconds:   number;
  visitedCount:       number;
}

export interface TimelineState {
  exploredCount:   number;
  retreatProgress: number; // 0 = all explored nodes visible, 1 = all removed
  routeProgress:   number; // 0 = no route, 1 = complete route
}

export function createTimeline(totalSeconds: number, visitedCount: number): Timeline {
  const animatedSeconds  = totalSeconds - FINAL_HOLD_SECONDS;
  const routeDrawSeconds = visitedCount === 0 ? animatedSeconds : ROUTE_DRAW_SECONDS;
  return {
    totalSeconds,
    explorationSeconds: animatedSeconds - routeDrawSeconds,
    routeDrawSeconds,
    visitedCount,
  };
}

export function timelineStateAt(timeline: Timeline, seconds: number): TimelineState {
  const { explorationSeconds, routeDrawSeconds, visitedCount } = timeline;
  if (seconds < explorationSeconds) {
    return {
      exploredCount:   Math.floor(visitedCount * seconds / explorationSeconds),
      retreatProgress: 0,
      routeProgress:   0,
    };
  }
  const progress = Math.min(1, (seconds - explorationSeconds) / routeDrawSeconds);
  return { exploredCount: visitedCount, retreatProgress: progress, routeProgress: progress };
}

export function frameCount(timeline: Timeline): number {
  return Math.round(timeline.totalSeconds * FRAMES_PER_SECOND);
}
