package services

import (
	"context"
	"time"

	"algoroute/geo"
	"algoroute/graph"
	"algoroute/mapping"
)

// bboxPaddingDegrees is the margin added around the two geocoded coordinates
// when constructing the Overpass bounding box. 0.01 degrees ≈ 1 km, which
// ensures that roads near (but not exactly at) the geocoded points are included
// in the fetched network.
const bboxPaddingDegrees = 0.01

// maxBBoxAreaKm2 is the maximum allowed bounding box area for a route query.
// Queries exceeding this limit are rejected before hitting the Overpass API to
// prevent out-of-memory crashes from enormous responses. 500 km² covers roughly
// a 22 km × 22 km square, which is generous for city-scale routing.
const maxBBoxAreaKm2 = 500

// AddressRouteRequest describes an address-based routing request.
// GeocoderBaseURL, DestGeocoderBaseURL, and OverpassBaseURL are optional:
// when empty, the production API URLs are used. They exist so tests can
// substitute httptest servers without making live external calls.
type AddressRouteRequest struct {
	Origin      string // free-text address, e.g. "Glenhuntly Rd, Elsternwick"
	Destination string // free-text address, e.g. "Chapel St, South Yarra"
	Algorithm   string // AlgorithmDijkstra or AlgorithmAStar
	MapOpts     mapping.BuildOptions

	// Context cancels address lookups and the road data download when the
	// caller goes away. It is a field, as in http.Request, so existing callers
	// keep working; nil means the request cannot be cancelled.
	Context context.Context

	// OnStatus, when set, receives a user-facing message as each step begins.
	OnStatus func(message string)

	// Overrideable for testing — leave empty to use production endpoints.
	GeocoderBaseURL     string // base URL for origin geocoding (Nominatim)
	DestGeocoderBaseURL string // base URL for destination geocoding (Nominatim)
	OverpassBaseURL     string // base URL for Overpass road network fetch
	OverpassRetryDelays []time.Duration
}

// AddressRouteResult is the result of an address-based routing operation.
// Path and VisitedNodes carry full graph.Node values (NodeID + Coord) rather
// than bare NodeIDs so the HTTP layer can render overlays without a separate
// coordinate lookup.
type AddressRouteResult struct {
	Algorithm        string
	DistanceMeters   float64
	Path             []graph.Node // ordered nodes from origin snap to destination snap
	VisitedNodes     []graph.Node // settled nodes in expansion order, for traversal animation
	OriginCoord      geo.Coord    // the geocoded origin coordinate (not the snapped node)
	DestinationCoord geo.Coord    // the geocoded destination coordinate (not the snapped node)
}
