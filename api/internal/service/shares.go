package service

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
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

func (s *Service) ListShares(ctx context.Context, req *connect.Request[apiv1.ListSharesRequest]) (*connect.Response[apiv1.ListSharesResponse], error) {
	shares, err := store.LiveShares(ctx, s.db.Reader(), userID(ctx), req.Msg.GetRideId(), time.Now())
	if err != nil {
		return nil, s.internal(ctx, "list shares", err)
	}
	res := &apiv1.ListSharesResponse{}
	for _, l := range shares {
		res.Shares = append(res.Shares, &apiv1.Share{ShareId: l.ID, WithLocation: l.WithLocation,
			CreatedAt: timestamppb.New(l.CreatedAt), ExpiresAt: timestamppb.New(l.ExpiresAt)})
	}
	return connect.NewResponse(res), nil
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
// them by the end distance or more. Nor does it carry the whole distance then, which tells how long the hidden part is:
// it has the length of the line drawn, and none without a line (design § 9).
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
		res.FinishedAt = timestamppb.New(ride.FinishedAt)
	}
	if ride.Snapshot != nil {
		res.Snapshot = proto.Clone(ride.Snapshot).(*apiv1.Snapshot)
		res.Snapshot.Lat, res.Snapshot.Lon, res.Snapshot.Accuracy, res.Snapshot.PositionTMs = nil, nil, nil, nil
		res.SnapshotAt = timestamppb.New(ride.SnapshotAt)
	}
	if !ride.WithLocation {
		return connect.NewResponse(res), nil
	}
	// Read now, so a tightened setting applies to links already out.
	profile, err := store.GetProfile(ctx, tx, ride.OwnerID)
	if err != nil {
		return nil, s.internal(ctx, "get shared ride", err)
	}
	shared, err := s.sharedTrack(ctx, tx, ride, profile.GetPrivacy())
	if err != nil {
		return nil, s.internal(ctx, "get shared ride", err)
	}
	for _, p := range shared.Points {
		res.Track = append(res.Track, &apiv1.TrackPoint{Lat: p.Lat, Lon: p.Lon, BreakBefore: p.BreakBefore})
	}
	if len(res.Track) == 0 {
		switch {
		case shared.NoFix && ride.Complete:
			res.NoTrackReason = apiv1.NoTrackReason_NO_TRACK_REASON_NO_FIX
		case shared.NoFix:
			res.NoTrackReason = apiv1.NoTrackReason_NO_TRACK_REASON_NO_POSITION_YET
		case ride.Complete:
			res.NoTrackReason = apiv1.NoTrackReason_NO_TRACK_REASON_HIDDEN
		default:
			res.NoTrackReason = apiv1.NoTrackReason_NO_TRACK_REASON_NOT_YET
		}
	}
	if res.Snapshot != nil {
		res.Snapshot.DistanceM = nil
		if shared.LengthM > 0 {
			res.Snapshot.DistanceM = proto.Float64(shared.LengthM)
		}
	}
	return connect.NewResponse(res), nil
}

// sharedTrack returns the visible track of the ride's chunks from seq 0 up to the first one missing (a later chunk
// could move the start or the end), followed until the ride is complete by the latest snapshot's position unless that is
// older than those chunks; without an accurate one there is no track, as the end may be on the phone. It is cached
// until any of those, or the privacy distances, change.
func (s *Service) sharedTrack(ctx context.Context, tx *sql.Tx, ride store.SharedRide, privacy *apiv1.Privacy) (track.Shared, error) {
	n, lastT, err := store.ContiguousChunks(ctx, tx, ride.RideID, ride.ChunkLimit)
	if err != nil || n == 0 {
		return track.Shared{NoFix: true}, err
	}
	key := track.Key{Chunks: n, StartHideM: float64(privacy.GetStartHideM()), EndHideM: float64(privacy.GetEndHideM()),
		Finished: ride.Finished}
	if !ride.Complete {
		p, ok := track.FromSnapshot(ride.Snapshot)
		if !ok {
			return track.Shared{NoFix: true}, nil
		}
		// Not older by its time: a phone's ride time never falls, but stands while a clock that was set back catches up.
		if p.T >= lastT {
			p.Tied = p.T == lastT
			key.Snapshot = p
		}
	}
	if shared, ok := s.tracks.Get(ride.RideID, key); ok {
		return shared, nil
	}
	samples, err := store.RideSamples(ctx, tx, ride.RideID, n)
	if err != nil {
		return track.Shared{}, err
	}
	points := track.FromSamples(samples)
	if key.Snapshot != (track.Point{}) {
		points = append(points, key.Snapshot)
	}
	shared := track.Share(points, key.StartHideM, key.EndHideM, key.Finished, maxTrackPoint)
	s.tracks.Put(ride.RideID, key, shared)
	return shared, nil
}
