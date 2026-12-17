package ridecodec_test

import (
	"encoding/hex"
	"math"
	"testing"

	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	"github.com/davcs86/trackstand/api/internal/ridecodec"
	trackstandv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

func sample(i int) *trackstandv1.Sample {
	return &trackstandv1.Sample{
		TMs:      uint32(i) * 1000,
		Lat:      proto.Float64(4.7 + float64(i)*1e-4),
		Lon:      proto.Float64(-74.05),
		Alt:      proto.Float32(2550.5),
		Accuracy: proto.Float32(4),
		Speed:    proto.Float32(7.25),
		Distance: proto.Float64(float64(i) * 7.25),
		Hr:       proto.Uint32(140),
		Cadence:  proto.Uint32(88),
		Power:    proto.Uint32(210),
		Gap:      i%7 == 0,
	}
}

func samples(n int) []*trackstandv1.Sample {
	out := make([]*trackstandv1.Sample, n)
	for i := range out {
		out[i] = sample(i)
	}
	return out
}

func TestEncodeDecodeRoundTrip(t *testing.T) {
	in := samples(60)
	b, err := ridecodec.Encode(in)
	if err != nil {
		t.Fatal(err)
	}
	out, err := ridecodec.Decode(b)
	if err != nil {
		t.Fatal(err)
	}
	if len(out) != len(in) {
		t.Fatalf("got %d samples, want %d", len(out), len(in))
	}
	for i := range in {
		if !proto.Equal(in[i], out[i]) {
			t.Fatalf("sample %d differs: %v vs %v", i, in[i], out[i])
		}
	}
}

func TestRoundTripKeepsAbsentFieldsAbsent(t *testing.T) {
	in := []*trackstandv1.Sample{{TMs: 5}, {TMs: 6, Hr: proto.Uint32(0)}}
	b, _ := ridecodec.Encode(in)
	out, err := ridecodec.Decode(b)
	if err != nil {
		t.Fatal(err)
	}
	if out[0].Hr != nil || out[1].Hr == nil {
		t.Fatalf("presence lost: %v %v", out[0], out[1])
	}
}

func TestEmptyList(t *testing.T) {
	b, err := ridecodec.Encode(nil)
	if err != nil {
		t.Fatal(err)
	}
	out, err := ridecodec.Decode(b)
	if err != nil || len(out) != 0 {
		t.Fatalf("got %v, %v", out, err)
	}
}

func TestDecodeRejectsGarbage(t *testing.T) {
	if _, err := ridecodec.Decode([]byte("not a chunk")); err == nil {
		t.Fatal("garbage decoded")
	}
}

func TestHashStable(t *testing.T) {
	a, b := samples(60), samples(60)
	ea, _ := ridecodec.Encode(a)
	eb, _ := ridecodec.Encode(b)
	if string(ea) != string(eb) {
		t.Fatal("two encodes of the same samples differ")
	}
	if ridecodec.Hash(a) != ridecodec.Hash(b) {
		t.Fatal("same samples, different hash")
	}
	b[59].Hr = proto.Uint32(141)
	if ridecodec.Hash(a) == ridecodec.Hash(b) {
		t.Fatal("different samples, same hash")
	}
}

// The outbox entry is the protobuf JSON of the request; a full chunk at the widest values must fit its 48 000 bytes.
func TestFullChunkUnder48000BytesAsJSON(t *testing.T) {
	in := make([]*trackstandv1.Sample, 60)
	for i := range in {
		in[i] = &trackstandv1.Sample{
			TMs:      math.MaxUint32,
			Lat:      proto.Float64(-89.123456789012345),
			Lon:      proto.Float64(-179.123456789012345),
			Alt:      proto.Float32(-8848.123456),
			Accuracy: proto.Float32(65535.123456),
			Speed:    proto.Float32(123.456789),
			Distance: proto.Float64(123456789.123456789),
			Hr:       proto.Uint32(math.MaxUint32),
			Cadence:  proto.Uint32(math.MaxUint32),
			Power:    proto.Uint32(math.MaxUint32),
			Gap:      true,
		}
	}
	req := &trackstandv1.AppendRideChunkRequest{
		RideId:  "0123456789012345678901234567890123456789012345678901234567890123",
		Seq:     math.MaxUint32,
		Samples: in,
	}
	b, err := protojson.Marshal(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("full chunk as protojson: %d bytes", len(b))
	if len(b) >= 48000 {
		t.Fatalf("%d bytes, limit 48000", len(b))
	}
}

// goldenSamples has optional fields both present and absent, a zero that is present, and a gap.
func goldenSamples() []*trackstandv1.Sample {
	return []*trackstandv1.Sample{
		{TMs: 0},
		{TMs: 1000, Lat: proto.Float64(4.7), Lon: proto.Float64(-74.05), Alt: proto.Float32(2550.5), Accuracy: proto.Float32(4)},
		{TMs: 2000, Speed: proto.Float32(7.25), Distance: proto.Float64(7.25), Hr: proto.Uint32(0), Cadence: proto.Uint32(88)},
		{TMs: 62000, Power: proto.Uint32(210), Gap: true},
	}
}

// TestHashGolden guards the stored content_hash: changing the encoder's output invalidates stored hashes.
func TestHashGolden(t *testing.T) {
	const want = "57145e79c910e9866d87f6251f85033a4fab5506ab7cd618d4daa74fcdedbb36"
	h := ridecodec.Hash(goldenSamples())
	if got := hex.EncodeToString(h[:]); got != want {
		t.Fatalf("hash = %s, want %s", got, want)
	}
}
