package routefinding

import (
	"fmt"

	"algoroute/graph"
)

// requireEndpointsInNetwork returns an error unless both start and goal are
// nodes of net. Every algorithm calls it first: a missing goal would read as
// cost 0 from the cost map's zero value, look reached, and send path
// reconstruction into an endless loop. algorithmName prefixes the error, in
// the same style as each algorithm's "no path" error.
func requireEndpointsInNetwork(algorithmName string, net *graph.Network, start, goal graph.NodeID) error {
	if _, found := net.Nodes[start]; !found {
		return fmt.Errorf("%s: start node %v is not in the network", algorithmName, start)
	}
	if _, found := net.Nodes[goal]; !found {
		return fmt.Errorf("%s: goal node %v is not in the network", algorithmName, goal)
	}
	return nil
}
