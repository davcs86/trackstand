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
	// Rough: accuracy worse than 30 m. Never drawn, but the first fix anchors the start circle whatever its accuracy.
	Rough bool
	// Tied: the position sent last, with the time of the last sample; either may be the newer. Never drawn, but the end
	// is hidden round it too.
	Tied bool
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

// OfRide returns the track of a rider's own ride: the samples' fixes that are not Rough, thinned to about limit. A
// stretch that was not recorded is marked on the fix after it, and it is kept with the fix before it. Two fixes that
// lie as close together as a drawn fix may be wrong have no stretch between them: a pause on the spot.
func OfRide(samples []*trackstandv1.Sample, limit int) []*trackstandv1.TrackPoint {
	var out []*trackstandv1.TrackPoint
	gap := false
	for _, s := range samples {
		gap = gap || s.GetGap()
		if s.Lat == nil || s.Lon == nil || (s.Accuracy != nil && s.GetAccuracy() > MaxAccuracyM) {
			continue
		}
		p := &trackstandv1.TrackPoint{Lat: s.GetLat(), Lon: s.GetLon()}
		if n := len(out); gap && n > 0 {
			before := Point{Lat: out[n-1].GetLat(), Lon: out[n-1].GetLon()}
			p.UnrecordedBefore = Distance(before, Point{Lat: p.GetLat(), Lon: p.GetLon()}) > MaxAccuracyM
		}
		gap = false
		out = append(out, p)
	}
	n := len(out)
	if n <= limit {
		return out
	}
	keep := make([]bool, n)
	for i := range limit {
		keep[i*(n-1)/(limit-1)] = true
	}
	for i, p := range out {
		if p.GetUnrecordedBefore() {
			keep[i-1], keep[i] = true, true
		}
	}
	var thin []*trackstandv1.TrackPoint
	for i, p := range out {
		if keep[i] {
			thin = append(thin, p)
		}
	}
	return thin
}

// circle is a hidden region: nothing within r metres of c is drawn, and no drawn line passes through it.
type circle struct {
	c Point
	r float64
}

// The side of a square is the largest of 75 m * 2^k that is at most 0.6 of the hide distance, and a place counts as in
// a square up to squareMargin of the distance outside it. So it lies less than half the distance from the middle:
// (0.6/2 + squareMargin) * sqrt(2) = 0.495, and a circle of circleRadius holds everything within the distance of it.
const (
	squareMargin = 0.05
	circleRadius = 1.5
	// largestSquareM is the side for the longest distance a profile may have, 5000 m.
	largestSquareM = 2400
)

// square is one of the world's fixed squares, its middle and half its side in degrees. The squares of all distances
// nest: a smaller one never lies across the edge of a larger one.
type square struct {
	mid              Point
	halfLat, halfLon float64
}

// squareOf returns the square q lies in for the hide distance d, over 0 and at most 5000 m.
func squareOf(q Point, d float64) square {
	const degPerM = 180 / math.Pi / earthRadiusM
	_, k := math.Frexp(d / 125) // 0.6 * d is 75 m * d/125
	lat := math.Ldexp(75, k-1) * degPerM
	// Columns are as wide as in the middle of the row of the largest square, for every size: or they would not nest.
	const row = largestSquareM * degPerM
	lon := lat / math.Cos((math.Floor(q.Lat/row)+0.5)*row*math.Pi/180)
	return square{Point{Lat: (math.Floor(q.Lat/lat) + 0.5) * lat, Lon: (math.Floor(q.Lon/lon) + 0.5) * lon}, lat / 2, lon / 2}
}

// near reports whether q lies in s or at most m metres outside it, by row and by column.
func (s square) near(q Point, m float64) bool {
	m *= 180 / math.Pi / earthRadiusM
	return math.Abs(q.Lat-s.mid.Lat) <= s.halfLat+m && math.Abs(q.Lon-s.mid.Lon) <= s.halfLon+m*s.halfLon/s.halfLat
}

// holds reports whether q lies in s or at most squareMargin of d outside it.
func (s square) holds(q Point, d float64) bool { return s.near(q, squareMargin*d) }

// hide returns the circle that hides everything within d metres of any place s holds. It tells the square, not the
// place in it.
func (s square) hide(d float64) circle { return circle{s.mid, circleRadius * d} }

