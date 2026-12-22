/*
Tests for: mapping/road_mapper.go — implied one-way roads.
Coverage intent:
  - junction=roundabout, junction=circular, highway=motorway and
    highway=motorway_link are treated as one-way even without a oneway tag, so only the forward edge is added
    even when AssumeBidirectional=true.
  - An explicit oneway tag on such a way still wins (oneway=no keeps both
    directions; oneway=-1 keeps only the backward edge).
  - Ordinary untagged roads keep following AssumeBidirectional.

Reference: https://wiki.openstreetmap.org/wiki/Key:oneway (implied values).
*/
package mapping_tests

import (
	"testing"

	"algoroute/api/overpass"
	"algoroute/graph"
	"algoroute/mapping"
)

// buildTwoNodeWayWithTags creates an in-memory Overpass response with two
// nodes joined by one way carrying exactly the given tags.
func buildTwoNodeWayWithTags(fromID, toID int64, tags map[string]string) overpass.Response {
	lat1, lon1 := 1.0, 1.0
	lat2, lon2 := 2.0, 2.0

	fromNode := overpass.Element{Type: "node", Id: fromID, Lat: &lat1, Lon: &lon1}
	toNode := overpass.Element{Type: "node", Id: toID, Lat: &lat2, Lon: &lon2}
	way := overpass.Element{Type: "way", Id: 9999, Nodes: []int64{fromID, toID}, Tags: tags}

	return overpass.Response{
		Ways:     []overpass.Element{way},
		Nodes:    []overpass.Element{fromNode, toNode},
		NodeByID: map[int64]overpass.Element{fromID: fromNode, toID: toNode},
	}
}

// mustBuildEdgeCounts builds a network from tags with AssumeBidirectional=true
// and returns how many edges leave the first node (forward) and the second
// node (backward).
func mustBuildEdgeCounts(t *testing.T, tags map[string]string) (forward, backward int) {
	t.Helper()
	const fromID, toID = int64(100), int64(200)
	net, _, err := mapping.BuildNetwork(
		buildTwoNodeWayWithTags(fromID, toID, tags),
		mapping.BuildOptions{AssumeBidirectional: true},
	)
	if err != nil {
		t.Fatalf("BuildNetwork: %v", err)
	}
	return len(net.Neighbours(graph.NodeID(fromID))), len(net.Neighbours(graph.NodeID(toID)))
}

func TestBuildNetwork_ImpliedOneWayRoads_HaveOnlyForwardEdge(t *testing.T) {
	cases := map[string]map[string]string{
		"roundabout":      {"highway": "primary", "junction": "roundabout"},
		"circular":        {"highway": "residential", "junction": "circular"},
		"motorway":        {"highway": "motorway"},
		"motorway_link":   {"highway": "motorway_link"},
		"motorway+oneway": {"highway": "motorway", "oneway": "yes"},
	}
	for name, tags := range cases {
		t.Run(name, func(t *testing.T) {
			forward, backward := mustBuildEdgeCounts(t, tags)
			if forward != 1 || backward != 0 {
				t.Errorf("edges (forward, backward) = (%d, %d), want (1, 0) — "+
					"travel against the implied one-way direction must be impossible",
					forward, backward)
			}
		})
	}
}

func TestBuildNetwork_ExplicitOnewayTagOverridesImpliedOneWay(t *testing.T) {
	t.Run("roundabout oneway=no", func(t *testing.T) {
		forward, backward := mustBuildEdgeCounts(t, map[string]string{
			"highway": "tertiary", "junction": "roundabout", "oneway": "no",
		})
		if forward != 1 || backward != 1 {
			t.Errorf("edges = (%d, %d), want (1, 1)", forward, backward)
		}
	})
	t.Run("motorway oneway=-1", func(t *testing.T) {
		forward, backward := mustBuildEdgeCounts(t, map[string]string{
			"highway": "motorway", "oneway": "-1",
		})
		if forward != 0 || backward != 1 {
			t.Errorf("edges = (%d, %d), want (0, 1)", forward, backward)
		}
	})
}

func TestBuildNetwork_UntaggedOrdinaryRoad_StaysBidirectional(t *testing.T) {
	forward, backward := mustBuildEdgeCounts(t, map[string]string{"highway": "primary"})
	if forward != 1 || backward != 1 {
		t.Errorf("edges = (%d, %d), want (1, 1)", forward, backward)
	}
}
