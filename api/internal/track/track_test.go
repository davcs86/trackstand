package track

import (
	"fmt"
	"math"
	"math/rand/v2"
	"slices"
	"sync"
	"testing"

	"google.golang.org/protobuf/proto"

	trackstandv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

// metresPerDegLat is the great-circle length of one degree of latitude at earthRadiusM.
const metresPerDegLat = earthRadiusM * math.Pi / 180

// home is the middle of its square for 500 m, which goes from (0, 0) 300 m north and east.
var home = Point{Lat: 150 / metresPerDegLat, Lon: 150 / metresPerDegLat}

// north returns a point d metres north of home.
func north(d float64, t uint32) Point {
	return Point{Lat: home.Lat + d/metresPerDegLat, Lon: home.Lon, T: t}
}

// moved returns q moved by metres north and east.
func moved(q Point, north, east float64) Point {
	q.Lat += north / metresPerDegLat
	q.Lon += east / metresPerDegLat / math.Cos(q.Lat*math.Pi/180)
	return q
}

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
	if got := Distance(p[0], reentry); reentry.Lat >= p[0].Lat || got <= 750 || got > 760.01 {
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

// TestVisibleTrackColdStartHidesFirstRawFix: the first fix is rough (GPS still locking) at home; the first accurate
// fix is 600 m on. Both circles are hidden, so the way home is hidden around the rough fix too.
func TestVisibleTrackColdStartHidesFirstRawFix(t *testing.T) {
	s := []*trackstandv1.Sample{{TMs: 0, Lat: proto.Float64(home.Lat), Lon: proto.Float64(home.Lon), Accuracy: proto.Float32(120)}}
	add := func(m float64) {
		q := north(m, 0)
		s = append(s, &trackstandv1.Sample{TMs: uint32(len(s) * 1000), Lat: proto.Float64(q.Lat), Lon: proto.Float64(q.Lon), Accuracy: proto.Float32(5)})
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
	vis := Visible(p, 500, 500, false)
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
	vis := Share(p, 40, 0, false, 1000).Points
	if len(vis) > 1100 {
		t.Fatalf("%d points, want about 1000", len(vis))
	}
	if segments(vis) != 2 {
		t.Fatalf("%d segments, want 2", segments(vis))
	}
	segmentsAvoid(t, vis, p[0], 40)
	for _, q := range vis {
		if Distance(p[0], q) <= 40 {
			t.Fatal("a point within the start distance is drawn")
		}
	}
}

// TestShareThinnedChordsAvoidCircle: a ride orbiting just outside the start circle; thinned chords must not cut it.
func TestShareThinnedChordsAvoidCircle(t *testing.T) {
	hidden := squareOf(home, 40).hide(40) // 60 m
	orbit := []Point{home}
	for i := range 5000 {
		a := float64(i) * 2 * math.Pi / 40
		q := moved(hidden.c, 62*math.Cos(a), 62*math.Sin(a))
		q.T = uint32(i)
		orbit = append(orbit, q)
	}
	vis := Share(orbit, 40, 0, false, 1000).Points
	// Hugging the circle 2 m out needs about 2000 of the 5000 points; still thinned.
	if len(vis) >= len(orbit)/2 {
		t.Fatalf("%d of %d points kept", len(vis), len(orbit))
	}
	segmentsAvoid(t, vis, hidden.c, hidden.r)
}

// TestShareMeasuresTheLineDrawn: the length is that of the lines before they are thinned; the way from one to the next,
// through a hidden circle, is not in it.
func TestShareMeasuresTheLineDrawn(t *testing.T) {
	// North 9000 m in zigzags of 20 m, which a thinned line cuts short, and straight back to 3000 m.
	var p []Point
	for m := 0.0; m <= 9000; m += 10 {
		p = append(p, moved(north(m, 0), 0, float64(int(m)/10%2)*20))
	}
	for m := 8990.0; m >= 3000; m -= 10 {
		p = append(p, north(m, 0))
	}
	// Hidden: 750 m round home, and 750 m on either side of the end on both ways past it.
	zig := math.Hypot(10, 20)
	want := (3000-2*750)/10*zig + (9000-3750)/10*(zig+10)
	for _, limit := range []int{100, 10000} {
		got := Share(p, 500, 500, false, limit)
		if segments(got.Points) != 2 || limit == 100 && len(got.Points) > 130 {
			t.Fatalf("%d lines of %d points, want 2, and about 100 when thinned", segments(got.Points), len(got.Points))
		}
		if math.Abs(got.LengthM-want) > 5*zig { // a step more or less at each circle
			t.Fatalf("limit %d: %.0f m, want %.0f m", limit, got.LengthM, want)
		}
	}
	if got := Share(straight(900), 500, 500, false, 100); got.LengthM != 0 || got.Points != nil {
		t.Fatalf("a ride that is hidden whole: %.0f m", got.LengthM)
	}
}

// TestSquareIsHiddenWhole: a place that a square holds, its margin included, lies at most half the hide distance from the
// middle, so the circle of 1.5 times the distance hides everything within the distance of it.
func TestSquareIsHiddenWhole(t *testing.T) {
	for lat := 0.0; lat <= 70; lat += 1.75 {
		for _, d := range []float64{1, 7, 50, 124, 125, 333, 499, 500, 999, 1000, 2500, 3999, 4000, 5000} {
			for _, at := range []Point{{Lat: lat, Lon: 0.001}, {Lat: -lat, Lon: -74.1}, {Lat: lat, Lon: 179.9}} {
				s := squareOf(at, d)
				if side := 2 * s.halfLat * metresPerDegLat; side > 0.6*d+1e-6 || side <= 0.3*d {
					t.Fatalf("%v, %v m: a square of %.1f m, want over 0.3 and up to 0.6 of the distance", at, d, side)
				}
				if math.Abs(at.Lat-s.mid.Lat) > s.halfLat || math.Abs(at.Lon-s.mid.Lon) > s.halfLon {
					t.Fatalf("%v, %v m: outside its square %v", at, d, s)
				}
				in, out := 0, 0
				for a := 0.0; a < 2*math.Pi; a += math.Pi / 36 {
					for m := 0.0; m <= 1; m += 0.05 {
						q := moved(s.mid, m*d*math.Cos(a), m*d*math.Sin(a))
						if !s.holds(q, d) {
							out++
							continue
						}
						in++
						if c := s.hide(d); c.c != s.mid || Distance(q, c.c)+d > c.r {
							t.Fatalf("%v, %v m: a place %.1f m from the middle is held, the circle has %.1f m", at, d, Distance(q, c.c), c.r)
						}
					}
				}
				if in == 0 || out == 0 {
					t.Fatalf("%v, %v m: %d places held, %d not", at, d, in, out)
				}
				// The corners, a hair inside the margin.
				m := squareMargin*d/metresPerDegLat*(1-1e-6) + s.halfLat
				for _, y := range []float64{-m, m} {
					for _, x := range []float64{-m, m} {
						q := Point{Lat: s.mid.Lat + y, Lon: s.mid.Lon + x*s.halfLon/s.halfLat}
						if !s.holds(q, d) || Distance(q, s.mid)+d > s.hide(d).r {
							t.Fatalf("%v, %v m: the corner %v is held: %v, %.1f m from the middle", at, d, q, s.holds(q, d), Distance(q, s.mid))
						}
					}
				}
			}
		}
	}
}

// TestSquaresNest: the square of one distance lies in that of a longer one, so circles of several distances tell no more
// than the smallest.
func TestSquaresNest(t *testing.T) {
	rnd := rand.New(rand.NewPCG(1, 2))
	for range 20000 {
		q := Point{Lat: 140*rnd.Float64() - 70, Lon: 360*rnd.Float64() - 180}
		small, large := squareOf(q, 1+4999*rnd.Float64()), squareOf(q, 1+4999*rnd.Float64())
		if small.halfLat > large.halfLat {
			small, large = large, small
		}
		const hair = 1e-9
		if math.Abs(small.mid.Lat-large.mid.Lat)+small.halfLat > large.halfLat+hair || math.Abs(small.mid.Lon-large.mid.Lon)+small.halfLon > large.halfLon+hair {
			t.Fatalf("%v: %v is not in %v", q, small, large)
		}
	}
}

// TestCirclesHideTheRealEnds: wherever a ride lies on the squares, nothing within the distance of the first or the newest
// fix is drawn, nor a line through it, thinned or not.
func TestCirclesHideTheRealEnds(t *testing.T) {
	for i := range 40 {
		// A ride that crosses itself, near its start and its end too, at 60 degrees north; 47 m further each time.
		var p []Point
		for k := range 800 {
			a := float64(k) / 30
			q := moved(Point{Lat: 60, Lon: 10}, 2500*math.Sin(a)*math.Cos(a/7)+47*float64(i), 2500*math.Sin(1.7*a)+31*float64(i))
			q.T = uint32(k * 1000)
			p = append(p, q)
		}
		for _, d := range []struct{ start, end float64 }{{500, 500}, {200, 900}, {0, 500}, {500, 0}} {
			for _, n := range []int{len(p), 370 + 9*i} {
				first, newest := p[0], p[n-1]
				for _, vis := range [][]Point{Visible(p[:n], d.start, d.end, false), Share(p[:n], d.start, d.end, false, 100).Points} {
					if len(vis) == 0 {
						t.Fatal("nothing drawn: the test does not exercise the rule")
					}
					for _, q := range vis {
						if d.start > 0 && Distance(first, q) < d.start || d.end > 0 && Distance(newest, q) < d.end {
							t.Fatalf("ride %d, %v: a point %.0f m from the start and %.0f m from the end is drawn", i, d, Distance(first, q), Distance(newest, q))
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

// TestHomeHasOneHiddenCircle: a ride that comes home hides one circle for its start and its end, also when it ends up to
// 25 m outside the start's square.
func TestHomeHasOneHiddenCircle(t *testing.T) {
	for _, c := range []struct {
		end  float64 // metres north of home; the square ends at 150
		want int
	}{{0, 1}, {170, 1}, {174, 1}, {176, 2}} {
		var d []float64
		for m := 0.0; m <= 3000; m += 10 {
			d = append(d, m)
		}
		for m := 2990.0; m > c.end; m -= 10 {
			d = append(d, m)
		}
		_, hidden := visible(line(append(d, c.end)), 500, 500, false)
		seen := map[circle]bool{}
		for _, h := range hidden {
			seen[h] = true
		}
		if len(hidden) != 3 || len(seen) != c.want {
			t.Fatalf("ending %.0f m from home: %d different circles, want %d", c.end, len(seen), c.want)
		}
	}
}

// TestManyRidesFromOnePlaceHaveOneCircle: 50 rides from a door in the middle of a square, with 10 m of GPS wander.
func TestManyRidesFromOnePlaceHaveOneCircle(t *testing.T) {
	rnd := rand.New(rand.NewPCG(1, 2))
	seen := map[circle]bool{}
	for range 50 {
		p := straight(3000)
		p[0] = moved(p[0], 10*rnd.NormFloat64(), 10*rnd.NormFloat64())
		_, hidden := visible(p, 500, 0, false)
		for _, h := range hidden {
			seen[h] = true
		}
	}
	if len(seen) != 1 {
		t.Fatalf("%d circles, want 1", len(seen))
	}
}

// TestStandingOnALineKeepsTheSquare: a rider who stands on the line between two squares, with 10 m of GPS wander, stays in
// the one they came from. Riding on, they change once, 25 m past the line.
func TestStandingOnALineKeepsTheSquare(t *testing.T) {
	const line = 150 + 9*300.0 // metres north of home
	p := straight(line - 10)
	want := squareOf(p[len(p)-1], 500)
	over := 0
	for i := range 600 {
		q := moved(home, line+10*math.Sin(float64(i)), 0)
		if squareOf(q, 500) != want {
			over++
		}
		p = append(p, q)
		if got := walk(p[0], p, 500); got != want {
			t.Fatalf("second %d: the square changes", i)
		}
	}
	if over < 200 {
		t.Fatalf("%d of 600 fixes lie over the line: the test does not exercise the rule", over)
	}
	for m := 2.0; m < 250; m += 6 {
		p = append(p, moved(home, line+m, 0))
		if changed := walk(p[0], p, 500) != want; changed != (m > 25) {
			t.Fatalf("%.0f m past the line: changed %v", m, changed)
		}
	}
}

// TestStandingAtTheEdgeOfTheStartsSquare: ten minutes 15 to 35 m outside the start's square, with 3 m of GPS wander. A
// rider who has just left changes squares once at most. One who comes home goes back in, and out again once at most.
func TestStandingAtTheEdgeOfTheStartsSquare(t *testing.T) {
	start := squareOf(home, 500)
	for _, ride := range []struct {
		name string
		way  func(end float64) []float64
		back bool
	}{
		{"departure", func(end float64) (d []float64) {
			for m := 0.0; m < end; m += 10 {
				d = append(d, m)
			}
			return d
		}, false},
		{"return", func(end float64) (d []float64) {
			for m := 0.0; m < 1000; m += 10 {
				d = append(d, m)
			}
			for m := 1000.0; m > end; m -= 10 {
				d = append(d, m)
			}
			return d
		}, true},
	} {
		changed := 0
		for off := 15.0; off <= 35; off += 2.5 {
			for seed := range uint64(10) {
				rnd := rand.New(rand.NewPCG(seed, uint64(off*10)))
				p := line(ride.way(150 + off))
				was, in, out := walk(p[0], p, 500), 0, 0
				for range 600 {
					p = append(p, moved(home, 150+off+3*rnd.NormFloat64(), 3*rnd.NormFloat64()))
					s := walk(p[0], p, 500)
					if s != was && s == start {
						in++
					} else if s != was {
						out++
					}
					was = s
				}
				if out > 1 || in > 1 || in > 0 && !ride.back {
					t.Errorf("%s, %.1f m outside: %d times into the start's square and %d times out of it", ride.name, off, in, out)
				}
				changed += in + out
			}
		}
		if changed == 0 {
			t.Errorf("%s: no change at all, the test does not exercise the rule", ride.name)
		}
	}
}

// TestRecordedRideDoesNotTellTheEnd: somebody keeps every answer of a live ride, reads from the finished line where the
// rider was at each, and works out how far the hidden circle lies off the rider. That finds the end no better than the
// middle of the circle does, which tells the square and not the place in it.
func TestRecordedRideDoesNotTellTheEnd(t *testing.T) {
	const d = 500.0
	var byShift, byMiddle []float64 // metres from the end
	for i := range 40 {
		p := []Point{{Lat: 48 + float64(i)/50, Lon: 11}} // a winding ride of 4 to 5 km
		for k := 1; k < 700+4*i; k++ {
			h := 0.9*math.Sin(float64(k)/90) + 0.6*math.Sin(float64(k)/37+float64(i))
			q := moved(p[k-1], 6*math.Sin(h), 6*math.Cos(h))
			q.T = uint32(k * 1000)
			p = append(p, q)
		}
		finished, hidden := visible(p, d, d, true)
		drawn := map[uint32]bool{}
		for _, q := range finished {
			drawn[q.T] = true
		}
		var riders, ends []Point
		for n := 200; n < len(p); n += 10 {
			if vis := Visible(p[:n], d, d, false); len(vis) > 0 && drawn[p[n-1].T] {
				riders, ends = append(riders, p[n-1]), append(ends, vis[len(vis)-1])
			}
		}
		if len(riders) < 15 {
			t.Fatalf("ride %d: %d answers, the test does not exercise the rule", i, len(riders))
		}
		var north, east float64
		least := math.Inf(1)
		for n := -250.0; n <= 250; n += 25 {
			for e := -250.0; e <= 250; e += 25 {
				var sum float64
				for k, q := range riders {
					off := Distance(moved(q, n, e), ends[k]) - 1.5*d
					sum += off * off
				}
				if sum < least {
					north, east, least = n, e, sum
				}
			}
		}
		end, middle := p[len(p)-1], hidden[len(hidden)-1].c
		byShift = append(byShift, Distance(end, moved(middle, -north, -east)))
		byMiddle = append(byMiddle, Distance(end, middle))
	}
	// Half of the places in a square 300 m wide lie 120 m and more from its middle.
	if s, m := median(byShift), median(byMiddle); s < 100 || m < 100 {
		t.Fatalf("half of the ends are found to %.0f m by the shift, to %.0f m by the middle", s, m)
	}
}

func median(v []float64) float64 {
	v = slices.Sorted(slices.Values(v))
	return v[len(v)/2]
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
	p := straight(2100)
	vis := Visible(p, 500, 500, false)
	if len(vis) == 0 {
		t.Fatal("nothing drawn")
	}
	// With the rider in the middle of a square the line stops 750 m short of the rider, and begins past 750 m.
	if got := Distance(p[0], vis[len(vis)-1]); got > 1350.01 || got < 1339.99 {
		t.Fatalf("last drawn point at %.2f m, want 1340 to 1350", got)
	}
	if got := Distance(p[0], vis[0]); got <= 750 || got > 760.01 {
		t.Fatalf("first drawn point at %.2f m, want past 750 and by 760", got)
	}
	// It stops there wherever in that square the rider is: 630 m short of one who came in, 920 m of one about to leave.
	for _, at := range []float64{1980, 2050, 2200, 2270} {
		vis = Visible(straight(at), 500, 500, false)
		if got := Distance(p[0], vis[len(vis)-1]); got > 1350.01 || got < 1339.99 {
			t.Fatalf("the rider at %.0f m: last drawn point at %.2f m, want 1340 to 1350", at, got)
		}
	}
	// A ride that doubles back: the way back's 750 m and, live too, the way out within 750 m of the rider are hidden
	// (0 to 750 m, 76 points each).
	back := outAndBack(1500) // 3000 m of path, ending at the start
	vis = Visible(back, 0, 500, false)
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
		vis := Visible(p, 500, 500, finished)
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
	c.Put("r0", v1, Shared{Points: []Point{{Lat: 1}}, LengthM: 7})
	if _, ok := c.Get("r0", Key{Chunks: 2, StartHideM: 500, EndHideM: 500}); ok {
		t.Fatal("a new chunk must miss")
	}
	for _, k := range []Key{{Chunks: 1, StartHideM: 400, EndHideM: 500}, {Chunks: 1, StartHideM: 500, EndHideM: 500, Finished: true},
		{Chunks: 1, StartHideM: 500, EndHideM: 500, Snapshot: Point{Lat: 1, T: 5}}} {
		if _, ok := c.Get("r0", k); ok {
			t.Fatalf("key %v must miss", k)
		}
	}
	if s, ok := c.Get("r0", v1); !ok || len(s.Points) != 1 || s.LengthM != 7 {
		t.Fatal("same key must hit")
	}
	for i := 1; i <= 64; i++ {
		if i == 40 {
			c.Get("r0", v1) // r0 becomes most recent
		}
		c.Put(fmt.Sprintf("r%d", i), v1, Shared{})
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
	s, _ := c.Get("r0", v1)
	_ = append(s.Points, Point{Lat: 9})
	if again, _ := c.Get("r0", v1); len(again.Points) != 1 {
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
					c.Put(id, v, Shared{Points: []Point{{T: uint32(i)}}})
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
		vis := Visible(p, 500, 500, finished)
		if len(vis) == 0 {
			t.Fatalf("finished=%v: nothing drawn of a 3 km ride", finished)
		}
		for _, q := range vis {
			if d := Distance(newest, q); d <= 500 {
				t.Fatalf("finished=%v: point %.1f m from the newest fix drawn", finished, d)
			}
		}
		segmentsAvoid(t, vis, newest, 500)
		shared := Share(p, 500, 500, finished, 20).Points
		for _, q := range shared {
			if d := Distance(newest, q); d <= 500 {
				t.Fatalf("finished=%v: thinned point %.1f m from the newest fix drawn", finished, d)
			}
		}
		segmentsAvoid(t, shared, newest, 500)
	}
}
