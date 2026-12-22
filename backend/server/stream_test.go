/*
Tests for: server/stream.go — live progress updates for POST /api/route.
Coverage intent: update order, retry updates, errors after streaming starts.
Plain JSON responses are covered in handlers_test.go.
*/
package server_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"algoroute/server"
)

type streamedEvent struct {
	Type    string          `json:"type"`
	Message string          `json:"message"`
	Route   json.RawMessage `json:"route"`
}

// mustStreamRoute requests a route with live updates and returns every event.
func mustStreamRoute(t *testing.T, overpassHandler http.HandlerFunc) []streamedEvent {
	t.Helper()
	originStub := httptest.NewServer(nominatimStubHandler("-37.809", "144.959"))
	defer originStub.Close()
	destStub := httptest.NewServer(nominatimStubHandler("-37.831", "144.981"))
	defer destStub.Close()
	overpassStub := httptest.NewServer(overpassHandler)
	defer overpassStub.Close()
	srv := server.NewWithOptions(server.Options{
		StaticDir:           ".",
		GeocoderBaseURL:     originStub.URL,
		DestGeocoderBaseURL: destStub.URL,
		OverpassBaseURL:     overpassStub.URL,
		OverpassRetryDelays: []time.Duration{time.Millisecond},
	})
	req := httptest.NewRequest(http.MethodPost, "/api/route", strings.NewReader(`{"origin":"a","destination":"b"}`))
	req.Header.Set("Accept", "application/x-ndjson")
	recorder := httptest.NewRecorder()

	srv.ServeHTTP(recorder, req)

	if got := recorder.Header().Get("Content-Type"); got != "application/x-ndjson" {
		t.Fatalf("Content-Type: got %q, want application/x-ndjson", got)
	}
	if !recorder.Flushed {
		t.Error("updates must be flushed, or the browser sees them all at the end")
	}
	var events []streamedEvent
	for _, line := range strings.Split(strings.TrimSpace(recorder.Body.String()), "\n") {
		var event streamedEvent
		if err := json.Unmarshal([]byte(line), &event); err != nil {
			t.Fatalf("line is not valid JSON: %q: %v", line, err)
		}
		events = append(events, event)
	}
	return events
}

func TestHandleRoute_StreamsEachStepThenTheRoute(t *testing.T) {
	sendRoads := overpassStubHandler(t)
	requestCount := 0
	events := mustStreamRoute(t, func(w http.ResponseWriter, r *http.Request) {
		requestCount++
		if requestCount == 1 {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		sendRoads(w, r)
	})

	remaining := events
	for _, want := range []string{"start address", "destination address", "Downloading", "retry 1 of 1", "Calculating"} {
		found := false
		for i, event := range remaining {
			if event.Type == "status" && strings.Contains(event.Message, want) {
				remaining, found = remaining[i+1:], true
				break
			}
		}
		if !found {
			t.Errorf("expected a status mentioning %q in order, got %+v", want, events)
		}
	}
	last := events[len(events)-1]
	if last.Type != "result" || !strings.Contains(string(last.Route), "distance_meters") {
		t.Errorf("the last event must carry the route, got type %q", last.Type)
	}
}

func TestHandleRoute_StreamsAReadableErrorWhenOverpassStaysBusy(t *testing.T) {
	events := mustStreamRoute(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	})

	last := events[len(events)-1]
	if last.Type != "error" || last.Message != "The road data service is busy. Try again in a few minutes." {
		t.Errorf("expected a readable final error, got %+v", last)
	}
}
