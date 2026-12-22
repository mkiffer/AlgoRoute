package overpass

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"strings"
	"time"

	"algoroute/geo"
)

// defaultRetryDelays doubles each wait, as the public Overpass server asks of
// clients when its request queue is full.
var defaultRetryDelays = []time.Duration{2 * time.Second, 4 * time.Second, 8 * time.Second}

// countdownInterval is how often the remaining wait is reported to the user.
const countdownInterval = time.Second

const (
	busyMessage    = "The road data service is busy. Try again in a few minutes."
	timeoutMessage = "The road data service took too long to respond. Try again in a few minutes."
)

// FetchOptions configures FetchWithRetry. Every field is optional.
type FetchOptions struct {
	// OnStatus receives a user-facing message whenever the fetch changes state.
	OnStatus func(message string)

	// Overrideable for testing — leave empty to use production values.
	BaseURL     string
	RetryDelays []time.Duration
	HTTPClient  *http.Client
}

// StatusError reports a response other than 200 OK from Overpass.
type StatusError struct{ StatusCode int }

func (e *StatusError) Error() string {
	return fmt.Sprintf("overpass API returned status %d", e.StatusCode)
}

// Overpass describes failures inside a 200 OK response only as free text, so
// these fragments of its messages are the only way to tell them apart.
const (
	runtimeErrorMarker = "runtime error"
	queryTimeoutMarker = "timed out"
	// The dispatcher turns queries away when all slots are taken.
	dispatcherMarker = "Dispatcher_Client"
)

// RuntimeError reports a query that failed after Overpass sent 200 OK.
type RuntimeError struct{ Remark string }

func (e *RuntimeError) Error() string {
	return "overpass could not complete the query: " + e.Remark
}

// MalformedResponseError reports a 200 OK response that is not valid JSON.
type MalformedResponseError struct{ cause error }

func (e *MalformedResponseError) Error() string {
	return fmt.Sprintf("unmarshal overpass response: %v", e.cause)
}
func (e *MalformedResponseError) Unwrap() error { return e.cause }

// UnavailableError means Overpass could not serve the request for now. Its
// message is written for users; Unwrap gives the technical cause for logs.
type UnavailableError struct {
	message string
	cause   error
}

func (e *UnavailableError) Error() string { return e.message }
func (e *UnavailableError) Unwrap() error { return e.cause }

// FetchWithRetry fetches the roads within bbox, waiting and retrying while
// Overpass reports that it is busy. Timeouts are not retried: each one has
// already cost the user 30 seconds. Cancelling ctx stops requests and waits.
func FetchWithRetry(ctx context.Context, bbox geo.BBox, opts FetchOptions) (Response, error) {
	opts = withDefaults(opts)

	for attempt := 0; ; attempt++ {
		opts.OnStatus("Downloading road data…")
		response, err := fetchOnce(ctx, opts.HTTPClient, bbox, opts.BaseURL)
		switch {
		case err == nil:
			return response, nil
		case ctx.Err() != nil:
			return Response{}, ctx.Err()
		case isTimeout(err):
			return Response{}, &UnavailableError{message: timeoutMessage, cause: err}
		case !isBusy(err):
			return Response{}, err
		case attempt == len(opts.RetryDelays):
			return Response{}, &UnavailableError{message: busyMessage, cause: err}
		}

		retryLabel := fmt.Sprintf("retry %d of %d", attempt+1, len(opts.RetryDelays))
		if err := waitWithCountdown(ctx, opts.RetryDelays[attempt], retryLabel, opts.OnStatus); err != nil {
			return Response{}, err
		}
	}
}

func withDefaults(opts FetchOptions) FetchOptions {
	if opts.OnStatus == nil {
		opts.OnStatus = func(string) {}
	}
	if opts.BaseURL == "" {
		opts.BaseURL = overpassAPIURL
	}
	if opts.RetryDelays == nil {
		opts.RetryDelays = defaultRetryDelays
	}
	if opts.HTTPClient == nil {
		opts.HTTPClient = overpassHTTPClient
	}
	return opts
}

// waitWithCountdown waits for delay, reporting the seconds left as it goes.
func waitWithCountdown(ctx context.Context, delay time.Duration, retryLabel string, onStatus func(string)) error {
	for remaining := delay; remaining > 0; remaining -= countdownInterval {
		secondsLeft := int(math.Ceil(remaining.Seconds()))
		onStatus(fmt.Sprintf("Road data service is busy. Trying again in %d s (%s)…", secondsLeft, retryLabel))
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(min(remaining, countdownInterval)):
		}
	}
	return nil
}

func isBusy(err error) bool {
	// Overloaded servers send an HTML error page in place of the JSON.
	var malformedResponse *MalformedResponseError
	if errors.As(err, &malformedResponse) {
		return true
	}
	var runtimeError *RuntimeError
	if errors.As(err, &runtimeError) {
		return strings.Contains(runtimeError.Remark, dispatcherMarker)
	}
	var statusError *StatusError
	if !errors.As(err, &statusError) {
		return false
	}
	switch statusError.StatusCode {
	case http.StatusTooManyRequests, http.StatusBadGateway, http.StatusServiceUnavailable, http.StatusGatewayTimeout:
		return true
	default:
		return false
	}
}

func isTimeout(err error) bool {
	var runtimeError *RuntimeError
	if errors.As(err, &runtimeError) {
		return strings.Contains(runtimeError.Remark, queryTimeoutMarker)
	}
	var networkError net.Error
	return errors.As(err, &networkError) && networkError.Timeout()
}
