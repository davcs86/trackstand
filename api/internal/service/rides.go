package service

import (
	"context"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/davcs86/homelab-tenant-kit/go/principal"
	"github.com/davcs86/homelab-tenant-kit/go/rpc"

	"github.com/davcs86/trackstand/api/internal/store"
	"github.com/davcs86/trackstand/api/internal/track"
	apiv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

const (
	maxPageSize   = 50
	maxChartPoint = 600
	maxTrackPoint = 1000
)

// refusal maps the store's refusals to the names the client matches; another rider's ride is ride_not_found, and every
// link that cannot be shown is share_not_found.
func (s *Service) refusal(ctx context.Context, op string, err error) error {
	var refused *connect.Error
	switch {
	case errors.Is(err, store.ErrRideNotFound), errors.Is(err, store.ErrRideTaken):
		return rpc.Refuse(connect.CodeNotFound, "ride_not_found")
	case errors.Is(err, store.ErrChunkConflict):
		return rpc.Refuse(connect.CodeFailedPrecondition, "chunk_conflict")
	case errors.Is(err, store.ErrRideFinished):
		return rpc.Refuse(connect.CodeFailedPrecondition, "ride_finished")
	case errors.Is(err, store.ErrStaleProfile):
		return rpc.Refuse(connect.CodeFailedPrecondition, "stale_profile", rpc.WithField("base_updated_at"))
	case errors.Is(err, store.ErrMissingChunks):
		return rpc.Refuse(connect.CodeFailedPrecondition, "missing_chunks", rpc.WithField("chunk_count"))
	case errors.Is(err, store.ErrTooManyShares):
		return rpc.Refuse(connect.CodeFailedPrecondition, "too_many_shares")
	case errors.Is(err, store.ErrShareNotFound):
		return rpc.Refuse(connect.CodeNotFound, "share_not_found")
	case errors.Is(err, store.ErrNoLiveShare):
		return rpc.Refuse(connect.CodeNotFound, "no_live_share")
	case errors.As(err, &refused):
		return refused
	default:
		return s.internal(ctx, op, err)
	}
}

func userID(ctx context.Context) string { return principal.FromContext(ctx).UserID }

func (s *Service) CreateRide(ctx context.Context, req *connect.Request[apiv1.CreateRideRequest]) (*connect.Response[apiv1.CreateRideResponse], error) {
	// Replay-marked: every write goes through tx, and nothing outside it may happen here, or a replay repeats it.
	res, err := rpc.ReplayTx(ctx, func(tx *sql.Tx) (*apiv1.CreateRideResponse, error) {
		return &apiv1.CreateRideResponse{}, store.CreateRideTx(ctx, tx, userID(ctx), req.Msg)
	})
	if err != nil {
		return nil, s.refusal(ctx, "create ride", err)
	}
	return connect.NewResponse(res), nil
}

func (s *Service) AppendRideChunk(ctx context.Context, req *connect.Request[apiv1.AppendRideChunkRequest]) (*connect.Response[apiv1.AppendRideChunkResponse], error) {
	// Replay-marked: every write goes through tx, and nothing outside it may happen here, or a replay repeats it.
	res, err := rpc.ReplayTx(ctx, func(tx *sql.Tx) (*apiv1.AppendRideChunkResponse, error) {
		m := req.Msg
		return &apiv1.AppendRideChunkResponse{}, store.AppendChunkTx(ctx, tx, userID(ctx), m.GetRideId(), m.GetSeq(), m.GetSamples())
	})
	if err != nil {
		return nil, s.refusal(ctx, "append ride chunk", err)
	}
	return connect.NewResponse(res), nil
}

func (s *Service) FinishRide(ctx context.Context, req *connect.Request[apiv1.FinishRideRequest]) (*connect.Response[apiv1.FinishRideResponse], error) {
	// Replay-marked: every write goes through tx, and nothing outside it may happen here, or a replay repeats it.
	res, err := rpc.ReplayTx(ctx, func(tx *sql.Tx) (*apiv1.FinishRideResponse, error) {
		m := req.Msg
		_, err := store.FinishRideTx(ctx, tx, userID(ctx), m.GetRideId(), m.GetChunkCount(), m.GetEndedAt().AsTime(), time.Now())
		return &apiv1.FinishRideResponse{}, err
	})
	if err != nil {
		return nil, s.refusal(ctx, "finish ride", err)
	}
	return connect.NewResponse(res), nil
}

func (s *Service) ListRides(ctx context.Context, req *connect.Request[apiv1.ListRidesRequest]) (*connect.Response[apiv1.ListRidesResponse], error) {
	after, err := decodePageToken(req.Msg.GetPageToken())
	if err != nil {
		return nil, rpc.Refuse(connect.CodeInvalidArgument, "page_token_invalid", rpc.WithField("page_token"))
	}
	size := int(req.Msg.GetPageSize())
	if size == 0 {
		size = maxPageSize
	}
	rides, next, err := store.ListRides(ctx, s.db.Reader(), userID(ctx), size, after)
	if err != nil {
		return nil, s.internal(ctx, "list rides", err)
	}
	return connect.NewResponse(&apiv1.ListRidesResponse{Rides: rides, NextPageToken: encodePageToken(next)}), nil
}

// The page token is opaque to clients: base64url of "<started_at>.<id>".
func encodePageToken(c *store.RideCursor) string {
	if c == nil {
		return ""
	}
	return base64.RawURLEncoding.EncodeToString([]byte(strconv.FormatInt(c.StartedAt, 10) + "." + c.ID))
}

func decodePageToken(token string) (*store.RideCursor, error) {
	if token == "" {
		return nil, nil
	}
	b, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		return nil, err
	}
	started, id, ok := strings.Cut(string(b), ".")
	if !ok || id == "" {
		return nil, errors.New("page token: no id")
	}
	sec, err := strconv.ParseInt(started, 10, 64)
	if err != nil {
		return nil, err
	}
	return &store.RideCursor{StartedAt: sec, ID: id}, nil
}

