package service

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"slices"
	"time"

	"connectrpc.com/connect"
	"github.com/davcs86/homelab-tenant-kit/go/rpc"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/davcs86/trackstand/api/internal/store"
	"github.com/davcs86/trackstand/api/internal/track"
	apiv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

// A share token never reaches a log, an error or the database: only its SHA-256 is stored, and MintShare is not
// replay-marked, so its answer is never kept for a replay.

// randomID returns n random bytes, base64url without padding.
func randomID(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func tokenHash(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

func (s *Service) MintShare(ctx context.Context, req *connect.Request[apiv1.MintShareRequest]) (*connect.Response[apiv1.MintShareResponse], error) {
	token, err := randomID(32)
	if err != nil {
		return nil, s.internal(ctx, "mint share", err)
	}
	id, err := randomID(16)
	if err != nil {
		return nil, s.internal(ctx, "mint share", err)
	}
	now := time.Now()
	var expires time.Time
	err = s.writeTx(ctx, func(tx *sql.Tx) error {
		p, err := store.GetProfile(ctx, tx, userID(ctx))
		if err != nil {
			return err
		}
		expires = now.Add(time.Duration(p.GetPrivacy().GetLinkExpiryH()) * time.Hour)
		return store.MintShareTx(ctx, tx, userID(ctx), req.Msg.GetRide(),
			store.NewShare{ID: id, TokenHash: tokenHash(token), WithLocation: req.Msg.GetWithLocation(), ExpiresAt: expires}, now)
	})
	if err != nil {
		return nil, s.refusal(ctx, "mint share", err)
	}
	return connect.NewResponse(&apiv1.MintShareResponse{ShareId: id, Token: token,
		ExpiresAt: timestamppb.New(time.Unix(expires.Unix(), 0))}), nil
}

func (s *Service) RevokeShare(ctx context.Context, req *connect.Request[apiv1.RevokeShareRequest]) (*connect.Response[apiv1.RevokeShareResponse], error) {
	// Replay-marked: every write goes through tx, and nothing outside it may happen here, or a replay repeats it.
	res, err := rpc.ReplayTx(ctx, func(tx *sql.Tx) (*apiv1.RevokeShareResponse, error) {
		return &apiv1.RevokeShareResponse{}, store.RevokeShareTx(ctx, tx, userID(ctx), req.Msg.GetShareId(), time.Now())
	})
	if err != nil {
		return nil, s.refusal(ctx, "revoke share", err)
	}
	return connect.NewResponse(res), nil
}

func (s *Service) PublishLive(ctx context.Context, req *connect.Request[apiv1.PublishLiveRequest]) (*connect.Response[apiv1.PublishLiveResponse], error) {
	err := s.writeTx(ctx, func(tx *sql.Tx) error {
		return store.PublishLiveTx(ctx, tx, userID(ctx), req.Msg.GetRideId(), req.Msg.GetSnapshot(), time.Now())
	})
	if err != nil {
		return nil, s.refusal(ctx, "publish live", err)
	}
	return connect.NewResponse(&apiv1.PublishLiveResponse{}), nil
}

func (s *Service) EndLive(ctx context.Context, req *connect.Request[apiv1.EndLiveRequest]) (*connect.Response[apiv1.EndLiveResponse], error) {
	err := s.writeTx(ctx, func(tx *sql.Tx) error {
		return store.EndLiveTx(ctx, tx, userID(ctx), req.Msg.GetRideId(), time.Now())
	})
	if err != nil {
		return nil, s.refusal(ctx, "end live", err)
	}
	return connect.NewResponse(&apiv1.EndLiveResponse{}), nil
}

// GetSharedRide answers one not_found, the same for every token that is unknown, revoked, expired or ended. The
// snapshot never carries a position: with location, the rider's position is the track's last point, which trails
// them by the end distance (design § 9).
func (s *Service) GetSharedRide(ctx context.Context, req *connect.Request[apiv1.GetSharedRideRequest]) (*connect.Response[apiv1.GetSharedRideResponse], error) {
	tx, err := s.db.Reader().BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, s.internal(ctx, "get shared ride", err)
	}
	defer func() { _ = tx.Rollback() }()
	ride, err := store.SharedRideByTokenTx(ctx, tx, tokenHash(req.Msg.GetToken()), time.Now())
	if err != nil {
		return nil, s.refusal(ctx, "get shared ride", err)
	}
	res := &apiv1.GetSharedRideResponse{RiderName: ride.RiderName, Kind: ride.Kind, StartedAt: timestamppb.New(ride.StartedAt),
		Status: apiv1.RideStatus_RIDE_STATUS_RECORDING, WithLocation: ride.WithLocation}
	if ride.Finished {
		res.Status = apiv1.RideStatus_RIDE_STATUS_FINISHED
	}
	if ride.Snapshot != nil {
		res.Snapshot = proto.Clone(ride.Snapshot).(*apiv1.Snapshot)
		res.Snapshot.Lat, res.Snapshot.Lon = nil, nil
		res.SnapshotAt = timestamppb.New(ride.SnapshotAt)
	}
	if !ride.WithLocation {
		return connect.NewResponse(res), nil
	}
	points, err := s.sharedTrack(ctx, tx, ride)
	if err != nil {
		return nil, s.internal(ctx, "get shared ride", err)
	}
	// Read now, so a tightened setting applies to links already out.
	profile, err := store.GetProfile(ctx, tx, ride.OwnerID)
	if err != nil {
		return nil, s.internal(ctx, "get shared ride", err)
	}
	privacy := profile.GetPrivacy()
	for _, p := range track.Visible(points, float64(privacy.GetStartHideM()), float64(privacy.GetEndHideM()), ride.Finished) {
		res.Track = append(res.Track, &apiv1.TrackPoint{Lat: p.Lat, Lon: p.Lon, BreakBefore: p.BreakBefore})
	}
	return connect.NewResponse(res), nil
}

// sharedTrack returns the ride's downsampled fixes, cached until its next chunk, followed while it is live by the
// latest snapshot's position.
func (s *Service) sharedTrack(ctx context.Context, tx *sql.Tx, ride store.SharedRide) ([]track.Point, error) {
	count, last, err := store.ChunkVersion(ctx, tx, ride.RideID, ride.ChunkLimit)
	if err != nil {
		return nil, err
	}
	v := track.Version{Chunks: count, LastSeq: last}
	points, ok := s.tracks.Get(ride.RideID, v)
	if !ok {
		samples, err := store.RideSamples(ctx, tx, ride.RideID, ride.ChunkLimit)
		if err != nil {
			return nil, err
		}
		points = slices.Clip(track.Downsample(track.FromSamples(samples), maxTrackPoint))
		s.tracks.Put(ride.RideID, v, points)
	}
	if snap := ride.Snapshot; !ride.Finished && snap != nil && snap.Lat != nil && snap.Lon != nil {
		points = append(points, track.Point{Lat: snap.GetLat(), Lon: snap.GetLon()})
	}
	return points, nil
}
