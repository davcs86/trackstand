package track

import (
	"fmt"
	"math"
	"sync"
	"testing"

	"google.golang.org/protobuf/proto"

	trackstandv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

// metresPerDegLat is the great-circle length of one degree of latitude at earthRadiusM.
const metresPerDegLat = earthRadiusM * math.Pi / 180

// north returns a point d metres north of the origin (0, 0).
func north(d float64, t uint32) Point { return Point{Lat: d / metresPerDegLat, T: t} }

// line returns points every 10 m along metres, as a ride heading north at 10 m/s.
func line(metres []float64) []Point {
	out := make([]Point, len(metres))
	for i, d := range metres {
		out[i] = north(d, uint32(i*1000))
	}
	return out
}

// outAndBack rides north to far and back to the start, a point every 10 m.
func outAndBack(far float64) []Point {
	var d []float64
	for m := 0.0; m <= far; m += 10 {
		d = append(d, m)
	}
	for m := far - 10; m >= 0; m -= 10 {
		d = append(d, m)
	}
	return line(d)
}

func straight(length float64) []Point {
	var d []float64
	for m := 0.0; m <= length; m += 10 {
		d = append(d, m)
	}
	return line(d)
}

func TestVisibleTrackHidesStartAllRide(t *testing.T) {
	p := outAndBack(3000)
	// Live, finished, and every prefix: no point within 500 m of the first fix, on the way out or home.
	for n := 1; n <= len(p); n++ {
		for _, finished := range []bool{false, true} {
			for _, q := range Visible(p[:n], 500, 500, finished) {
				if d := Distance(p[0], q); d <= 500 {
					t.Fatalf("prefix %d finished=%v: point %.1f m from the start drawn", n, finished, d)
				}
			}
		}
	}
	// With the end distance off the way home shows, but still not within the start distance.
	vis := Visible(p, 500, 0, false)
	if len(vis) == 0 || Distance(p[0], vis[len(vis)-1]) <= 500 {
		t.Fatalf("the way home is not drawn up to the start distance: %v", vis[len(vis)-1:])
	}
}

// segmentsAvoid fails when a drawn segment (two consecutive points, the second without BreakBefore) comes within r
// metres of c anywhere along it.
func segmentsAvoid(t *testing.T, vis []Point, c Point, r float64) {
	t.Helper()
	for i := 1; i < len(vis); i++ {
		if vis[i].BreakBefore {
			continue
		}
		a, b := vis[i-1], vis[i]
		for k := 0; k <= 20; k++ {
			f := float64(k) / 20
			q := Point{Lat: a.Lat + f*(b.Lat-a.Lat), Lon: a.Lon + f*(b.Lon-a.Lon)}
			if d := Distance(c, q); d <= r {
				t.Fatalf("segment %d-%d passes %.1f m from a hidden centre (radius %.0f)", i-1, i, d, r)
			}
		}
	}
}

// segments counts the lines a client draws from vis.
func segments(vis []Point) int {
	n := 0
	for i, q := range vis {
		if i == 0 || q.BreakBefore {
			n++
		}
	}
	return n
}

func TestVisibleTrackBreaksThroughStartCircle(t *testing.T) {
	// North 2000 m, back south through the start, then 2000 m south: the line leaves, re-enters and leaves the circle.
	var d []float64
	for m := 0.0; m <= 2000; m += 10 {
		d = append(d, m)
	}
	for m := 1990.0; m >= -2000; m -= 10 {
		d = append(d, m)
	}
	p := line(d)
	vis := Visible(p, 500, 0, false)
	if got := segments(vis); got != 2 {
		t.Fatalf("%d segments, want 2", got)
	}
	if vis[0].BreakBefore {
		t.Fatal("the first point carries a break")
	}
	var reentry Point
	for _, q := range vis {
		if q.BreakBefore {
			reentry = q
		}
	}
	if got := Distance(p[0], reentry); reentry.Lat >= 0 || got <= 500 || got > 510.01 {
		t.Fatalf("break on the point %.1f m from the start (lat %v), want the first past the circle going south", got, reentry.Lat)
	}
	segmentsAvoid(t, vis, p[0], 500)
	// Every prefix, live and finished, with both distances.
	for n := 1; n <= len(p); n += 7 {
		for _, finished := range []bool{false, true} {
			v := Visible(p[:n], 500, 500, finished)
			if len(v) > 0 && v[0].BreakBefore {
				t.Fatalf("prefix %d: the first point carries a break", n)
			}
			segmentsAvoid(t, v, p[0], 500)
			if finished {
				segmentsAvoid(t, v, p[n-1], 500)
			}
		}
	}
}

func TestVisibleTrackNoHiddenMiddleHasNoBreaks(t *testing.T) {
	for _, tc := range []struct{ start, end float64 }{{0, 0}, {500, 500}, {500, 0}, {0, 500}} {
		for _, finished := range []bool{false, true} {
			vis := Visible(straight(3000), tc.start, tc.end, finished)
			if len(vis) == 0 {
				t.Fatalf("%v finished=%v: nothing drawn", tc, finished)
			}
			for i, q := range vis {
				if q.BreakBefore {
					t.Fatalf("%v finished=%v: break at point %d of a ride with no hidden middle", tc, finished, i)
				}
			}
		}
	}
}

func TestVisibleTrackTrailsByEndDistance(t *testing.T) {
	p := straight(2000)
	vis := Visible(p, 500, 500, false)
	if len(vis) == 0 {
		t.Fatal("nothing drawn")
	}
	// The line stops 500 m of path short of the rider: the last drawn point is at 1500 m, the first past 500 m.
	if got := Distance(p[0], vis[len(vis)-1]); got > 1500.01 || got < 1489.99 {
		t.Fatalf("last drawn point at %.2f m, want 1490 to 1500", got)
	}
	if got := Distance(p[0], vis[0]); got <= 500 || got > 510.01 {
		t.Fatalf("first drawn point at %.2f m, want past 500 and by 510", got)
	}
	// Path, not straight line: a ride that doubles back trails by path length.
	back := outAndBack(1500) // 3000 m of path, ending at the start
	vis = Visible(back, 0, 500, false)
	if want := len(back) - 50; len(vis) != want {
		t.Fatalf("%d points drawn, want %d (the last 500 m of path hidden)", len(vis), want)
	}
}

func TestVisibleTrackFinishedHidesEnd(t *testing.T) {
	// North 2000 m, then 300 m back: the last fix is at 1700 m.
	d := []float64{}
	for m := 0.0; m <= 2000; m += 10 {
		d = append(d, m)
	}
	for m := 1990.0; m >= 1700; m -= 10 {
		d = append(d, m)
	}
	p := line(d)
	last := p[len(p)-1]
	live := Visible(p, 500, 500, false)
	near := false
	for _, q := range live {
		if Distance(last, q) <= 500 {
			near = true
		}
	}
	if !near {
		t.Fatal("test ride does not exercise the finished rule: live already hides around the last fix")
	}
	fin := Visible(p, 500, 500, true)
	for _, q := range fin {
		if dist := Distance(last, q); dist <= 500 {
			t.Fatalf("finished: point %.1f m from the last fix drawn", dist)
		}
	}
	segmentsAvoid(t, fin, last, 500)
	segmentsAvoid(t, fin, p[0], 500)
}

func TestVisibleTrackShortRideIsEmpty(t *testing.T) {
	if vis := Visible(straight(990), 500, 500, false); vis != nil {
		t.Fatalf("990 m ride with 500+500 hidden: %d points drawn, want none", len(vis))
	}
	if vis := Visible(straight(990), 500, 500, true); vis != nil {
		t.Fatalf("finished 990 m ride: %d points drawn, want none", len(vis))
	}
	// A loop that never leaves the start distance draws nothing.
	if vis := Visible(outAndBack(400), 500, 200, false); vis != nil {
		t.Fatalf("800 m loop within the start distance: %d points drawn", len(vis))
	}
	if Visible(nil, 0, 0, false) != nil {
		t.Fatal("no points: want nil")
	}
}

func TestVisibleTrackZeroDistancesShowAll(t *testing.T) {
	p := outAndBack(1000)
	for _, finished := range []bool{false, true} {
		vis := Visible(p, 0, 0, finished)
		if len(vis) != len(p) {
			t.Fatalf("finished=%v: %d of %d points drawn", finished, len(vis), len(p))
		}
	}
}

func TestFromSamplesKeepsAccurateFixes(t *testing.T) {
	s := []*trackstandv1.Sample{
		{TMs: 0, Lat: proto.Float64(1), Lon: proto.Float64(2), Accuracy: proto.Float32(30)},
		{TMs: 1000, Lat: proto.Float64(1), Lon: proto.Float64(2), Accuracy: proto.Float32(31)},
		{TMs: 2000, Lat: proto.Float64(3)},
		{TMs: 3000},
		{TMs: 4000, Lat: proto.Float64(5), Lon: proto.Float64(6)},
	}
	got := FromSamples(s)
	want := []Point{{Lat: 1, Lon: 2, T: 0}, {Lat: 5, Lon: 6, T: 4000}}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestDownsampleKeepsEnds(t *testing.T) {
	in := make([]int, 3000)
	for i := range in {
		in[i] = i
	}
	out := Downsample(in, 600)
	if len(out) != 600 || out[0] != 0 || out[599] != 2999 {
		t.Fatalf("len %d, ends %d..%d", len(out), out[0], out[len(out)-1])
	}
	short := Downsample(in[:5], 600)
	short[0] = 99
	if len(short) != 5 || in[0] != 0 {
		t.Fatal("a short input is not returned whole as a copy")
	}
}

func TestCacheVersionAndLRU(t *testing.T) {
	c := NewCache(64)
	v1 := Version{Chunks: 1, LastSeq: 0}
	c.Put("r0", v1, []Point{{Lat: 1}})
	if _, ok := c.Get("r0", Version{Chunks: 2, LastSeq: 1}); ok {
		t.Fatal("a new chunk must miss")
	}
	if p, ok := c.Get("r0", v1); !ok || len(p) != 1 {
		t.Fatal("same version must hit")
	}
	for i := 1; i <= 64; i++ {
		if i == 40 {
			c.Get("r0", v1) // r0 becomes most recent
		}
		c.Put(fmt.Sprintf("r%d", i), v1, nil)
	}
	if c.Len() != 64 {
		t.Fatalf("holds %d rides, want 64", c.Len())
	}
	if _, ok := c.Get("r0", v1); !ok {
		t.Fatal("a recently used ride was evicted")
	}
	if _, ok := c.Get("r1", v1); ok {
		t.Fatal("the least recently used ride was kept")
	}
	// Appending to a cached slice never writes into the cache.
	p, _ := c.Get("r0", v1)
	_ = append(p, Point{Lat: 9})
	if q, _ := c.Get("r0", v1); len(q) != 1 {
		t.Fatal("cached points changed")
	}
}

func TestCacheConcurrentUse(t *testing.T) {
	c := NewCache(8)
	var wg sync.WaitGroup
	for g := range 16 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range 200 {
				id := fmt.Sprintf("r%d", (g+i)%20)
				v := Version{Chunks: i % 3}
				if _, ok := c.Get(id, v); !ok {
					c.Put(id, v, []Point{{T: uint32(i)}})
				}
			}
		}()
	}
	wg.Wait()
	if c.Len() > 8 {
		t.Fatalf("holds %d rides, bound 8", c.Len())
	}
}
