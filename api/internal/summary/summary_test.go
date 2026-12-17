package summary_test

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"testing"

	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"

	"github.com/davcs86/trackstand/api/internal/summary"
	trackstandv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

type rideFile struct {
	Settings *trackstandv1.RideSettings `json:"-"`
	Samples  []*trackstandv1.Sample     `json:"-"`
	Expected *trackstandv1.RideSummary  `json:"-"`
}

func load(t *testing.T, path string) rideFile {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var raw struct {
		Settings, Expected json.RawMessage
		Samples            []json.RawMessage
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		t.Fatal(err)
	}
	r := rideFile{Settings: &trackstandv1.RideSettings{}, Expected: &trackstandv1.RideSummary{}}
	if err := protojson.Unmarshal(raw.Settings, r.Settings); err != nil {
		t.Fatal(err)
	}
	if err := protojson.Unmarshal(raw.Expected, r.Expected); err != nil {
		t.Fatal(err)
	}
	for _, s := range raw.Samples {
		m := &trackstandv1.Sample{}
		if err := protojson.Unmarshal(s, m); err != nil {
			t.Fatal(err)
		}
		r.Samples = append(r.Samples, m)
	}
	return r
}

func near(a, b float64) bool {
	return a == b || math.Abs(a-b) <= 1e-6*math.Max(math.Abs(a), math.Abs(b))
}

func TestSummaryMatchesSharedRides(t *testing.T) {
	files, err := filepath.Glob("../../../testdata/rides/*.json")
	if err != nil || len(files) != 8 {
		t.Fatalf("want 8 shared rides, got %d (%v)", len(files), err)
	}
	for _, f := range files {
		t.Run(filepath.Base(f), func(t *testing.T) {
			r := load(t, f)
			got := summary.Compute(r.Samples, r.Settings)
			if got.MovingS > got.ElapsedS {
				t.Errorf("moving_s %d exceeds elapsed_s %d", got.MovingS, got.ElapsedS)
			}
			fields := got.ProtoReflect().Descriptor().Fields()
			for i := 0; i < fields.Len(); i++ {
				fd := fields.Get(i)
				g, w := got.ProtoReflect().Get(fd), r.Expected.ProtoReflect().Get(fd)
				switch {
				case fd.IsList():
					gl, wl := g.List(), w.List()
					if gl.Len() != wl.Len() {
						t.Errorf("%s: %d items, want %d", fd.Name(), gl.Len(), wl.Len())
						continue
					}
					for j := 0; j < gl.Len(); j++ {
						if gl.Get(j).Uint() != wl.Get(j).Uint() {
							t.Errorf("%s[%d] = %d, want %d", fd.Name(), j, gl.Get(j).Uint(), wl.Get(j).Uint())
						}
					}
				case fd.Kind() == protoreflect.FloatKind || fd.Kind() == protoreflect.DoubleKind:
					if !near(g.Float(), w.Float()) {
						t.Errorf("%s = %v, want %v", fd.Name(), g.Float(), w.Float())
					}
				default:
					if !g.Equal(w) {
						t.Errorf("%s = %v, want %v", fd.Name(), g, w)
					}
				}
			}
		})
	}
}

func s(t uint32, f func(*trackstandv1.Sample)) *trackstandv1.Sample {
	m := &trackstandv1.Sample{TMs: t}
	f(m)
	return m
}

func TestEmptyRide(t *testing.T) {
	got := summary.Compute(nil, &trackstandv1.RideSettings{ZoneFloors: []uint32{95, 114, 133, 152, 171}})
	if len(got.ZoneS) != 5 || got.ElapsedS != 0 || got.HasHr {
		t.Fatalf("%v", got)
	}
}

func TestAscentIgnoresNoiseUnderHysteresis(t *testing.T) {
	var in []*trackstandv1.Sample
	for i, a := range []float32{100, 102.9, 100, 102.9, 100, 102.9, 100} {
		in = append(in, s(uint32(i)*1000, func(m *trackstandv1.Sample) { m.Alt = proto.Float32(a) }))
	}
	got := summary.Compute(in, &trackstandv1.RideSettings{ZoneFloors: []uint32{95, 114, 133, 152, 171}})
	if got.AscentM != 0 || !got.HasAscent {
		t.Fatalf("ascent %v has %v", got.AscentM, got.HasAscent)
	}
}
