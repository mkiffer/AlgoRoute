package geo

// UserAgent identifies AlgoRoute to the public OpenStreetMap services the
// backend calls (Nominatim for geocoding, Overpass for road data). Both
// services ask clients to send a descriptive User-Agent, and Overpass rejects
// Go's default "Go-http-client/1.1" with HTTP 406. Keeping one constant means
// every outbound request identifies the application the same way.
const UserAgent = "AlgoRoute/1.0 (https://github.com/algoroute)"
