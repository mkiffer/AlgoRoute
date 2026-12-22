// api.ts — typed wrappers around the AlgoRoute backend REST API.
// All network I/O lives here. No other module calls fetch() directly.

import type { RouteResponse, SuggestResult, Algorithm, ReverseGeocodeResponse } from './types';

export interface RouteRequest {
  origin: string;
  destination: string;
  algorithm: Algorithm;
}

export interface FetchRouteOptions {
  // onStatus receives each progress message as the backend works.
  onStatus?: (message: string) => void;
  signal?:   AbortSignal;
}

// STREAM_CONTENT_TYPE asks the backend for live updates, one JSON event per line.
const STREAM_CONTENT_TYPE = 'application/x-ndjson';

// RouteEvent mirrors routeEvent in backend/server/stream.go.
type RouteEvent =
  | { type: 'status'; message: string }
  | { type: 'error';  message: string }
  | { type: 'result'; route: RouteResponse };

// fetchRoute sends a route request to POST /api/route and returns a typed
// RouteResponse. Throws an Error with the backend's error message on failure.
export async function fetchRoute(req: RouteRequest, options: FetchRouteOptions = {}): Promise<RouteResponse> {
  const response = await fetch('/api/route', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': STREAM_CONTENT_TYPE },
    body: JSON.stringify(req),
    signal: options.signal ?? null,
  });

  // Requests rejected before any work starts still get a plain JSON error.
  const isStream = response.headers.get('Content-Type')?.includes(STREAM_CONTENT_TYPE);
  if (isStream && response.body !== null) return readRouteStream(response.body, options.onStatus);

  const data = await response.json() as { error?: string } & RouteResponse;

  if (!response.ok || data.error) {
    throw new Error(data.error ?? response.statusText);
  }

  return data;
}

async function readRouteStream(
  body:      ReadableStream<Uint8Array>,
  onStatus?: (message: string) => void,
): Promise<RouteResponse> {
  for await (const line of readLines(body)) {
    const event = JSON.parse(line) as RouteEvent;
    if (event.type === 'result') return event.route;
    if (event.type === 'error') throw new Error(event.message);
    onStatus?.(event.message);
  }
  throw new Error('The connection to the server was lost. Try again.');
}

// readLines reassembles lines, because network chunks can split them anywhere.
async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader  = body.getReader();
  const decoder = new TextDecoder();
  let unfinishedLine = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (unfinishedLine + decoder.decode(value, { stream: true })).split('\n');
    unfinishedLine = lines.pop() ?? '';
    yield* lines.filter(line => line !== '');
  }
}

// fetchSuggestions fetches address autocomplete results from GET /api/suggest.
// Returns an empty array on any failure — suggestions are non-critical.
export async function fetchSuggestions(query: string): Promise<SuggestResult[]> {
  try {
    const response = await fetch('/api/suggest?q=' + encodeURIComponent(query));
    if (!response.ok) return [];
    return response.json() as Promise<SuggestResult[]>;
  } catch {
    return [];
  }
}

// fetchReverseGeocode converts a coordinate into a human-readable address by
// calling GET /api/reverse. Returns "" on any failure — the pin is still
// placed and the user can type an address manually.
export async function fetchReverseGeocode(lat: number, lon: number): Promise<string> {
  try {
    const url = '/api/reverse?lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lon);
    const response = await fetch(url);
    if (!response.ok) return '';
    const data = await response.json() as ReverseGeocodeResponse;
    return data.address;
  } catch {
    return '';
  }
}