// walk returns the square of the last of fixes, for a ride whose first fix is first. A square is kept until a fix lies
// beyond its margin. The start's square takes a ride back at its margin, so one that comes home has one circle there,
// but only from over d/2 away: a rider who stands at that margin would go in and out of it all the time.
func walk(first Point, fixes []Point, d float64) square {
	start := squareOf(first, d)
	s, away := start, false
	for _, q := range fixes {
		if away && start.holds(q, d) {
			s, away = start, false
		} else if !s.holds(q, d) {
			s = squareOf(q, d)
		}
		away = away || !start.near(q, d/2)
	}
	return s
}

// Visible returns the points a shared ride may show, in order, from p's fixes that are not Rough. Hidden: the circle
// (square.hide) of startHideM over the first fix and over the first accurate one (a cold start's rough first fix may
// be the true start), the last endHideM of path, and the circle of endHideM over the newest fix, live or finished
// (finished no longer changes the result), and over a Tied one at the end of p. A path shorter than
// startHideM+endHideM shows nothing; a distance of 0 turns its hiding off. BreakBefore is set on a kept point (not the
// first) that follows dropped ones or whose line from the previous kept point would cross a hidden circle.
func Visible(p []Point, startHideM, endHideM float64, finished bool) []Point {
	out, _ := visible(p, startHideM, endHideM, finished)
	return out
}

func visible(p []Point, startHideM, endHideM float64, finished bool) ([]Point, []circle) {
	var good []Point
	for _, q := range p {
		if !q.Rough && !q.Tied {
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
		hidden = append(hidden, squareOf(p[0], startHideM).hide(startHideM), walk(p[0], good[:1], startHideM).hide(startHideM))
	}
	// Live too: a rider standing still adds path length by GPS wander, which alone would use up the end distance.
	if endHideM > 0 {
		hidden = append(hidden, walk(p[0], good, endHideM).hide(endHideM))
		if last := p[len(p)-1]; last.Tied {
			hidden = append(hidden, walk(p[0], append(good, last), endHideM).hide(endHideM))
		}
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

// Shared is what a shared ride shows of its track.
type Shared struct {
	Points []Point
	// LengthM is the length of the lines drawn, before they were thinned; the hidden parts at a break do not count.
	LengthM float64
	// NoFix: the ride has no fix that may be drawn, so nothing is hidden either.
	NoFix bool
}

// Share returns Visible(p, ...) thinned to about limit points: every break and the point before it are kept, and
// points are added back wherever a thinned line would cross a hidden circle.
func Share(p []Point, startHideM, endHideM float64, finished bool, limit int) Shared {
	vis, hidden := visible(p, startHideM, endHideM, finished)
	n := len(vis)
	out := Shared{Points: vis, NoFix: !slices.ContainsFunc(p, func(q Point) bool { return !q.Rough && !q.Tied })}
	for i := 1; i < n; i++ {
		if !vis[i].BreakBefore {
			out.LengthM += Distance(vis[i-1], vis[i])
		}
	}
	if n <= limit {
		return out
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
	out.Points = nil
	for i, k := range keep {
		if k {
			out.Points = append(out.Points, vis[i])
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
	shared Shared
}

// NewCache returns a cache of at most size rides.
func NewCache(size int) *Cache {
	return &Cache{size: size, order: list.New(), rides: map[string]*list.Element{}}
}

// Get returns the ride's track when it was stored under key. Its slice is everybody's: append to it, never write
// into it.
func (c *Cache) Get(rideID string, k Key) (Shared, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	el, ok := c.rides[rideID]
	if !ok || el.Value.(*entry).key != k {
		return Shared{}, false
	}
	c.order.MoveToFront(el)
	return el.Value.(*entry).shared, true
}

// Put stores the ride's track under key, replacing any other key and evicting the least recently used ride.
func (c *Cache) Put(rideID string, k Key, s Shared) {
	s.Points = slices.Clip(s.Points)
	c.mu.Lock()
	defer c.mu.Unlock()
	if el, ok := c.rides[rideID]; ok {
		el.Value = &entry{rideID: rideID, key: k, shared: s}
		c.order.MoveToFront(el)
		return
	}
	c.rides[rideID] = c.order.PushFront(&entry{rideID: rideID, key: k, shared: s})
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
