// network_cache.go — in-memory cache for Overpass API responses.
//
// Responsible for: storing and retrieving overpass.Response values keyed by
// geographic bounding box so that repeated route requests for the same area
// skip the Overpass fetch entirely, while keeping memory use bounded.
//
// Not responsible for: on-disk persistence.
package services

import (
	"container/list"
	"sync"
	"time"

	"algoroute/api/overpass"
	"algoroute/geo"
)

// DefaultNetworkCacheMaxEntries is the number of road networks NewNetworkCache
// keeps. Each Overpass response can be up to 10 MB of JSON before parsing, so
// the cap keeps worst-case memory in the low hundreds of megabytes.
const DefaultNetworkCacheMaxEntries = 32

// DefaultNetworkCacheTTL is how long NewNetworkCache keeps a road network
// before re-fetching it, so OSM edits eventually reach users.
const DefaultNetworkCacheTTL = time.Hour

// NetworkCacheOptions configures the limits of a NetworkCache.
type NetworkCacheOptions struct {
	MaxEntries int              // most responses held at once; <= 0 uses DefaultNetworkCacheMaxEntries
	TTL        time.Duration    // age after which an entry is a miss; <= 0 uses DefaultNetworkCacheTTL
	Now        func() time.Time // clock used for TTL; nil uses time.Now (tests inject a fake)
}

// NetworkCache caches Overpass API responses keyed by geographic bounding box.
//
// A common scenario that benefits from caching: the user submits the same
// origin and destination twice (e.g. once with Dijkstra, once with A*). Each
// call produces the identical bbox, so the second call can skip the Overpass
// fetch — potentially saving several seconds and tens of megabytes per request.
//
// The bbox is derived from geocoded coordinates, so almost every new address
// pair is a new key. Without limits the cache would grow until the process ran
// out of memory, so it evicts the least recently used entry once MaxEntries is
// reached and treats entries older than TTL as misses.
//
// geo.BBox contains only float64 fields and is therefore comparable, making it
// safe to use directly as a map key.
//
// Thread-safe: Lookup and Store may be called concurrently from multiple
// goroutines (one per HTTP request). Lookup takes the exclusive lock because
// it updates recency.
type NetworkCache struct {
	mu         sync.Mutex
	maxEntries int
	ttl        time.Duration
	now        func() time.Time

	// recency orders entries from most (front) to least (back) recently used.
	recency *list.List
	entries map[geo.BBox]*list.Element
}

// cacheEntry is the value stored in each recency list element.
type cacheEntry struct {
	bbox     geo.BBox
	response overpass.Response
	storedAt time.Time
}

// NewNetworkCache returns an empty NetworkCache with the default limits.
func NewNetworkCache() *NetworkCache {
	return NewNetworkCacheWithOptions(NetworkCacheOptions{})
}

// NewNetworkCacheWithOptions returns an empty NetworkCache with the given
// limits; zero-valued fields fall back to the defaults.
func NewNetworkCacheWithOptions(opts NetworkCacheOptions) *NetworkCache {
	if opts.MaxEntries <= 0 {
		opts.MaxEntries = DefaultNetworkCacheMaxEntries
	}
	if opts.TTL <= 0 {
		opts.TTL = DefaultNetworkCacheTTL
	}
	if opts.Now == nil {
		opts.Now = time.Now
	}
	return &NetworkCache{
		maxEntries: opts.MaxEntries,
		ttl:        opts.TTL,
		now:        opts.Now,
		recency:    list.New(),
		entries:    make(map[geo.BBox]*list.Element),
	}
}

// Lookup returns the cached Overpass response for bbox, if one exists and is
// no older than the TTL. The second return value is false on a miss. A hit
// marks the entry as most recently used; an expired entry is removed.
func (c *NetworkCache) Lookup(bbox geo.BBox) (overpass.Response, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()

	element, found := c.entries[bbox]
	if !found {
		return overpass.Response{}, false
	}
	entry := element.Value.(*cacheEntry)
	if c.now().Sub(entry.storedAt) > c.ttl {
		c.removeElement(element)
		return overpass.Response{}, false
	}
	c.recency.MoveToFront(element)
	return entry.response, true
}

// Store saves resp under bbox, overwriting any existing entry for that bbox,
// and evicts least recently used entries until the cache is within its cap.
func (c *NetworkCache) Store(bbox geo.BBox, resp overpass.Response) {
	c.mu.Lock()
	defer c.mu.Unlock()

	if element, found := c.entries[bbox]; found {
		entry := element.Value.(*cacheEntry)
		entry.response = resp
		entry.storedAt = c.now()
		c.recency.MoveToFront(element)
		return
	}

	c.entries[bbox] = c.recency.PushFront(&cacheEntry{bbox: bbox, response: resp, storedAt: c.now()})
	for c.recency.Len() > c.maxEntries {
		c.removeElement(c.recency.Back())
	}
}

// Len returns the number of entries currently held, including any that have
// expired but not yet been looked up.
func (c *NetworkCache) Len() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.recency.Len()
}

// removeElement deletes element from both the recency list and the index.
// Callers must hold c.mu.
func (c *NetworkCache) removeElement(element *list.Element) {
	c.recency.Remove(element)
	delete(c.entries, element.Value.(*cacheEntry).bbox)
}
