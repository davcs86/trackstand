package ridecodec_test

import (
	"math"
	"testing"

	"buf.build/go/protovalidate"
	"google.golang.org/protobuf/proto"

	trackstandv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

func validate(t *testing.T, s *trackstandv1.Sample) error {
	t.Helper()
	return protovalidate.Validate(&trackstandv1.AppendRideChunkRequest{
		RideId:  "0123456789012345678901",
		Samples: []*trackstandv1.Sample{s},
	})
}

func TestNonFiniteSampleRefused(t *testing.T) {
	if err := validate(t, sample(1)); err != nil {
		t.Fatalf("a normal sample was refused: %v", err)
	}
	bad := map[string]*trackstandv1.Sample{
		"NaN speed":      {Speed: proto.Float32(float32(math.NaN()))},
		"Inf speed":      {Speed: proto.Float32(float32(math.Inf(1)))},
		"negative speed": {Speed: proto.Float32(-1)},
		"NaN alt":        {Alt: proto.Float32(float32(math.NaN()))},
		"NaN accuracy":   {Accuracy: proto.Float32(float32(math.NaN()))},
		"neg accuracy":   {Accuracy: proto.Float32(-0.5)},
		"NaN distance":   {Distance: proto.Float64(math.NaN())},
		"neg distance":   {Distance: proto.Float64(-1)},
		"NaN lat":        {Lat: proto.Float64(math.NaN())},
		"Inf lon":        {Lon: proto.Float64(math.Inf(-1))},
	}
	for name, s := range bad {
		if err := validate(t, s); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
}

func TestNonFiniteSnapshotRefused(t *testing.T) {
	for name, s := range map[string]*trackstandv1.Snapshot{
		"NaN speed":    {Speed: proto.Float32(float32(math.NaN()))},
		"Inf distance": {DistanceM: proto.Float64(math.Inf(1))},
		"NaN lat":      {Lat: proto.Float64(math.NaN())},
		"NaN lon":      {Lon: proto.Float64(math.NaN())},
	} {
		if err := protovalidate.Validate(s); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
	if err := protovalidate.Validate(&trackstandv1.Snapshot{Speed: proto.Float32(5)}); err != nil {
		t.Fatal(err)
	}
}
