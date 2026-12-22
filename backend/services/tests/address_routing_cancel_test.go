/*
Tests for: services/address_routing.go — cancelling a request during geocoding.
Coverage intent: a cancelled request stops at once instead of finishing its
remaining lookups. Cancelling the Overpass step is covered in
api/overpass/tests/retry_test.go.
*/
package services_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"algoroute/services"
)

func TestRouteByAddress_CancelledDuringGeocoding_StopsBeforeTheNextLookup(t *testing.T) {
	// Nominatim is a shared service, so lookups nobody is waiting for must stop.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	originStub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cancel()
		select {
		case <-r.Context().Done():
		case <-time.After(time.Second): // the lookup ignored the cancellation
		}
		w.Write([]byte(`[{"lat":"-37.809","lon":"144.959"}]`))
	}))
	defer originStub.Close()
	var destinationLookups atomic.Int32
	destinationStub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		destinationLookups.Add(1)
		w.Write([]byte(`[{"lat":"-37.831","lon":"144.981"}]`))
	}))
	defer destinationStub.Close()
	routingService, err := services.NewRoutingService(services.AlgorithmDijkstra)
	if err != nil {
		t.Fatalf("NewRoutingService: %v", err)
	}

	_, err = routingService.RouteByAddress(services.AddressRouteRequest{
		Origin: "a", Destination: "b", Context: ctx,
		GeocoderBaseURL:     originStub.URL,
		DestGeocoderBaseURL: destinationStub.URL,
		OverpassBaseURL:     destinationStub.URL,
	})

	if !errors.Is(err, context.Canceled) {
		t.Errorf("expected context.Canceled, got %v", err)
	}
	if got := destinationLookups.Load(); got != 0 {
		t.Errorf("expected no lookups after cancellation, got %d", got)
	}
}
