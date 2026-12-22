/*
Tests for: server/server.go — panicRecoveryMiddleware.
Coverage intent:
  - A handler that panics must yield a 500 response, not crash the process.
  - A panic after a route stream has started must end it with an error event.
  - A normal handler must pass through with its original status code unchanged.

Uses the internal package (package server, not server_test) to access the
unexported panicRecoveryMiddleware directly, consistent with corsMiddleware
also being unexported.
*/
package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"algoroute/services"
)

func TestPanicRecoveryMiddleware_PanickingHandler_Returns500(t *testing.T) {
	// A handler that panics must not crash the server. The middleware must
	// recover the panic and write a 500 so the client gets a response and
	// the process keeps serving subsequent requests.
	panickingHandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		panic("simulated nil-pointer dereference")
	})

	handler := panicRecoveryMiddleware(panickingHandler)
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	rec := httptest.NewRecorder()

	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Errorf(
			"panicRecoveryMiddleware: got status %d, want 500 — "+
				"a panicking handler must be recovered and return 500",
			rec.Code,
		)
	}
}

func TestPanicRecoveryMiddleware_NormalHandler_PassesThroughUnchanged(t *testing.T) {
	// When no panic occurs, the middleware must not interfere with the
	// handler's response — status code and body must be preserved exactly.
	normalHandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})

	handler := panicRecoveryMiddleware(normalHandler)
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	rec := httptest.NewRecorder()

	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Errorf(
			"panicRecoveryMiddleware: got status %d, want 200 — "+
				"a normal handler must not be affected by the recovery wrapper",
			rec.Code,
		)
	}
}

func TestStreamRoute_PanicAfterStreamingStarts_EndsWithAnErrorEvent(t *testing.T) {
	// The middleware would append plain text to the stream, which the browser
	// cannot parse, so the user would see a JSON syntax error.
	geocoderStub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`[{"lat":"-37.8","lon":"144.9"}]`))
	}))
	defer geocoderStub.Close()
	// A nil service panics as soon as it is used, which is after geocoding.
	var panickingService *services.RoutingService
	handler := panicRecoveryMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		streamRoute(newRouteEventStream(w), panickingService, services.AddressRouteRequest{
			GeocoderBaseURL: geocoderStub.URL, DestGeocoderBaseURL: geocoderStub.URL,
		})
	}))
	rec := httptest.NewRecorder()

	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/", nil))

	lines := strings.Split(strings.TrimSpace(rec.Body.String()), "\n")
	var lastEvent routeEvent
	if err := json.Unmarshal([]byte(lines[len(lines)-1]), &lastEvent); err != nil {
		t.Fatalf("the last line must be JSON, got %q", lines[len(lines)-1])
	}
	if lastEvent.Type != "error" || lastEvent.Message == "" {
		t.Errorf("expected a final error event with a message, got %+v", lastEvent)
	}
}
