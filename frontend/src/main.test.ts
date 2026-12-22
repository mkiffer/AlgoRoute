// Tests for: main.ts — starting over with a third map click.
// Coverage intent: nothing from the previous route survives the reset.
// The map, network and export dialog are replaced; the animation is real.

/// <reference types="vite/client" />
import { describe, it, expect, vi, beforeEach } from 'vitest';
import pageHtml from './index.html?raw';
import type { Coord, RouteResponse } from './types';
import type { FetchRouteOptions } from './api';

const mapStub = vi.hoisted(() => ({
  onMapClick:           vi.fn(),
  setTileLayer:         vi.fn(),
  placeClickMarker:     vi.fn(),
  showRadiusCircle:     vi.fn(),
  hideRadiusCircle:     vi.fn(),
  clearRouteOverlays:   vi.fn(),
  clearVisitedLayer:    vi.fn(),
  clearAll:             vi.fn(),
  fitToBounds:          vi.fn(),
  startEmptyPolyline:   vi.fn(),
  drawCompletePolyline: vi.fn(),
  placeMarkers:         vi.fn(),
}));
const fetchRoute = vi.hoisted(() => vi.fn());

vi.mock('./map', () => ({ MapController: vi.fn(function () { return mapStub; }) }));
vi.mock('./export', () => ({ createExportDialog: () => ({ open: vi.fn() }) }));
vi.mock('./api', () => ({
  fetchRoute,
  fetchReverseGeocode: vi.fn().mockResolvedValue('12 Chapel St, South Yarra'),
  fetchSuggestions:    vi.fn().mockResolvedValue([]),
}));

const NEARBY: Coord = { lat: -37.82, lon: 144.97 };
const ROUTE: RouteResponse = {
  algorithm: 'dijkstra', distance_meters: 1000, path: [], visited_nodes: [],
  origin_coord: NEARBY, destination_coord: NEARBY,
};

const isShown = (id: string) => document.getElementById(id)!.style.display === 'block';
const findButton = () => document.getElementById('find-route-button') as HTMLButtonElement;

async function loadPage(): Promise<(coord: Coord) => Promise<void>> {
  const page = new DOMParser().parseFromString(pageHtml, 'text/html');
  page.querySelectorAll('script').forEach(script => script.remove());
  document.body.innerHTML = page.body.innerHTML;
  vi.resetModules();
  await import('./main');
  return mapStub.onMapClick.mock.lastCall![0];
}

beforeEach(() => { vi.clearAllMocks(); });

describe('starting over with a third map click', () => {
  it('hides the controls that belong to the previous route', async () => {
    fetchRoute.mockResolvedValue(ROUTE);
    const clickMap = await loadPage();
    await clickMap(NEARBY);
    await clickMap(NEARBY);
    document.getElementById('skip-button')!.click();
    expect(isShown('toggle-visited-button'), 'the finished route can be explored').toBe(true);

    await clickMap(NEARBY);

    expect(isShown('toggle-visited-button'), 'its nodes are no longer on the map').toBe(false);
    expect(isShown('export-button')).toBe(false);
  });

  // Retries can keep a request alive for a while after the user has moved on.
  it('cancels a route that is still being found', async () => {
    let requestSignal!: AbortSignal;
    fetchRoute.mockImplementation((_request: unknown, { signal }: FetchRouteOptions) => {
      requestSignal = signal!;
      return new Promise((_resolve, reject) => {
        signal!.addEventListener('abort', () => reject(signal!.reason));
      });
    });
    const clickMap = await loadPage();
    await clickMap(NEARBY);
    void clickMap(NEARBY);
    await vi.waitFor(() => expect(fetchRoute).toHaveBeenCalled());

    await clickMap(NEARBY);

    expect(requestSignal.aborted, 'the old route must not appear over the new pins').toBe(true);
    expect(findButton().disabled, 'another route can be requested').toBe(false);
    expect(document.getElementById('status-message')!.textContent).toContain('Origin set');
  });
});
