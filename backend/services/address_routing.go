package services

import (
	"context"
	"fmt"

	"algoroute/api/overpass"
	"algoroute/geo"
	"algoroute/graph"
	"algoroute/mapping"
)

// RouteByAddress performs the full address-to-route pipeline:
//  1. Geocode origin and destination strings to coordinates.
//  2. Build a padded bounding box that encloses both coordinates.
//  3. Fetch the road network from the Overpass API for that bounding box.
//  4. Build a graph.Network from the Overpass response.
//  5. Snap both coordinates to their nearest graph nodes.
//  6. Run the configured routing algorithm between the two snapped nodes.
//  7. Enrich the path with per-node coordinates for map rendering.
func (s *RoutingService) RouteByAddress(req AddressRouteRequest) (AddressRouteResult, error) {
	ctx := req.Context
	if ctx == nil {
		ctx = context.Background()
	}
	reportStatus := req.OnStatus
	if reportStatus == nil {
		reportStatus = func(string) {}
	}

	// Step 1: Geocode origin.
	// Use a per-field base URL so tests can serve independent fake Nominatim
	// responses for origin and destination without request-routing logic.
	reportStatus("Finding the start address…")
	originCoord, err := geocodeWithOptionalOverride(ctx, req.Origin, req.GeocoderBaseURL)
	if err != nil {
		return AddressRouteResult{}, fmt.Errorf("geocode origin: %w", err)
	}

	// Step 1b: Geocode destination.
	reportStatus("Finding the destination address…")
	destinationCoord, err := geocodeWithOptionalOverride(ctx, req.Destination, req.DestGeocoderBaseURL)
	if err != nil {
		return AddressRouteResult{}, fmt.Errorf("geocode destination: %w", err)
	}

	// Step 2: Build a padded bounding box so that roads near (but not
	// exactly at) the geocoded coordinates are included in the fetch.
	bbox := geo.BBoxFromCoords(originCoord, destinationCoord, bboxPaddingDegrees)

	// Step 2b: Reject queries that span too large an area. A Melbourne → Geelong
	// query (75 km) produces a ~1,800 km² bbox whose Overpass response can exceed
	// 100 MB, crashing the process.
	areaKm2 := bbox.ApproxAreaKm2()
	if areaKm2 > maxBBoxAreaKm2 {
		return AddressRouteResult{}, fmt.Errorf(
			"query area too large (%.0f km²): maximum is %.0f km² — try closer addresses",
			areaKm2, float64(maxBBoxAreaKm2),
		)
	}

	// Step 3: Fetch the road network, using the cache when available.
	// The cache is keyed by bbox so that two requests covering the same area
	// (e.g. Dijkstra then A* on the same route) share one Overpass fetch.
	var overpassResponse overpass.Response
	servedFromCache := false
	if s.networkCache != nil {
		overpassResponse, servedFromCache = s.networkCache.Lookup(bbox)
	}
	if !servedFromCache {
		overpassResponse, err = overpass.FetchWithRetry(ctx, bbox, overpass.FetchOptions{
			OnStatus:    reportStatus,
			BaseURL:     req.OverpassBaseURL,
			RetryDelays: req.OverpassRetryDelays,
		})
		if err != nil {
			return AddressRouteResult{}, fmt.Errorf("fetch road network: %w", err)
		}
		if s.networkCache != nil {
			s.networkCache.Store(bbox, overpassResponse)
		}
	}

	if len(overpassResponse.Ways) == 0 {
		return AddressRouteResult{}, fmt.Errorf(
			"no driveable roads found in bounding box — " +
				"the area between the two addresses may have no OSM road data",
		)
	}

	// Step 4: Build graph.Network from the Overpass response.
	// MapOpts.AssumeBidirectional controls how untagged ways are treated.
	// Ways with explicit oneway tags are always respected regardless of this option.
	reportStatus("Building the road network…")
	network, _, err := mapping.BuildNetwork(overpassResponse, req.MapOpts)
	if err != nil {
		return AddressRouteResult{}, fmt.Errorf("build network: %w", err)
	}

	// Step 5: Snap geocoded coordinates to the nearest graph nodes.
	startNodeID, err := graph.NearestNode(network, originCoord)
	if err != nil {
		return AddressRouteResult{}, fmt.Errorf("snap origin to network: %w", err)
	}
	goalNodeID, err := graph.NearestNode(network, destinationCoord)
	if err != nil {
		return AddressRouteResult{}, fmt.Errorf("snap destination to network: %w", err)
	}

	// Step 6: Run the routing algorithm.
	reportStatus("Calculating the route…")
	routeResult, err := s.router.Route(network, startNodeID, goalNodeID)
	if err != nil {
		return AddressRouteResult{}, fmt.Errorf("route: %w", err)
	}

	// Step 7: Enrich path with coordinates so the HTTP layer can render a
	// polyline without a separate node-coordinate lookup.
	pathNodes := make([]graph.Node, len(routeResult.Path))
	for i, nodeID := range routeResult.Path {
		pathNodes[i] = network.Nodes[nodeID]
	}

	// Step 7b: Enrich visited nodes with coordinates for the traversal animation.
	visitedNodes := make([]graph.Node, len(routeResult.VisitedNodes))
	for i, nodeID := range routeResult.VisitedNodes {
		visitedNodes[i] = network.Nodes[nodeID]
	}

	return AddressRouteResult{
		Algorithm:        s.algorithm,
		DistanceMeters:   routeResult.Distance,
		Path:             pathNodes,
		VisitedNodes:     visitedNodes,
		OriginCoord:      originCoord,
		DestinationCoord: destinationCoord,
	}, nil
}

// geocodeWithOptionalOverride calls GeocodeWithBaseURL when a non-empty
// overrideBaseURL is provided (used by tests), or Geocode when empty
// (production path). This avoids leaking test-only parameters into the
// production Geocode signature.
func geocodeWithOptionalOverride(ctx context.Context, address, overrideBaseURL string) (geo.Coord, error) {
	if overrideBaseURL != "" {
		return geo.GeocodeWithBaseURL(ctx, address, overrideBaseURL)
	}
	return geo.Geocode(ctx, address)
}
