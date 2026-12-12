/*
Tests for: services/network_cache.go — size and age limits.
Coverage intent:
  - The cache never holds more than MaxEntries responses; the least recently
    used entry is evicted first.
  - A Lookup refreshes an entry's recency so it survives the next eviction.
  - Entries older than TTL are treated as misses and dropped.
  - NewNetworkCache applies non-zero default limits.

Exercises Lookup/Store directly with a fake clock — no HTTP calls.
*/
package services_test

import (
	"testing"
	"time"

	"algoroute/api/overpass"
	"algoroute/geo"
	"algoroute/services"
)

// bboxAt returns a distinct 0.1°-wide bbox for each index, so each call
// produces a different cache key.
func bboxAt(index int) geo.BBox {
	offset := float64(index) * 0.1
	return geo.BBox{MinLat: offset, MinLon: offset, MaxLat: offset + 0.1, MaxLon: offset + 0.1}
}

// responseTagged returns a response whose Generator field identifies it, so a
// test can tell which stored response a Lookup returned.
func responseTagged(tag string) overpass.Response {
	return overpass.Response{Generator: tag}
}

// fakeClock is a manually advanced clock for TTL tests.
type fakeClock struct{ current time.Time }

func (c *fakeClock) now() time.Time          { return c.current }
func (c *fakeClock) advance(d time.Duration) { c.current = c.current.Add(d) }

func TestNetworkCache_EvictsLeastRecentlyUsedBeyondMaxEntries(t *testing.T) {
	cache := services.NewNetworkCacheWithOptions(services.NetworkCacheOptions{MaxEntries: 2, TTL: time.Hour})

	cache.Store(bboxAt(0), responseTagged("zero"))
	cache.Store(bboxAt(1), responseTagged("one"))
	cache.Store(bboxAt(2), responseTagged("two"))

	if got := cache.Len(); got != 2 {
		t.Fatalf("Len() = %d, want 2", got)
	}
	if _, found := cache.Lookup(bboxAt(0)); found {
		t.Errorf("oldest entry should have been evicted")
	}
	for _, index := range []int{1, 2} {
		if _, found := cache.Lookup(bboxAt(index)); !found {
			t.Errorf("entry %d should still be cached", index)
		}
	}
}

func TestNetworkCache_LookupRefreshesRecency(t *testing.T) {
	cache := services.NewNetworkCacheWithOptions(services.NetworkCacheOptions{MaxEntries: 2, TTL: time.Hour})

	cache.Store(bboxAt(0), responseTagged("zero"))
	cache.Store(bboxAt(1), responseTagged("one"))
	cache.Lookup(bboxAt(0)) // entry 0 is now the most recently used
	cache.Store(bboxAt(2), responseTagged("two"))

	if _, found := cache.Lookup(bboxAt(0)); !found {
		t.Errorf("recently looked-up entry should survive eviction")
	}
	if _, found := cache.Lookup(bboxAt(1)); found {
		t.Errorf("least recently used entry should have been evicted")
	}
}

func TestNetworkCache_StoreOverwritesWithoutGrowing(t *testing.T) {
	cache := services.NewNetworkCacheWithOptions(services.NetworkCacheOptions{MaxEntries: 2, TTL: time.Hour})

	cache.Store(bboxAt(0), responseTagged("first"))
	cache.Store(bboxAt(0), responseTagged("second"))

	if got := cache.Len(); got != 1 {
		t.Fatalf("Len() = %d, want 1", got)
	}
	response, found := cache.Lookup(bboxAt(0))
	if !found || response.Generator != "second" {
		t.Errorf("Lookup = (%q, %v), want (\"second\", true)", response.Generator, found)
	}
}

func TestNetworkCache_ExpiredEntryIsAMissAndIsDropped(t *testing.T) {
	clock := &fakeClock{current: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)}
	cache := services.NewNetworkCacheWithOptions(services.NetworkCacheOptions{
		MaxEntries: 4,
		TTL:        time.Minute,
		Now:        clock.now,
	})

	cache.Store(bboxAt(0), responseTagged("zero"))
	clock.advance(59 * time.Second)
	if _, found := cache.Lookup(bboxAt(0)); !found {
		t.Fatalf("entry should still be fresh before TTL elapses")
	}

	clock.advance(2 * time.Second)
	if _, found := cache.Lookup(bboxAt(0)); found {
		t.Errorf("entry older than TTL should be a miss")
	}
	if got := cache.Len(); got != 0 {
		t.Errorf("Len() = %d after expiry, want 0", got)
	}
}

func TestNewNetworkCache_AppliesDefaultLimits(t *testing.T) {
	cache := services.NewNetworkCache()

	for index := 0; index < services.DefaultNetworkCacheMaxEntries+5; index++ {
		cache.Store(bboxAt(index), responseTagged("x"))
	}

	if got := cache.Len(); got != services.DefaultNetworkCacheMaxEntries {
		t.Errorf("Len() = %d, want default cap %d", got, services.DefaultNetworkCacheMaxEntries)
	}
}
