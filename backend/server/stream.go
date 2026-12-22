package server

import (
	"encoding/json"
	"log"
	"net/http"
	"strings"
)

// streamContentType is newline-delimited JSON: one event object per line.
// It was chosen over Server-Sent Events because the browser's EventSource can
// only send GET requests, and a route request carries a JSON body.
const streamContentType = "application/x-ndjson"

// routeEvent is one line of a streamed POST /api/route response. A stream is
// any number of "status" events followed by one "result" or "error".
type routeEvent struct {
	Type    string         `json:"type"`
	Message string         `json:"message,omitempty"`
	Route   *routeResponse `json:"route,omitempty"`
}

func wantsStream(r *http.Request) bool {
	return strings.Contains(r.Header.Get("Accept"), streamContentType)
}

// routeEventStream sends route events to the browser as they happen.
type routeEventStream struct {
	encoder    *json.Encoder
	controller *http.ResponseController
}

func newRouteEventStream(w http.ResponseWriter) *routeEventStream {
	w.Header().Set("Content-Type", streamContentType)
	w.Header().Set("Cache-Control", "no-store")
	return &routeEventStream{encoder: json.NewEncoder(w), controller: http.NewResponseController(w)}
}

func (s *routeEventStream) sendStatus(message string) {
	s.send(routeEvent{Type: "status", Message: message})
}

func (s *routeEventStream) send(event routeEvent) {
	if err := s.encoder.Encode(event); err != nil {
		log.Printf("route stream: send %s event: %v", event.Type, err)
		return
	}
	// Without a flush, Go buffers small writes until the handler returns.
	if err := s.controller.Flush(); err != nil {
		log.Printf("route stream: flush %s event: %v", event.Type, err)
	}
}
