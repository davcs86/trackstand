// Package ridecodec turns a chunk's samples into the stored payload and back, and hashes them.
package ridecodec

import (
	"crypto/sha256"
	"fmt"

	"github.com/klauspost/compress/zstd"
	"google.golang.org/protobuf/proto"

	trackstandv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

// maxDecoded bounds a decoded payload; a chunk is at most 60 samples.
const maxDecoded = 1 << 20

var (
	enc, _ = zstd.NewWriter(nil, zstd.WithEncoderConcurrency(1))
	dec, _ = zstd.NewReader(nil, zstd.WithDecoderConcurrency(1), zstd.WithDecoderMaxMemory(maxDecoded))
)

// marshal wraps samples in an AppendRideChunkRequest (samples only) so payload and hash share one wire form;
// Deterministic is stable only within a protobuf-go version, so never persist a hash across upgrades.
func marshal(samples []*trackstandv1.Sample) ([]byte, error) {
	return proto.MarshalOptions{Deterministic: true}.Marshal(&trackstandv1.AppendRideChunkRequest{Samples: samples})
}

// Encode returns the samples as protobuf, zstd-compressed.
func Encode(samples []*trackstandv1.Sample) ([]byte, error) {
	b, err := marshal(samples)
	if err != nil {
		return nil, fmt.Errorf("ridecodec: marshal: %w", err)
	}
	return enc.EncodeAll(b, nil), nil
}

// Decode is the inverse of Encode.
func Decode(payload []byte) ([]*trackstandv1.Sample, error) {
	b, err := dec.DecodeAll(payload, nil)
	if err != nil {
		return nil, fmt.Errorf("ridecodec: decompress: %w", err)
	}
	var req trackstandv1.AppendRideChunkRequest
	if err := proto.Unmarshal(b, &req); err != nil {
		return nil, fmt.Errorf("ridecodec: unmarshal: %w", err)
	}
	return req.Samples, nil
}

// Hash is the SHA-256 of the samples' deterministic protobuf marshal.
func Hash(samples []*trackstandv1.Sample) [32]byte {
	b, err := marshal(samples)
	if err != nil {
		panic(fmt.Sprintf("ridecodec: marshal samples: %v", err)) // only a nil-element or invalid UTF-8 can fail; samples hold neither
	}
	return sha256.Sum256(b)
}
