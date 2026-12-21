/*
Tests for: api/overpass/retry.go — retrying when the Overpass server is busy.
Coverage intent: recovery, giving up, errors that must not be retried,
cancellation, and the status messages shown to the user while waiting.
*/
package overpass_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"algoroute/api/overpass"
	"algoroute/geo"
)

var retryTestBBox = geo.BBox{MinLat: -37.85, MinLon: 144.95, MaxLat: -37.80, MaxLon: 145.00}

// shortDelays keeps the tests fast while still allowing three retries.
var shortDelays = []time.Duration{time.Millisecond, time.Millisecond, time.Millisecond}

// mustStartServer answers with each status in turn, repeating the last one,
// and counts the requests it receives.
func mustStartServer(t *testing.T, statuses ...int) (string, *atomic.Int32) {
	t.Helper()
	var requestCount atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		index := min(int(requestCount.Add(1)), len(statuses)) - 1
		w.WriteHeader(statuses[index])
		w.Write([]byte(`{"elements":[{"type":"node","id":1}]}`))
	}))
	t.Cleanup(server.Close)
	return server.URL, &requestCount
}

func TestFetchWithRetry_RecoversWhenServerStopsBeingBusy(t *testing.T) {
	url, requestCount := mustStartServer(t, http.StatusBadGateway, http.StatusTooManyRequests, http.StatusOK)
	var statuses []string

	response, err := overpass.FetchWithRetry(context.Background(), retryTestBBox, overpass.FetchOptions{
		BaseURL: url, RetryDelays: shortDelays,
		OnStatus: func(message string) { statuses = append(statuses, message) },
	})

	if err != nil {
		t.Fatalf("FetchWithRetry: unexpected error: %v", err)
	}
	if len(response.Nodes) != 1 {
		t.Errorf("expected the final response to be parsed, got %d nodes", len(response.Nodes))
	}
	if got := requestCount.Load(); got != 3 {
		t.Errorf("expected 3 requests (2 busy, 1 success), got %d", got)
	}
	log := strings.Join(statuses, "\n")
	for _, want := range []string{"Downloading road data", "busy", "retry 1 of 3", "retry 2 of 3"} {
		if !strings.Contains(log, want) {
			t.Errorf("status messages should mention %q, got:\n%s", want, log)
		}
	}
}

func TestFetchWithRetry_GivesUpWithAReadableMessage(t *testing.T) {
	url, requestCount := mustStartServer(t, http.StatusBadGateway)

	_, err := overpass.FetchWithRetry(context.Background(), retryTestBBox, overpass.FetchOptions{
		BaseURL: url, RetryDelays: shortDelays,
	})

	var unavailable *overpass.UnavailableError
	if !errors.As(err, &unavailable) {
		t.Fatalf("expected an UnavailableError, got %v", err)
	}
	if want := "The road data service is busy. Try again in a few minutes."; unavailable.Error() != want {
		t.Errorf("message: got %q, want %q", unavailable.Error(), want)
	}
	if got := requestCount.Load(); got != 4 {
		t.Errorf("expected 1 request plus 3 retries, got %d", got)
	}
}

func TestFetchWithRetry_DoesNotRetryRejectedRequests(t *testing.T) {
	// A 406 means the request itself is wrong; repeating it only adds load.
	url, requestCount := mustStartServer(t, http.StatusNotAcceptable)

	_, err := overpass.FetchWithRetry(context.Background(), retryTestBBox, overpass.FetchOptions{
		BaseURL: url, RetryDelays: shortDelays,
	})

	if err == nil || !strings.Contains(err.Error(), "406") {
		t.Errorf("expected the 406 to be reported, got %v", err)
	}
	if got := requestCount.Load(); got != 1 {
		t.Errorf("expected exactly 1 request, got %d", got)
	}
}

func TestFetchWithRetry_DoesNotRetryTimeouts(t *testing.T) {
	// Each timeout already costs 30 seconds, so retrying would take minutes.
	var requestCount atomic.Int32
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requestCount.Add(1)
		<-release
	}))
	defer server.Close()
	defer close(release)

	_, err := overpass.FetchWithRetry(context.Background(), retryTestBBox, overpass.FetchOptions{
		BaseURL: server.URL, RetryDelays: shortDelays,
		HTTPClient: &http.Client{Timeout: 50 * time.Millisecond},
	})

	var unavailable *overpass.UnavailableError
	if !errors.As(err, &unavailable) || !strings.Contains(err.Error(), "too long") {
		t.Errorf("expected a readable timeout message, got %v", err)
	}
	if got := requestCount.Load(); got != 1 {
		t.Errorf("expected exactly 1 request, got %d", got)
	}
}

func TestFetchWithRetry_StopsWaitingWhenCancelled(t *testing.T) {
	// Closing the page must not leave retries running against a busy server.
	url, requestCount := mustStartServer(t, http.StatusBadGateway)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	_, err := overpass.FetchWithRetry(ctx, retryTestBBox, overpass.FetchOptions{
		BaseURL: url, RetryDelays: []time.Duration{time.Hour},
		OnStatus: func(message string) {
			if strings.Contains(message, "retry 1") {
				cancel()
			}
		},
	})

	if !errors.Is(err, context.Canceled) {
		t.Errorf("expected context.Canceled, got %v", err)
	}
	if got := requestCount.Load(); got != 1 {
		t.Errorf("expected no retry after cancellation, got %d requests", got)
	}
}
