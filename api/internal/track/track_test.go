package track

import (
	"fmt"
	"math"
	"slices"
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
			for _, q := range Visible(p[:n], 500, 500, Shift{}, finished) {
				if d := Distance(p[0], q); d <= 500 {
					t.Fatalf("prefix %d finished=%v: point %.1f m from the start drawn", n, finished, d)
				}
			}
		}
	}
	// With the end distance off the way home shows, but still not within the start distance.
	vis := Visible(p, 500, 0, Shift{}, false)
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
	vis := Visible(p, 500, 0, Shift{}, false)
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
	if got := Distance(p[0], reentry); reentry.Lat >= 0 || got <= 750 || got > 760.01 {
		t.Fatalf("break on the point %.1f m from the start (lat %v), want the first past the circle going south", got, reentry.Lat)
	}
	segmentsAvoid(t, vis, p[0], 500)
	// Every prefix, live and finished, with both distances.
	for n := 1; n <= len(p); n += 7 {
		for _, finished := range []bool{false, true} {
			v := Visible(p[:n], 500, 500, Shift{}, finished)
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

// TestVisibleTrackColdStartHidesFirstRawFix: the first fix is rough (GPS still locking) at home; the first accurate
// fix is 600 m on. Both circles are hidden, so the way home is hidden around the rough fix too.
func TestVisibleTrackColdStartHidesFirstRawFix(t *testing.T) {
	home := north(0, 0)
	s := []*trackstandv1.Sample{{TMs: 0, Lat: proto.Float64(home.Lat), Lon: proto.Float64(0), Accuracy: proto.Float32(120)}}
	add := func(m float64) {
		q := north(m, 0)
		s = append(s, &trackstandv1.Sample{TMs: uint32(len(s) * 1000), Lat: proto.Float64(q.Lat), Lon: proto.Float64(0), Accuracy: proto.Float32(5)})
	}
	for m := 600.0; m <= 3000; m += 10 {
		add(m)
	}
	for m := 2990.0; m >= -2000; m -= 10 {
		add(m)
	}
	p := FromSamples(s)
	if len(p) != len(s) || !p[0].Rough || p[1].Rough {
		t.Fatalf("FromSamples: %d of %d fixes, rough flags %v %v; want every fix, the first rough", len(p), len(s), p[0].Rough, p[1].Rough)
	}
	vis := Visible(p, 500, 500, Shift{}, false)
	if len(vis) == 0 {
		t.Fatal("nothing drawn")
	}
	first := north(600, 0)
	for _, q := range vis {
		if q.Rough {
			t.Fatal("a rough fix is drawn")
		}
		if Distance(home, q) <= 500 || Distance(first, q) <= 500 {
			t.Fatalf("point %.0f m from the rough first fix, %.0f m from the first accurate fix", Distance(home, q), Distance(first, q))
		}
	}
	segmentsAvoid(t, vis, home, 500)
	segmentsAvoid(t, vis, first, 500)
	if segments(vis) != 2 {
		t.Fatalf("%d segments, want 2 (out and back, then south of home)", segments(vis))
	}
}

// TestShareThinnedKeepsBreaks: over 1000 fixes, a small start circle that a downsampled line would jump across.
func TestShareThinnedKeepsBreaks(t *testing.T) {
	// 40 m between fixes: north 2003 fixes, then back south on positions 20 m off the outbound grid, through the start.
	// With 6005 fixes an even pick of 1000 takes neither return fix inside the circle (±20 m).
	var d []float64
	for i := range 2003 {
		d = append(d, float64(i)*40)
	}
	for m := 2002*40.0 - 20; m >= -80000; m -= 40 {
		d = append(d, m)
	}
	p := line(d)
	vis := Share(p, 100.0/3, 0, Shift{}, false, 1000) // a circle of 50 m
	if len(vis) > 1100 {
		t.Fatalf("%d points, want about 1000", len(vis))
	}
	if segments(vis) != 2 {
		t.Fatalf("%d segments, want 2", segments(vis))
	}
	segmentsAvoid(t, vis, p[0], 50)
	for _, q := range vis {
		if Distance(p[0], q) <= 50 {
			t.Fatal("a point within the start distance is drawn")
		}
	}
}

// TestShareThinnedChordsAvoidCircle: a ride orbiting just outside the start circle; thinned chords must not cut it.
func TestShareThinnedChordsAvoidCircle(t *testing.T) {
	var orbit []Point
	for i := range 5000 {
		a := float64(i) * 2 * math.Pi / 40
		r := 52.0
		orbit = append(orbit, Point{Lat: r * math.Cos(a) / metresPerDegLat, Lon: r * math.Sin(a) / metresPerDegLat, T: uint32(i)})
	}
	orbit = append([]Point{{}}, orbit...)                 // the first fix at the centre
	vis := Share(orbit, 100.0/3, 0, Shift{}, false, 1000) // a circle of 50 m
	// Hugging the circle 2 m out needs about 2000 of the 5000 points; still thinned.
	if len(vis) >= len(orbit)/2 {
		t.Fatalf("%d of %d points kept", len(vis), len(orbit))
	}
	segmentsAvoid(t, vis, orbit[0], 50)
}

// TestShiftIsDrawnEvenlyFromTheDisc: a ride keeps its shift, and the shifts of many rides fill the disc of radius 1/2.
func TestShiftIsDrawnEvenlyFromTheDisc(t *testing.T) {
	const n = 20000
	var quarters [4]int
	inner := 0
	for i := range n {
		id := fmt.Sprintf("ride-%d", i)
		s := ShiftOf(id)
		if s != ShiftOf(id) {
			t.Fatal("a ride's shift changes")
		}
		r := math.Hypot(s.East, s.North)
		if r > 0.5 {
			t.Fatalf("%v is %.3f of the distance long, want at most 0.5", s, r)
		}
		if r <= 0.25 { // a quarter of the area
			inner++
		}
		q := 0
		if s.East > 0 {
			q++
		}
		if s.North > 0 {
			q += 2
		}
		quarters[q]++
	}
	for _, got := range append(quarters[:], inner) {
		if math.Abs(float64(got)-n/4) > 300 { // five standard deviations
			t.Fatalf("quarters %v, inner quarter %d of %d: not even", quarters, inner, n)
		}
	}
}

// TestShiftedCirclesHideTheRealEnds: whatever the shift, nothing within the distance of the first or the newest fix is
// drawn, nor a line through it, thinned or not.
func TestShiftedCirclesHideTheRealEnds(t *testing.T) {
	// A ride that crosses itself, near its start and its end too: at 60 degrees north, east and west are half as long.
	var p []Point
	for i := range 800 {
		a := float64(i) / 30
		p = append(p, Point{Lat: 60 + 2500*math.Sin(a)*math.Cos(a/7)/metresPerDegLat, Lon: 10 + 2500*math.Sin(1.7*a)/metresPerDegLat*2, T: uint32(i * 1000)})
	}
	for i := range 40 {
		away := ShiftOf(fmt.Sprintf("ride-%d", i))
		for _, d := range []struct{ start, end float64 }{{500, 500}, {200, 900}, {0, 500}, {500, 0}} {
			for _, n := range []int{len(p), 370 + 9*i} {
				first, newest := p[0], p[n-1]
				for _, vis := range [][]Point{Visible(p[:n], d.start, d.end, away, false), Share(p[:n], d.start, d.end, away, false, 100)} {
					if len(vis) == 0 {
						t.Fatal("nothing drawn: the test does not exercise the rule")
					}
					for _, q := range vis {
						if d.start > 0 && Distance(first, q) < d.start || d.end > 0 && Distance(newest, q) < d.end {
							t.Fatalf("shift %v, %v: a point %.0f m from the start and %.0f m from the end is drawn", away, d, Distance(first, q), Distance(newest, q))
						}
					}
					if d.start > 0 {
						segmentsAvoid(t, vis, first, d.start)
					}
					if d.end > 0 {
						segmentsAvoid(t, vis, newest, d.end)
					}
				}
			}
		}
	}
}

// TestHomeHasOneHiddenCircle: a ride that begins and ends at one place hides the same circle for both.
func TestHomeHasOneHiddenCircle(t *testing.T) {
	p := outAndBack(3000)
	for i := range 50 {
		away := ShiftOf(fmt.Sprintf("ride-%d", i))
		start, end, both := Visible(p, 500, 0, away, false), Visible(p, 0, 500, away, false), Visible(p, 500, 500, away, false)
		if len(both) == 0 || !slices.Equal(start, both) || !slices.Equal(end, both) {
			t.Fatalf("shift %v: %d points with the start hidden, %d with the end, %d with both; want the same", away, len(start), len(end), len(both))
		}
	}
}

func TestVisibleTrackNoHiddenMiddleHasNoBreaks(t *testing.T) {
	for _, tc := range []struct{ start, end float64 }{{0, 0}, {500, 500}, {500, 0}, {0, 500}} {
		for _, finished := range []bool{false, true} {
			vis := Visible(straight(3000), tc.start, tc.end, Shift{}, finished)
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
	vis := Visible(p, 500, 500, Shift{}, false)
	if len(vis) == 0 {
		t.Fatal("nothing drawn")
	}
	// With the rider in the middle of the circle the line stops 750 m short of the rider, and begins past 750 m.
	if got := Distance(p[0], vis[len(vis)-1]); got > 1250.01 || got < 1239.99 {
		t.Fatalf("last drawn point at %.2f m, want 1240 to 1250", got)
	}
	if got := Distance(p[0], vis[0]); got <= 750 || got > 760.01 {
		t.Fatalf("first drawn point at %.2f m, want past 750 and by 760", got)
	}
	// Off the middle it stops between 500 m, with the circle ahead of the rider, and 1000 m, with it behind.
	for north, want := range map[float64]float64{0.5: 1500, -0.5: 1000} {
		vis = Visible(p, 500, 500, Shift{North: north}, false)
		if got := Distance(p[0], vis[len(vis)-1]); got > want+0.01 || got < want-10.01 {
			t.Fatalf("circle %v off: last drawn point at %.2f m, want %.0f to %.0f", north, got, want-10, want)
		}
	}
	// A ride that doubles back: the way back's 750 m and, live too, the way out within 750 m of the rider are hidden
	// (0 to 750 m, 76 points each).
	back := outAndBack(1500) // 3000 m of path, ending at the start
	vis = Visible(back, 0, 500, Shift{}, false)
	if want := len(back) - 2*76; len(vis) != want {
		t.Fatalf("%d points drawn, want %d", len(vis), want)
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
	// The way out passes within 500 m of the last fix beyond the last 500 m of path: hidden live and finished.
	for _, finished := range []bool{false, true} {
		vis := Visible(p, 500, 500, Shift{}, finished)
		if len(vis) == 0 {
			t.Fatalf("finished=%v: nothing drawn", finished)
		}
		for _, q := range vis {
			if dist := Distance(last, q); dist <= 500 {
				t.Fatalf("finished=%v: point %.1f m from the last fix drawn", finished, dist)
			}
		}
		segmentsAvoid(t, vis, last, 500)
		segmentsAvoid(t, vis, p[0], 500)
	}
}

func TestVisibleTrackShortRideIsEmpty(t *testing.T) {
	if vis := Visible(straight(990), 500, 500, Shift{}, false); vis != nil {
		t.Fatalf("990 m ride with 500+500 hidden: %d points drawn, want none", len(vis))
	}
	if vis := Visible(straight(990), 500, 500, Shift{}, true); vis != nil {
		t.Fatalf("finished 990 m ride: %d points drawn, want none", len(vis))
	}
	// A loop that never leaves the start distance draws nothing.
	if vis := Visible(outAndBack(400), 500, 200, Shift{}, false); vis != nil {
		t.Fatalf("800 m loop within the start distance: %d points drawn", len(vis))
	}
	if Visible(nil, 0, 0, Shift{}, false) != nil {
		t.Fatal("no points: want nil")
	}
}

func TestVisibleTrackZeroDistancesShowAll(t *testing.T) {
	p := outAndBack(1000)
	for _, finished := range []bool{false, true} {
		vis := Visible(p, 0, 0, Shift{}, finished)
		if len(vis) != len(p) {
			t.Fatalf("finished=%v: %d of %d points drawn", finished, len(vis), len(p))
		}
	}
}

func TestFromSamplesMarksRoughFixes(t *testing.T) {
	s := []*trackstandv1.Sample{
		{TMs: 0, Lat: proto.Float64(1), Lon: proto.Float64(2), Accuracy: proto.Float32(30)},
		{TMs: 1000, Lat: proto.Float64(1), Lon: proto.Float64(2), Accuracy: proto.Float32(31)},
		{TMs: 2000, Lat: proto.Float64(3)},
		{TMs: 3000},
		{TMs: 4000, Lat: proto.Float64(5), Lon: proto.Float64(6)},
	}
	got := FromSamples(s)
	want := []Point{{Lat: 1, Lon: 2, T: 0}, {Lat: 1, Lon: 2, T: 1000, Rough: true}, {Lat: 5, Lon: 6, T: 4000}}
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
	v1 := Key{Chunks: 1, StartHideM: 500, EndHideM: 500}
	c.Put("r0", v1, []Point{{Lat: 1}})
	if _, ok := c.Get("r0", Key{Chunks: 2, StartHideM: 500, EndHideM: 500}); ok {
		t.Fatal("a new chunk must miss")
	}
	for _, k := range []Key{{Chunks: 1, StartHideM: 400, EndHideM: 500}, {Chunks: 1, StartHideM: 500, EndHideM: 500, Finished: true},
		{Chunks: 1, StartHideM: 500, EndHideM: 500, Snapshot: Point{Lat: 1, T: 5}}} {
		if _, ok := c.Get("r0", k); ok {
			t.Fatalf("key %v must miss", k)
		}
	}
	if p, ok := c.Get("r0", v1); !ok || len(p) != 1 {
		t.Fatal("same key must hit")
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
				v := Key{Chunks: uint32(i % 3)}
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

func TestVisibleTrackStationaryJitterAtEnd(t *testing.T) {
	// 3 km north, then 240 s standing at "home" (3000 m) with up to ±8 m of wander each second: the wander uses up
	// the trailing end distance of path, so path length alone would draw the stopping point.
	p := straight(3000)
	home := p[len(p)-1]
	t0 := home.T
	for i := 1; i <= 240; i++ {
		dn := 8 * math.Sin(float64(i)*1.7)
		de := 8 * math.Cos(float64(i)*2.3)
		p = append(p, Point{Lat: home.Lat + dn/metresPerDegLat, Lon: home.Lon + de/metresPerDegLat, T: t0 + uint32(i*1000)})
	}
	newest := p[len(p)-1]
	for _, finished := range []bool{false, true} {
		vis := Visible(p, 500, 500, Shift{}, finished)
		if len(vis) == 0 {
			t.Fatalf("finished=%v: nothing drawn of a 3 km ride", finished)
		}
		for _, q := range vis {
			if d := Distance(newest, q); d <= 500 {
				t.Fatalf("finished=%v: point %.1f m from the newest fix drawn", finished, d)
			}
		}
		segmentsAvoid(t, vis, newest, 500)
		shared := Share(p, 500, 500, Shift{}, finished, 20)
		for _, q := range shared {
			if d := Distance(newest, q); d <= 500 {
				t.Fatalf("finished=%v: thinned point %.1f m from the newest fix drawn", finished, d)
			}
		}
		segmentsAvoid(t, shared, newest, 500)
	}
}
