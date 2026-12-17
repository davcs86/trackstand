// Package track turns a ride's samples into the points a map draws: the fixes worth drawing, an even downsample, and
// the privacy trimming of a shared ride (design § 9).
package track

import (
	"container/list"
	"math"
	"slices"
	"sync"

	trackstandv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

// Point is one fix; T is milliseconds since the ride's start. Visible sets BreakBefore on a point that follows hidden
// points, so no line is drawn through a hidden region.
type Point struct {
	Lat, Lon    float64
	T           uint32
	BreakBefore bool
}

// maxAccuracyM is the worst fix drawn, as for GPS distance (design § 4).
const maxAccuracyM = 30

// FromSamples returns the samples' fixes in order: lat and lon set, and an accuracy of 30 m or better when one is given.
func FromSamples(samples []*trackstandv1.Sample) []Point {
	var out []Point
	for _, s := range samples {
		if s.Lat == nil || s.Lon == nil || (s.Accuracy != nil && s.GetAccuracy() > maxAccuracyM) {
			continue
		}
		out = append(out, Point{Lat: s.GetLat(), Lon: s.GetLon(), T: s.GetTMs()})
	}
	return out
}

// Downsample picks at most limit items of p, evenly spaced (i*(n-1)/(limit-1)), always keeping the first and last.
func Downsample[T any](p []T, limit int) []T {
	n := len(p)
	if n <= limit {
		return slices.Clone(p)
	}
	out := make([]T, limit)
	for i := range out {
		out[i] = p[i*(n-1)/(limit-1)]
	}
	return out
}

// Visible returns the points a shared ride may show, in order: none within startHideM of the first fix, none in the
// last endHideM of path, and, once finished, none within endHideM of the last fix. A path shorter than
// startHideM+endHideM shows nothing. A distance of 0 turns its hiding off. A kept point that follows dropped ones,
// other than the first kept, has BreakBefore set.
func Visible(p []Point, startHideM, endHideM float64, finished bool) []Point {
	if len(p) == 0 {
		return nil
	}
	// fromEnd[i] is the path length from p[i] to the last point.
	fromEnd := make([]float64, len(p))
	for i := len(p) - 2; i >= 0; i-- {
		fromEnd[i] = fromEnd[i+1] + Distance(p[i], p[i+1])
	}
	if fromEnd[0] < startHideM+endHideM {
		return nil
	}
	first, last := p[0], p[len(p)-1]
	var out []Point
	gap := false
	for i, q := range p {
		switch {
		case startHideM > 0 && Distance(first, q) <= startHideM:
			gap = true
		case endHideM > 0 && fromEnd[i] < endHideM:
			gap = true
		case finished && endHideM > 0 && Distance(last, q) <= endHideM:
			gap = true
		default:
			q.BreakBefore = gap && len(out) > 0
			gap = false
			out = append(out, q)
		}
	}
	return out
}

const earthRadiusM = 6371008.8

// Distance is the great-circle distance between a and b in metres.
func Distance(a, b Point) float64 {
	const rad = math.Pi / 180
	dLat := (b.Lat - a.Lat) * rad
	dLon := (b.Lon - a.Lon) * rad
	h := math.Sin(dLat/2)*math.Sin(dLat/2) + math.Cos(a.Lat*rad)*math.Cos(b.Lat*rad)*math.Sin(dLon/2)*math.Sin(dLon/2)
	return 2 * earthRadiusM * math.Asin(math.Min(1, math.Sqrt(h)))
}

// Version names what a ride's cached points were built from; a new chunk makes a new version.
type Version struct {
	Chunks  int
	LastSeq int64
}

// Cache holds the downsampled points of the most recently used rides. It is safe for concurrent use.
type Cache struct {
	mu    sync.Mutex
	size  int
	order *list.List // of *entry, most recently used first
	rides map[string]*list.Element
}

type entry struct {
	rideID  string
	version Version
	points  []Point
}

// NewCache returns a cache of at most size rides.
func NewCache(size int) *Cache {
	return &Cache{size: size, order: list.New(), rides: map[string]*list.Element{}}
}

// Get returns the ride's points when they were stored for version. The slice is shared: append to it, never write
// into it.
func (c *Cache) Get(rideID string, v Version) ([]Point, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	el, ok := c.rides[rideID]
	if !ok || el.Value.(*entry).version != v {
		return nil, false
	}
	c.order.MoveToFront(el)
	return el.Value.(*entry).points, true
}

// Put stores the ride's points for version, replacing any other version and evicting the least recently used ride.
func (c *Cache) Put(rideID string, v Version, points []Point) {
	points = slices.Clip(points)
	c.mu.Lock()
	defer c.mu.Unlock()
	if el, ok := c.rides[rideID]; ok {
		el.Value = &entry{rideID: rideID, version: v, points: points}
		c.order.MoveToFront(el)
		return
	}
	c.rides[rideID] = c.order.PushFront(&entry{rideID: rideID, version: v, points: points})
	for c.order.Len() > c.size {
		oldest := c.order.Back()
		c.order.Remove(oldest)
		delete(c.rides, oldest.Value.(*entry).rideID)
	}
}

// Len returns the number of rides held.
func (c *Cache) Len() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.order.Len()
}
