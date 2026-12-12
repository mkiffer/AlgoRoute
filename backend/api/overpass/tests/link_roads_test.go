/*
Tests for: api/overpass/fetch.go — which highway types the query fetches.
Coverage intent:
  - Ramps and slip roads (*_link) are fetched, so motorways and trunks
    connect to the local street network.
  - Non-driveable ways (footway, cycleway) are still excluded.

Compiles the highway regex embedded in the query with Go's regexp package,
which agrees with Overpass on this simple alternation.
*/
package overpass_test

import (
	"regexp"
	"testing"

	"algoroute/api/overpass"
	"algoroute/geo"
)

// mustHighwayFilter extracts and compiles the highway value regex from the
// Overpass query built for a sample bbox.
func mustHighwayFilter(t *testing.T) *regexp.Regexp {
	t.Helper()
	query := overpass.BuildOverpassQuery(geo.BBox{MinLat: -37.85, MinLon: 144.95, MaxLat: -37.80, MaxLon: 145.00})
	match := regexp.MustCompile(`\["highway"~"([^"]+)"\]`).FindStringSubmatch(query)
	if match == nil {
		t.Fatalf("no highway regex filter found in query:\n%s", query)
	}
	return regexp.MustCompile(match[1])
}

func TestBuildOverpassQuery_IncludesLinkRoads(t *testing.T) {
	filter := mustHighwayFilter(t)
	for _, highway := range []string{
		"motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link",
		"motorway", "residential",
	} {
		if !filter.MatchString(highway) {
			t.Errorf("highway=%s is not fetched — without ramps the motorway network is cut off from local streets", highway)
		}
	}
}

func TestBuildOverpassQuery_ExcludesNonDriveableWays(t *testing.T) {
	filter := mustHighwayFilter(t)
	for _, highway := range []string{"footway", "cycleway", "path", "steps"} {
		if filter.MatchString(highway) {
			t.Errorf("highway=%s should not be fetched", highway)
		}
	}
}
