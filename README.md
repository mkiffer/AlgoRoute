# AlgoRoute

AlgoRoute finds driving routes on real OpenStreetMap roads and animates how
each search algorithm explores the road network to get there. Type two
addresses (or click two points on the map), pick an algorithm, and watch
Dijkstra, A\*, Greedy Best-First or Bidirectional Dijkstra fan out across the
streets before the final route is drawn.

![A finished 6.54 km A* route from Glenhuntly Rd, Elsternwick to Chapel St, South Yarra, drawn on the map](docs/screenshots/route.webp)

## Features

- **Real road data.** The backend downloads the drivable roads around your
  trip from the [Overpass API](https://overpass-api.de/), builds a directed
  graph from them and respects one-way streets and motorway ramps.
- **Four algorithms to compare.** Dijkstra, A\*, Greedy Best-First and
  Bidirectional Dijkstra, each animated in its own colour.
- **Address search with autocomplete**, backed by
  [Nominatim](https://nominatim.openstreetmap.org/).
- **Click-to-place routing.** Click once for the origin and again for the
  destination; drag either pin to re-route.
- **Animation controls.** Three speeds, a skip button, and a toggle to show or
  hide the explored nodes once the route is drawn.
- **Four map styles**: Standard (OpenStreetMap), Dark, Voyager and Minimal
  (CARTO). CARTO now watermarks tiles requested without an API key, so Standard
  is the default.
- **Video export**: save a route's animation as a vertical MP4 for social media.

## Screenshots

### Dijkstra vs A\*

The same trip, with the explored nodes shown. Both find the same 6.54 km route,
but Dijkstra explores 15,799 nodes and A\* only 5,941. The map zooms to fit the
explored area, so the two views are at different scales.

| Dijkstra | A\* |
|---|---|
| ![Dijkstra's explored nodes spreading in all directions around the origin](docs/screenshots/explored-dijkstra.webp) | ![A*'s explored nodes concentrated between the origin and the destination](docs/screenshots/explored-astar.webp) |

### Address autocomplete

![Five address suggestions listed under the Origin field for "Lygon Street"](docs/screenshots/autocomplete.webp)

### Click-to-place

Click the map to set the origin (green) and again to set the destination (red).
The addresses are filled in and the route is found automatically.

![A 7.30 km A* route between two clicked points in Prahran and Collingwood](docs/screenshots/click-to-place.webp)

## Algorithms

All four run on the same graph: nodes are OSM road nodes, and each edge weight
is the Haversine distance in metres between its two ends.

| Algorithm | Value sent by the UI | Finds the shortest route? | How it searches |
|---|---|---|---|
| Dijkstra | `dijkstra` | Yes | Expands outward from the origin in order of distance travelled, so it explores a roughly circular area. |
| A\* | `astar` | Yes | Like Dijkstra, but adds the straight-line distance to the destination as a heuristic, so the search leans toward the goal and visits far fewer nodes. |
| Greedy Best-First | `greedy` | Not always | Uses only the straight-line distance to the destination. Very fast, but it can commit to a corridor that turns out longer. The reported distance is the real length of the route it found, so you can compare it with the optimum. |
| Bidirectional Dijkstra | `bidijkstra` | Yes | Runs one Dijkstra forward from the origin and one backward from the destination, and stops when the two frontiers meet. |

The priority queue is an indexed binary min-heap with decrease-key
(`backend/routefinding/indexed_heap.go`).

## How a request works

```
Browser (TypeScript + Leaflet)
   │  POST /api/route {origin, destination, algorithm}
   ▼
Go HTTP server (backend/server)
   │  1. Geocode both addresses          → Nominatim
   │  2. Build a padded bounding box      (max 500 km²)
   │  3. Fetch drivable roads in the box  → Overpass API (cached, LRU + 1 h TTL)
   │  4. Map OSM ways to a directed graph (one-way tags respected)
   │  5. Snap both points to the nearest graph node
   │  6. Run the chosen algorithm
   ▼
JSON: path, distance_meters, visited_nodes, origin/destination coords
```

The frontend replays `visited_nodes` as the exploration animation, then draws
`path` as the route.

## Project layout

```
backend/        Go server and routing engine (standard library only)
  api/overpass/   Overpass API client and OSM response types
  geo/            Coordinates, bounding boxes, Haversine, Nominatim geocoding
  graph/          Directed graph (adjacency list) and nearest-node snapping
  mapping/        OSM ways → graph, including one-way handling
  routefinding/   Dijkstra, A*, Greedy Best-First, Bidirectional Dijkstra, heap
  services/       Pipeline orchestration and the road-network cache
  server/         HTTP handlers, CORS, panic recovery, static file serving
frontend/       TypeScript + Vite + Leaflet single-page app
backend-hs/     Work-in-progress Haskell port of the backend (a learning project)
```

## HTTP API

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/route` | Route between two addresses. Body: `{"origin": "...", "destination": "...", "algorithm": "astar"}` |
| `GET` | `/api/suggest?q=...` | Address autocomplete suggestions |
| `GET` | `/api/reverse?lat=...&lon=...` | Turn a map click into an address |

Example:

```bash
curl -s localhost:8080/api/route \
  -H 'Content-Type: application/json' \
  -d '{"origin":"Glenhuntly Rd, Elsternwick","destination":"Chapel St, South Yarra","algorithm":"astar"}' \
  | jq '{algorithm, distance_meters, path_nodes: (.path|length), visited: (.visited_nodes|length)}'
```

## Running locally

You need Go 1.25 or newer and Node.js 20.19 or newer (Vite 7). The app calls Overpass,
Nominatim and the OpenStreetMap/CARTO tile servers, so it needs internet
access.

**Quick start** (builds the frontend, then serves it from the Go binary on
port 8080):

```bash
./dev.sh
```

`dev.sh` opens the browser with macOS's `open` command; on Linux, run the steps
by hand:

```bash
cd frontend && npm ci && npm run build && cd ..
cd backend && go build -o /tmp/algoroute . && /tmp/algoroute -serve -port 8080
# then open http://localhost:8080
```

**Development mode** (Vite hot reload, with `/api/*` proxied to the backend):

```bash
# Terminal 1
cd backend && go build -o /tmp/algoroute . && /tmp/algoroute -serve -port 8080

# Terminal 2
cd frontend && npm ci && npm run dev    # http://localhost:5173
```

**CLI mode** routes between two OSM node IDs in a saved Overpass JSON file:

```bash
/tmp/algoroute -data area.json -start 123 -end 456 -algo astar
```

## Tests

```bash
cd backend && go test ./...       # Go unit and HTTP handler tests
cd frontend && npm test           # Vitest + jsdom
cd frontend && npm run typecheck  # tsc --noEmit
```

The Haskell port has its own instructions in
[`backend-hs/TESTING.md`](backend-hs/TESTING.md).

Component status, test counts and known issues are tracked in
[`PROJECT_STATE.md`](PROJECT_STATE.md).

## Data and attribution

Road data and geocoding © [OpenStreetMap](https://www.openstreetmap.org/copyright)
contributors, used under the ODbL. Map tiles © OpenStreetMap contributors and
© [CARTO](https://carto.com/attributions). Please keep within the
[Nominatim](https://operations.osmfoundation.org/policies/nominatim/) and
Overpass usage policies when running the app.
