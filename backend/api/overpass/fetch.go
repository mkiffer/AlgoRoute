package overpass

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"algoroute/geo"
)

const overpassAPIURL = "https://overpass-api.de/api/interpreter"

// maxResponseBytes is the maximum Overpass response body size we will read into
// memory. 10 MB is generous for city-scale queries but prevents out-of-memory
// crashes when a large bounding box (e.g. Melbourne → Geelong) returns 100+ MB.
const maxResponseBytes = 10 << 20 // 10 MB

// driveableHighwayTypes is the set of OSM highway tag values that represent
// roads a car can legally drive on. Footways, cycleways, and service roads
// are excluded to keep the graph focused on driveable routes.
//
// The *_link values are ramps and slip roads. OSM maps them as separate ways,
// so leaving them out would disconnect motorways and trunks from every other
// road and the router could never enter or leave them.
const driveableHighwayTypes = `motorway|motorway_link|trunk|trunk_link|primary|primary_link|` +
	`secondary|secondary_link|tertiary|tertiary_link|residential|unclassified|living_street`

// overpassHTTPClient is used for all Overpass API requests. The 30-second
// timeout handles large bounding boxes that can return several MB of data;
// shorter timeouts cause spurious failures on slower connections.
var overpassHTTPClient = &http.Client{Timeout: 30 * time.Second}

// BuildOverpassQuery returns an Overpass QL query that fetches all driveable
// way elements (and their member nodes) within bbox.
//
// The bbox coordinates follow the Overpass convention: south,west,north,east
// which corresponds to MinLat,MinLon,MaxLat,MaxLon. The >;out body; idiom
// causes Overpass to also emit every node referenced by a matched way, so the
// response contains both ways and the coordinate data for their nodes.
//
// Exported so it can be unit-tested without making live HTTP calls.
func BuildOverpassQuery(bbox geo.BBox) string {
	// Overpass bbox argument order: (south, west, north, east)
	bboxStr := fmt.Sprintf("%.6f,%.6f,%.6f,%.6f",
		bbox.MinLat, bbox.MinLon, bbox.MaxLat, bbox.MaxLon,
	)
	return fmt.Sprintf(
		`[out:json];(way["highway"~"^(%s)$"](%s);>;);out body;`,
		driveableHighwayTypes, bboxStr,
	)
}

// FetchFromAPI queries the live Overpass API for all driveable road ways within
// bbox and returns a parsed Response ready for mapping.BuildNetwork.
func FetchFromAPI(bbox geo.BBox) (Response, error) {
	return FetchFromAPIWithBaseURL(bbox, overpassAPIURL)
}

// FetchFromAPIWithBaseURL is the testable core of FetchFromAPI. It accepts a
// base URL so unit tests can point it at an httptest server. Production code
// calls FetchFromAPI, which passes overpassAPIURL.
func FetchFromAPIWithBaseURL(bbox geo.BBox, baseURL string) (Response, error) {
	return fetchOnce(context.Background(), overpassHTTPClient, bbox, baseURL)
}

// fetchOnce makes a single request with no retries (see FetchWithRetry).
func fetchOnce(ctx context.Context, client *http.Client, bbox geo.BBox, baseURL string) (Response, error) {
	query := BuildOverpassQuery(bbox)

	form := url.Values{"data": {query}}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL, strings.NewReader(form.Encode()))
	if err != nil {
		return Response{}, fmt.Errorf("build overpass request: %w", err)
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	// Overpass rejects Go's default User-Agent with HTTP 406, so every request
	// identifies the application with the shared AlgoRoute User-Agent.
	req.Header.Set("User-Agent", geo.UserAgent)

	resp, err := client.Do(req)
	if err != nil {
		return Response{}, fmt.Errorf("overpass HTTP request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return Response{}, &StatusError{StatusCode: resp.StatusCode}
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
	if err != nil {
		return Response{}, fmt.Errorf("read overpass response body: %w", err)
	}
	if len(body) > maxResponseBytes {
		return Response{}, fmt.Errorf(
			"overpass response too large (>%d MB): try a smaller area",
			maxResponseBytes>>20,
		)
	}

	var response Response
	if err := json.Unmarshal(body, &response); err != nil {
		return Response{}, fmt.Errorf("unmarshal overpass response: %w", err)
	}

	// Populate the derived slices and map that the mapping layer depends on.
	// This replicates the post-unmarshal logic in LoadNetworkFromJSON so that
	// both file-based and HTTP-based responses have identical structure.
	response.NodeByID = make(map[int64]Element)
	for _, element := range response.Elements {
		switch element.Type {
		case "way":
			response.Ways = append(response.Ways, element)
		case "node":
			response.Nodes = append(response.Nodes, element)
			response.NodeByID[element.Id] = element
		}
	}

	return response, nil
}
