// Package track turns a ride's samples into the points a map draws: the fixes worth drawing, an even downsample, and
// the privacy trimming of a shared ride (design § 9).
package track

import (
	"container/list"
	"crypto/sha256"
	"encoding/binary"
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
	// Rough: accuracy worse than 30 m. Never drawn, but the first fix anchors the start circle whatever its accuracy.
	Rough bool
}

// MaxAccuracyM is the worst fix drawn, as for GPS distance (design § 4).
const MaxAccuracyM = 30

// FromSamples returns the samples' fixes in order, each with lat and lon; a fix with an accuracy worse than 30 m is
// Rough. A fix with no accuracy given is drawn.
func FromSamples(samples []*trackstandv1.Sample) []Point {
	var out []Point
	for _, s := range samples {
		if s.Lat == nil || s.Lon == nil {
			continue
		}
		rough := s.Accuracy != nil && s.GetAccuracy() > MaxAccuracyM
		out = append(out, Point{Lat: s.GetLat(), Lon: s.GetLon(), T: s.GetTMs(), Rough: rough})
	}
	return out
}

// FromSnapshot returns the position of s, and false when s has none that a shared track may be drawn to (Rough).
func FromSnapshot(s *trackstandv1.Snapshot) (Point, bool) {
	if s == nil || s.Lat == nil || s.Lon == nil || (s.Accuracy != nil && s.GetAccuracy() > MaxAccuracyM) {
		return Point{}, false
	}
	p := Point{Lat: s.GetLat(), Lon: s.GetLon(), T: s.GetTMs()}
	if s.PositionTMs != nil {
		p.T = s.GetPositionTMs()
	}
	return p, true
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

// circle is a hidden region: nothing within r metres of c is drawn, and no drawn line passes through it.
type circle struct {
	c Point
	r float64
}

// Shift is how far a ride's hidden circles lie off the places they hide, as a share of the hide distance: at most half.
type Shift struct{ East, North float64 }

// ShiftOf draws the ride's one Shift evenly from the disc of radius 1/2. The secret is the ride id: 16 random bytes
// that no viewer may be sent.
func ShiftOf(rideID string) Shift {
	h := sha256.Sum256([]byte("trackstand: shift of the hidden circles\x00" + rideID))
	even := func(b []byte) float64 { return float64(binary.BigEndian.Uint64(b)>>11) / (1 << 53) }
	r, a := math.Sqrt(even(h[:8]))/2, 2*math.Pi*even(h[8:16])
	return Shift{East: r * math.Cos(a), North: r * math.Sin(a)}
}

// hide returns the circle that hides everything within d metres of at, without at in its middle.
func (s Shift) hide(at Point, d float64) circle {
	const rad = math.Pi / 180
	c := Point{Lat: at.Lat + s.North*d/earthRadiusM/rad, Lon: at.Lon + s.East*d/earthRadiusM/rad/math.Cos(at.Lat*rad)}
	return circle{c, d + math.Max(d/2, Distance(at, c))}
}

// Visible returns the points a shared ride may show, in order, from p's fixes that are not Rough. Hidden: the circle
// (Shift.hide) of startHideM round the first fix and round the first accurate one (a cold start's rough first fix may
// be the true start), the last endHideM of path, and the circle of endHideM round the newest fix, live or finished
// (finished no longer changes the result). A path shorter than startHideM+endHideM shows nothing; a distance of 0
// turns its hiding off. BreakBefore is set on a kept point (not the first) that follows dropped ones or whose line from
// the previous kept point would cross a hidden circle.
func Visible(p []Point, startHideM, endHideM float64, away Shift, finished bool) []Point {
	out, _ := visible(p, startHideM, endHideM, away, finished)
	return out
}

func visible(p []Point, startHideM, endHideM float64, away Shift, finished bool) ([]Point, []circle) {
	var good []Point
	for _, q := range p {
		if !q.Rough {
			good = append(good, q)
		}
	}
	if len(good) == 0 {
		return nil, nil
	}
	// fromEnd[i] is the path length from good[i] to the last point.
	fromEnd := make([]float64, len(good))
	for i := len(good) - 2; i >= 0; i-- {
		fromEnd[i] = fromEnd[i+1] + Distance(good[i], good[i+1])
	}
	if fromEnd[0] < startHideM+endHideM {
		return nil, nil
	}
	var hidden []circle
	if startHideM > 0 {
		hidden = append(hidden, away.hide(p[0], startHideM), away.hide(good[0], startHideM))
	}
	// Live too: a rider standing still adds path length by GPS wander, which alone would use up the end distance.
	if endHideM > 0 {
		hidden = append(hidden, away.hide(good[len(good)-1], endHideM))
	}
	var out []Point
	gap := false
	for i, q := range good {
		if inside(q, hidden) || (endHideM > 0 && fromEnd[i] < endHideM) {
			gap = true
			continue
		}
		q.BreakBefore = len(out) > 0 && (gap || crosses(out[len(out)-1], q, hidden))
		gap = false
		out = append(out, q)
	}
	return out, hidden
}

// Share returns Visible(p, ...) thinned to about limit points: every break and the point before it are kept, and
// points are added back wherever a thinned line would cross a hidden circle.
func Share(p []Point, startHideM, endHideM float64, away Shift, finished bool, limit int) []Point {
	vis, hidden := visible(p, startHideM, endHideM, away, finished)
	n := len(vis)
	if n <= limit {
		return vis
	}
	keep := make([]bool, n)
	for i := range limit {
		keep[i*(n-1)/(limit-1)] = true
	}
	for i := 1; i < n; i++ {
		if vis[i].BreakBefore {
			keep[i], keep[i-1] = true, true
		}
	}
	for changed := true; changed; {
		changed = false
		prev := 0
		for i := 1; i < n; i++ {
			if !keep[i] {
				continue
			}
			if !vis[i].BreakBefore && i-prev > 1 && crosses(vis[prev], vis[i], hidden) {
				keep[(prev+i)/2] = true
				changed = true
			}
			prev = i
		}
	}
	var out []Point
	for i, k := range keep {
		if k {
			out = append(out, vis[i])
		}
	}
	return out
}

func inside(q Point, hidden []circle) bool {
	for _, h := range hidden {
		if Distance(h.c, q) <= h.r {
			return true
		}
	}
	return false
}

// crosses reports whether the straight line a-b comes within a hidden circle, on a local flat projection around
// each centre (exact enough at the few kilometres a circle spans).
func crosses(a, b Point, hidden []circle) bool {
	const rad = math.Pi / 180
	for _, h := range hidden {
		k := math.Cos(h.c.Lat * rad)
		ax, ay := (a.Lon-h.c.Lon)*k*rad*earthRadiusM, (a.Lat-h.c.Lat)*rad*earthRadiusM
		bx, by := (b.Lon-h.c.Lon)*k*rad*earthRadiusM, (b.Lat-h.c.Lat)*rad*earthRadiusM
		dx, dy := bx-ax, by-ay
		f := 0.0
		if l := dx*dx + dy*dy; l > 0 {
			f = math.Max(0, math.Min(1, -(ax*dx+ay*dy)/l))
		}
		if math.Hypot(ax+f*dx, ay+f*dy) <= h.r {
			return true
		}
	}
	return false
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

// Key names everything a ride's cached shared track was built from: a change to any of it is a miss.
type Key struct {
	// Chunks is the contiguous prefix of chunks drawn (seq 0..Chunks-1).
	Chunks               uint32
	StartHideM, EndHideM float64
	Finished             bool
	// Snapshot is the position appended after the chunks, the zero Point when none was.
	Snapshot Point
}

// Cache holds the shared track of the most recently used rides, one key per ride. It is safe for concurrent use.
type Cache struct {
	mu    sync.Mutex
	size  int
	order *list.List // of *entry, most recently used first
	rides map[string]*list.Element
}

type entry struct {
	rideID string
	key    Key
	points []Point
}

// NewCache returns a cache of at most size rides.
func NewCache(size int) *Cache {
	return &Cache{size: size, order: list.New(), rides: map[string]*list.Element{}}
}

// Get returns the ride's points when they were stored under key. The slice is shared: append to it, never write
// into it.
func (c *Cache) Get(rideID string, k Key) ([]Point, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	el, ok := c.rides[rideID]
	if !ok || el.Value.(*entry).key != k {
		return nil, false
	}
	c.order.MoveToFront(el)
	return el.Value.(*entry).points, true
}

// Put stores the ride's points under key, replacing any other key and evicting the least recently used ride.
func (c *Cache) Put(rideID string, k Key, points []Point) {
	points = slices.Clip(points)
	c.mu.Lock()
	defer c.mu.Unlock()
	if el, ok := c.rides[rideID]; ok {
		el.Value = &entry{rideID: rideID, key: k, points: points}
		c.order.MoveToFront(el)
		return
	}
	c.rides[rideID] = c.order.PushFront(&entry{rideID: rideID, key: k, points: points})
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
