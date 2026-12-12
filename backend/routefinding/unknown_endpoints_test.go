package routefinding

import (
	"strings"
	"testing"
	"time"

	"algoroute/graph"
)

// Every algorithm must reject a start or goal that is not in the network.
// Before this check, Dijkstra, A* and Greedy read the missing goal's cost as
// 0 (the map's zero value), treated it as reached, and looped forever while
// rebuilding the path.

type namedAlgorithm struct {
	name  string
	route func(*graph.Network, graph.NodeID, graph.NodeID) (RouteResult, error)
}

var allAlgorithms = []namedAlgorithm{
	{"dijkstra", Dijkstra},
	{"astar", AStar},
	{"greedy", GreedyBestFirst},
	{"bidijkstra", BidirectionalDijkstra},
}

// mustBuildTriangle returns a small connected network with nodes 1, 2 and 3.
func mustBuildTriangle(t *testing.T) *graph.Network {
	t.Helper()
	net := graph.NewNetwork()
	for _, id := range []int64{1, 2, 3} {
		mustAddNode(t, net, id)
	}
	for _, e := range []edgeSpec{{1, 2, 1}, {2, 3, 1}, {3, 1, 1}} {
		mustAddEdge(t, net, e)
	}
	return net
}

// routeWithin runs route and fails the test if it does not return in time,
// so a regression shows up as a failure instead of a hung test run.
func routeWithin(t *testing.T, route func() error) error {
	t.Helper()
	done := make(chan error, 1)
	go func() { done <- route() }()
	select {
	case err := <-done:
		return err
	case <-time.After(2 * time.Second):
		t.Fatalf("route did not return within 2s")
		return nil
	}
}

func TestAllAlgorithms_UnknownGoal_ReturnsError(t *testing.T) {
	for _, algorithm := range allAlgorithms {
		t.Run(algorithm.name, func(t *testing.T) {
			net := mustBuildTriangle(t)
			err := routeWithin(t, func() error {
				_, err := algorithm.route(net, 1, 999)
				return err
			})
			if err == nil || !strings.Contains(err.Error(), "goal node 999 is not in the network") {
				t.Errorf("err = %v, want an error naming the missing goal node", err)
			}
		})
	}
}

func TestAllAlgorithms_UnknownStart_ReturnsError(t *testing.T) {
	for _, algorithm := range allAlgorithms {
		t.Run(algorithm.name, func(t *testing.T) {
			net := mustBuildTriangle(t)
			err := routeWithin(t, func() error {
				_, err := algorithm.route(net, 999, 3)
				return err
			})
			if err == nil || !strings.Contains(err.Error(), "start node 999 is not in the network") {
				t.Errorf("err = %v, want an error naming the missing start node", err)
			}
		})
	}
}

func TestAllAlgorithms_UnknownStartEqualsGoal_ReturnsError(t *testing.T) {
	for _, algorithm := range allAlgorithms {
		t.Run(algorithm.name, func(t *testing.T) {
			net := mustBuildTriangle(t)
			if _, err := algorithm.route(net, 999, 999); err == nil {
				t.Errorf("expected an error for a node that is not in the network, got a trivial path")
			}
		})
	}
}