// GetRideTotals sums finished rides by their start: weeks are ISO weeks and months calendar months, both in UTC,
// since the design names no time zone. Periods come newest first.
func (s *Service) GetRideTotals(ctx context.Context, _ *connect.Request[apiv1.GetRideTotalsRequest]) (*connect.Response[apiv1.GetRideTotalsResponse], error) {
	rides, err := store.FinishedRides(ctx, s.db.Reader(), userID(ctx))
	if err != nil {
		return nil, s.internal(ctx, "ride totals", err)
	}
	res := &apiv1.GetRideTotalsResponse{}
	add := func(list *[]*apiv1.RideTotal, period string, r store.FinishedRide) {
		// rides come newest first, so the rides of one period are adjacent.
		if n := len(*list); n == 0 || (*list)[n-1].Period != period {
			*list = append(*list, &apiv1.RideTotal{Period: period})
		}
		t := (*list)[len(*list)-1]
		t.RideCount++
		t.DistanceM += r.DistanceM
		t.MovingS += r.MovingS
		t.ElapsedS += r.ElapsedS
	}
	for _, r := range rides {
		year, week := r.StartedAt.ISOWeek()
		add(&res.Weeks, fmt.Sprintf("%04d-W%02d", year, week), r)
		add(&res.Months, r.StartedAt.Format("2006-01"), r)
	}
	return connect.NewResponse(res), nil
}

func (s *Service) GetRide(ctx context.Context, req *connect.Request[apiv1.GetRideRequest]) (*connect.Response[apiv1.GetRideResponse], error) {
	tx, err := s.db.Reader().BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, s.internal(ctx, "get ride", err)
	}
	defer func() { _ = tx.Rollback() }()
	row, samples, err := store.GetRideTx(ctx, tx, userID(ctx), req.Msg.GetRideId())
	if err != nil {
		return nil, s.refusal(ctx, "get ride", err)
	}
	res := &apiv1.GetRideResponse{Ride: row.Ride, Settings: row.Settings}
	var fixes []*apiv1.Sample
	for _, smp := range samples {
		if smp.Lat != nil && smp.Lon != nil && (smp.Accuracy == nil || smp.GetAccuracy() <= track.MaxAccuracyM) {
			fixes = append(fixes, smp)
		}
	}
	for _, smp := range track.Downsample(samples, maxChartPoint) {
		res.Chart = append(res.Chart, &apiv1.ChartPoint{TS: smp.GetTMs() / 1000, Speed: smp.Speed, Hr: smp.Hr, Cadence: smp.Cadence, Power: smp.Power})
	}
	for _, f := range track.Downsample(fixes, maxTrackPoint) {
		res.Track = append(res.Track, &apiv1.TrackPoint{Lat: f.GetLat(), Lon: f.GetLon()})
	}
	return connect.NewResponse(res), nil
}

func (s *Service) RenameRide(ctx context.Context, req *connect.Request[apiv1.RenameRideRequest]) (*connect.Response[apiv1.RenameRideResponse], error) {
	err := s.writeTx(ctx, func(tx *sql.Tx) error {
		return store.RenameRideTx(ctx, tx, userID(ctx), req.Msg.GetRideId(), req.Msg.GetName())
	})
	if err != nil {
		return nil, s.refusal(ctx, "rename ride", err)
	}
	return connect.NewResponse(&apiv1.RenameRideResponse{}), nil
}

func (s *Service) DeleteRide(ctx context.Context, req *connect.Request[apiv1.DeleteRideRequest]) (*connect.Response[apiv1.DeleteRideResponse], error) {
	err := s.writeTx(ctx, func(tx *sql.Tx) error {
		return store.DeleteRideTx(ctx, tx, userID(ctx), req.Msg.GetRideId())
	})
	if err != nil {
		return nil, s.refusal(ctx, "delete ride", err)
	}
	return connect.NewResponse(&apiv1.DeleteRideResponse{}), nil
}

// writeTx runs fn in a transaction on the writer and commits it when fn succeeds.
func (s *Service) writeTx(ctx context.Context, fn func(tx *sql.Tx) error) error {
	tx, err := s.db.Writer().BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}
