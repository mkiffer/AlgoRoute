import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchRoute, fetchSuggestions, fetchReverseGeocode } from './api';
import type { RouteResponse, SuggestResult } from './types';

// ---------------------------------------------------------------------------
// fetchRoute
// ---------------------------------------------------------------------------

describe('fetchRoute', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sends a POST with JSON body and returns parsed RouteResponse', async () => {
    const mockResponse: RouteResponse = {
      algorithm: 'dijkstra',
      distance_meters: 1200,
      path: [{ node_id: 1, lat: -37.82, lon: 144.97 }],
      visited_nodes: [{ lat: -37.82, lon: 144.97 }],
      origin_coord: { lat: -37.82, lon: 144.97 },
      destination_coord: { lat: -37.83, lon: 144.98 },
    };

    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify(mockResponse), { status: 200 })
    );

    const result = await fetchRoute({
      origin: 'Origin St',
      destination: 'Dest Ave',
      algorithm: 'dijkstra',
    });

    expect(result).toEqual(mockResponse);

    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/route');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      origin: 'Origin St',
      destination: 'Dest Ave',
      algorithm: 'dijkstra',
    });
  });

  it('throws when the response contains an error field', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'route not found' }), { status: 500 })
    );

    await expect(
      fetchRoute({ origin: 'A', destination: 'B', algorithm: 'astar' })
    ).rejects.toThrow('route not found');
  });

  it('throws when ok is false and there is no error field', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({}), { status: 400, statusText: 'Bad Request' })
    );

    await expect(
      fetchRoute({ origin: 'A', destination: 'B', algorithm: 'dijkstra' })
    ).rejects.toThrow('Bad Request');
  });
});

describe('fetchRoute live updates', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  const REQUEST = { origin: 'A', destination: 'B', algorithm: 'dijkstra' as const };

  function streamInChunks(...chunks: string[]): Response {
    const body = new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    });
    return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } });
  }

  // Network chunks do not line up with messages, so lines arrive split.
  it('reports each status and returns the route', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(streamInChunks(
      '{"type":"status","message":"Finding"}\n{"type":"sta',
      'tus","message":"Downloading"}\n{"type":"result","route":{"algorithm":"dijkstra"}}\n',
    ));
    const onStatus = vi.fn();

    const route = await fetchRoute(REQUEST, { onStatus });

    expect(onStatus.mock.calls.flat()).toEqual(['Finding', 'Downloading']);
    expect(route.algorithm).toBe('dijkstra');
  });

  it('throws the streamed error message', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(streamInChunks('{"type":"error","message":"Service is busy."}\n'));

    await expect(fetchRoute(REQUEST)).rejects.toThrow('Service is busy.');
  });

  it('reports a connection that ends without a route', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(streamInChunks('{"type":"status","message":"Finding"}\n'));

    await expect(fetchRoute(REQUEST)).rejects.toThrow('connection to the server was lost');
  });
});

// ---------------------------------------------------------------------------
// fetchSuggestions
// ---------------------------------------------------------------------------

describe('fetchSuggestions', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('fetches from /api/suggest with URL-encoded query and returns results', async () => {
    const mockResults: SuggestResult[] = [
      { display_name: 'Chapel St, South Yarra', lat: -37.84, lon: 144.99 },
    ];

    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify(mockResults), { status: 200 })
    );

    const results = await fetchSuggestions('Chapel St');

    expect(results).toEqual(mockResults);

    const [url] = vi.mocked(fetch).mock.calls[0] as [string];
    expect(url).toBe('/api/suggest?q=Chapel%20St');
  });

  it('returns an empty array when the response is not ok', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('', { status: 503 })
    );

    const results = await fetchSuggestions('anything');
    expect(results).toEqual([]);
  });

  it('returns an empty array on network error', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('Network failure'));

    const results = await fetchSuggestions('anything');
    expect(results).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// fetchReverseGeocode
// ---------------------------------------------------------------------------

describe('fetchReverseGeocode', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('fetches from /api/reverse with encoded lat/lon and returns address string', async () => {
    // Verifies the URL is built correctly and the address field is extracted.
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ address: 'Test Street, Melbourne' }), { status: 200 })
    );

    const address = await fetchReverseGeocode(-37.8136, 144.9631);

    expect(address).toBe('Test Street, Melbourne');

    const [url] = vi.mocked(fetch).mock.calls[0] as [string];
    expect(url).toContain('/api/reverse');
    expect(url).toContain('lat=');
    expect(url).toContain('lon=');
  });

  it('returns empty string on any failure', async () => {
    // Non-ok responses must degrade gracefully — the pin is still placed and
    // the user can type an address manually.
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('', { status: 503 })
    );

    const address = await fetchReverseGeocode(-37.8136, 144.9631);
    expect(address).toBe('');
  });
});
