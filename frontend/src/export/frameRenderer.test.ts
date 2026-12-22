// Tests for: export/frameRenderer.ts — what each video frame contains.
// A recording canvas stands in for the real one because jsdom cannot draw;
// actual pixels are checked by exporting in a browser.

import { describe, it, expect, vi } from 'vitest';
import { RouteFrameRenderer, type VideoLabels } from './frameRenderer';
import { createTimeline } from './timeline';
import type { RouteResponse } from '../types';

const VISITED_COUNT = 1000;
const LABELS: VideoLabels = { origin: 'Elsternwick', destination: 'South Yarra' };

function makeRoute(algorithm = 'dijkstra'): RouteResponse {
  const visited = Array.from({ length: VISITED_COUNT }, (_, i) => ({ lat: -37.88 + i * 4e-5, lon: 145 }));
  const origin = visited[0]!;
  const destination = visited[VISITED_COUNT - 1]!;
  return {
    algorithm,
    distance_meters: 8420,
    path: [{ node_id: 1, ...origin }, { node_id: 2, ...destination }],
    visited_nodes: visited,
    origin_coord: origin,
    destination_coord: destination,
  };
}

function makeRecordingContext() {
  const context = {
    canvas: { width: 1080, height: 1920 },
    arc: vi.fn(), clearRect: vi.fn(), lineTo: vi.fn(), moveTo: vi.fn(), beginPath: vi.fn(),
    fill: vi.fn(), stroke: vi.fn(), drawImage: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    measureText: (text: string) => ({ width: text.length * 20 }),
  };
  return context as typeof context & CanvasRenderingContext2D;
}

function setup(route = makeRoute()) {
  const output = makeRecordingContext();
  const explorationLayer = makeRecordingContext();
  const renderer = new RouteFrameRenderer({
    output, explorationLayer, route,
    background: {} as CanvasImageSource,
    attribution: '© OpenStreetMap contributors',
  });
  const timeline = createTimeline(15, route.visited_nodes.length);
  const drawnText = () => output.fillText.mock.calls.map(call => call[0] as string);
  return { renderer, output, explorationLayer, timeline, drawnText };
}

describe('RouteFrameRenderer exploration', () => {
  // Redrawing every node on every frame would make long exports quadratic.
  it('adds only newly explored nodes to the retained layer', () => {
    const { renderer, explorationLayer, timeline } = setup();

    renderer.drawFrame(timeline, timeline.explorationSeconds * 0.5, LABELS);
    renderer.drawFrame(timeline, timeline.explorationSeconds * 0.75, LABELS);

    expect(explorationLayer.arc, 'each of the 750 nodes should be drawn once').toHaveBeenCalledTimes(750);
  });

  it('starts over when the preview loops back to the beginning', () => {
    const { renderer, explorationLayer, timeline } = setup();
    renderer.drawFrame(timeline, timeline.explorationSeconds * 0.5, LABELS);
    explorationLayer.arc.mockClear();

    renderer.drawFrame(timeline, timeline.explorationSeconds * 0.1, LABELS);

    expect(explorationLayer.clearRect, 'the old nodes must be erased').toHaveBeenCalled();
    expect(explorationLayer.arc, 'only the first 100 nodes belong here').toHaveBeenCalledTimes(100);
  });

  it('connects tendril-style nodes with lines', () => {
    const { renderer, explorationLayer, timeline } = setup(makeRoute('astar'));

    renderer.drawFrame(timeline, timeline.explorationSeconds * 0.5, LABELS);

    expect(explorationLayer.lineTo, 'every node but the seed joins a neighbour').toHaveBeenCalledTimes(499);
  });

  it('removes some nodes mid-retreat and all of them by the end', () => {
    const { renderer, explorationLayer, timeline } = setup();
    renderer.drawFrame(timeline, timeline.explorationSeconds + timeline.routeDrawSeconds / 2, LABELS);
    const remainingMidRetreat = explorationLayer.arc.mock.calls.length;
    explorationLayer.arc.mockClear();

    renderer.drawFrame(timeline, timeline.totalSeconds, LABELS);

    expect(remainingMidRetreat, 'some nodes should remain').toBeGreaterThan(0);
    expect(remainingMidRetreat, 'some nodes should be gone').toBeLessThan(VISITED_COUNT);
    expect(explorationLayer.arc, 'the final frame shows only the route').not.toHaveBeenCalled();
  });
});

describe('RouteFrameRenderer overlays', () => {
  it('shows the algorithm, places, branding, node count and attribution', () => {
    const { renderer, timeline, drawnText } = setup(makeRoute('astar'));

    renderer.drawFrame(timeline, timeline.explorationSeconds / 2, LABELS);

    expect(drawnText()).toEqual(expect.arrayContaining([
      'ALGOROUTE', 'A*', 'Elsternwick → South Yarra', '500', '© OpenStreetMap contributors',
    ]));
  });

  it('shows the distance once the route is drawn', () => {
    const { renderer, timeline, drawnText } = setup();

    renderer.drawFrame(timeline, timeline.totalSeconds, LABELS);

    expect(drawnText()).toEqual(expect.arrayContaining(['8.42 km', '1,000 nodes explored']));
  });

  it.each([
    [{ origin: '', destination: '' }, []],
    [{ origin: ' ', destination: 'Kew' }, ['Kew']],
  ])('omits cleared places: %o', (labels, expected) => {
    const { renderer, timeline, drawnText } = setup();

    renderer.drawFrame(timeline, 0, labels);

    const placeText = drawnText().filter(text => text.includes('→') || text === 'Kew');
    expect(placeText, 'a cleared label must leave no trace').toEqual(expected);
  });

  it('shortens places that are too wide for the frame', () => {
    const { renderer, timeline, drawnText } = setup();

    renderer.drawFrame(timeline, 0, { origin: 'x'.repeat(100), destination: 'Kew' });

    expect(drawnText().some(text => text.endsWith('…')), 'long labels end in an ellipsis').toBe(true);
  });
});
