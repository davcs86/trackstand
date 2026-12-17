// Package store holds the service's queries, written for SQLite. A function named ...Tx runs in the caller's
// transaction; every function takes the caller's user id and treats another user's ride as absent.
package store

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/davcs86/trackstand/api/internal/ridecodec"
	"github.com/davcs86/trackstand/api/internal/summary"
	trackstandv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

var (
	// ErrRideNotFound: no ride with that id belongs to the caller (it may belong to another user).
	ErrRideNotFound = errors.New("store: ride not found")
	// ErrRideTaken: CreateRideTx's id is another user's ride.
	ErrRideTaken = errors.New("store: ride id taken by another user")
	// ErrChunkConflict: the (ride, seq) is stored with other samples.
	ErrChunkConflict = errors.New("store: chunk stored with other content")
	// ErrMissingChunks: a seq below FinishRideTx's chunk count is absent.
	ErrMissingChunks = errors.New("store: chunks missing")
	// ErrRideFinished: the ride is finished and the call would change it.
	ErrRideFinished = errors.New("store: ride finished")
)

const (
	kindStatic      = "static"
	kindRoute       = "route"
	statusRecording = "recording"
	statusFinished  = "finished"
)

var marshal = proto.MarshalOptions{Deterministic: true}

// Querier is a *sql.DB or a *sql.Tx.
type Querier interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// CreateRideTx adds the caller's ride. A ride the caller already has is left as stored and succeeds.
func CreateRideTx(ctx context.Context, tx *sql.Tx, userID string, r *trackstandv1.CreateRideRequest) error {
	settings, err := marshal.Marshal(r.GetSettings())
	if err != nil {
		return fmt.Errorf("store: create ride: %w", err)
	}
	kind := kindStatic
	if r.GetKind() == trackstandv1.RideKind_RIDE_KIND_ROUTE {
		kind = kindRoute
	}
	res, err := tx.ExecContext(ctx, `INSERT INTO rides (id, user_id, kind, name, started_at, status, settings, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
		r.GetId(), userID, kind, r.GetName(), r.GetStartedAt().AsTime().Unix(), statusRecording, settings, time.Now().Unix())
	if err != nil {
		return fmt.Errorf("store: create ride: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil {
		return fmt.Errorf("store: create ride: %w", err)
	} else if n == 1 {
		return nil
	}
	var owner string
	if err := tx.QueryRowContext(ctx, `SELECT user_id FROM rides WHERE id = ?`, r.GetId()).Scan(&owner); err != nil {
		return fmt.Errorf("store: create ride: %w", err)
	}
	if owner != userID {
		return ErrRideTaken
	}
	return nil
}

// ownedRide is what the write functions need of the caller's ride.
type ownedRide struct {
	settings   *trackstandv1.RideSettings
	finished   bool
	chunkCount uint32
	summary    []byte
}

// ownRide returns the caller's ride, or ErrRideNotFound.
func ownRide(ctx context.Context, q Querier, userID, rideID string) (ownedRide, error) {
	var owner, status string
	var b, sum []byte
	var chunkCount sql.NullInt64
	err := q.QueryRowContext(ctx, `SELECT user_id, settings, status, chunk_count, summary FROM rides WHERE id = ?`, rideID).
		Scan(&owner, &b, &status, &chunkCount, &sum)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && owner != userID) {
		return ownedRide{}, ErrRideNotFound
	}
	if err != nil {
		return ownedRide{}, err
	}
	r := ownedRide{settings: &trackstandv1.RideSettings{}, finished: status == statusFinished,
		chunkCount: uint32(chunkCount.Int64), summary: sum}
	if err := proto.Unmarshal(b, r.settings); err != nil {
		return ownedRide{}, err
	}
	return r, nil
}

// AppendChunkTx stores one chunk of the caller's ride. A (ride, seq) already stored with the same samples succeeds;
// a finished ride takes nothing else (ErrRideFinished).
func AppendChunkTx(ctx context.Context, tx *sql.Tx, userID, rideID string, seq uint32, samples []*trackstandv1.Sample) error {
	ride, err := ownRide(ctx, tx, userID, rideID)
	if err != nil {
		return fmt.Errorf("store: append chunk: %w", err)
	}
	hash := ridecodec.Hash(samples)
	if !ride.finished {
		payload, err := ridecodec.Encode(samples)
		if err != nil {
			return fmt.Errorf("store: append chunk: %w", err)
		}
		res, err := tx.ExecContext(ctx, `INSERT INTO ride_chunks (ride_id, seq, first_t, last_t, sample_count, payload, content_hash)
			VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (ride_id, seq) DO NOTHING`,
			rideID, seq, samples[0].GetTMs(), samples[len(samples)-1].GetTMs(), len(samples), payload, hash[:])
		if err != nil {
			return fmt.Errorf("store: append chunk: %w", err)
		}
		if n, err := res.RowsAffected(); err != nil {
			return fmt.Errorf("store: append chunk: %w", err)
		} else if n == 1 {
			return nil
		}
	}
	var storedHash, storedPayload []byte
	err = tx.QueryRowContext(ctx, `SELECT content_hash, payload FROM ride_chunks WHERE ride_id = ? AND seq = ?`,
		rideID, seq).Scan(&storedHash, &storedPayload)
	if errors.Is(err, sql.ErrNoRows) && ride.finished {
		return ErrRideFinished
	}
	if err != nil {
		return fmt.Errorf("store: append chunk: %w", err)
	}
	if bytes.Equal(storedHash, hash[:]) {
		return nil
	}
	// A hash written by another encoding must not strand the ride on the phone: compare the samples themselves.
	stored, err := ridecodec.Decode(storedPayload)
	if err != nil {
		return fmt.Errorf("store: append chunk: %w", err)
	}
	if proto.Equal(&trackstandv1.AppendRideChunkRequest{Samples: stored}, &trackstandv1.AppendRideChunkRequest{Samples: samples}) {
		return nil
	}
	if ride.finished {
		return ErrRideFinished
	}
	return ErrChunkConflict
}

// FinishRideTx finishes the caller's ride: its summary is computed from chunks 0..chunkCount-1 under the ride's
// stored settings. finish_known_at keeps an earlier value (EndLive may have set it). Finishing a finished ride with
// its stored chunk count changes nothing and returns the stored summary; another count is ErrRideFinished. Finishing
// forgets the live snapshot's position.
func FinishRideTx(ctx context.Context, tx *sql.Tx, userID, rideID string, chunkCount uint32, endedAt, now time.Time) (*trackstandv1.RideSummary, error) {
	ride, err := ownRide(ctx, tx, userID, rideID)
	if err != nil {
		return nil, fmt.Errorf("store: finish ride: %w", err)
	}
	if ride.finished {
		if chunkCount != ride.chunkCount {
			return nil, ErrRideFinished
		}
		stored := &trackstandv1.RideSummary{}
		if err := proto.Unmarshal(ride.summary, stored); err != nil {
			return nil, fmt.Errorf("store: finish ride: %w", err)
		}
		return stored, nil
	}
	var present uint32
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM ride_chunks WHERE ride_id = ? AND seq < ?`,
		rideID, chunkCount).Scan(&present); err != nil {
		return nil, fmt.Errorf("store: finish ride: %w", err)
	}
	if present != chunkCount {
		return nil, ErrMissingChunks
	}
	samples, err := loadSamples(ctx, tx, rideID, chunkCount)
	if err != nil {
		return nil, fmt.Errorf("store: finish ride: %w", err)
	}
	sum := summary.Compute(samples, ride.settings)
	b, err := marshal.Marshal(sum)
	if err != nil {
		return nil, fmt.Errorf("store: finish ride: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `UPDATE rides SET status = ?, ended_at = ?, chunk_count = ?,
		finish_known_at = COALESCE(finish_known_at, ?), distance_m = ?, elapsed_s = ?, moving_s = ?, summary = ?
		WHERE id = ?`,
		statusFinished, endedAt.Unix(), chunkCount, now.Unix(), sum.GetDistanceM(), sum.GetElapsedS(), sum.GetMovingS(), b,
		rideID); err != nil {
		return nil, fmt.Errorf("store: finish ride: %w", err)
	}
	if err := forgetLivePosition(ctx, tx, rideID); err != nil {
		return nil, err
	}
	return sum, nil
}

// loadSamples decodes the ride's chunks with seq below limit, in order.
func loadSamples(ctx context.Context, q Querier, rideID string, limit uint32) ([]*trackstandv1.Sample, error) {
	rows, err := q.QueryContext(ctx, `SELECT payload FROM ride_chunks WHERE ride_id = ? AND seq < ? ORDER BY seq`, rideID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*trackstandv1.Sample
	for rows.Next() {
		var payload []byte
		if err := rows.Scan(&payload); err != nil {
			return nil, err
		}
		samples, err := ridecodec.Decode(payload)
		if err != nil {
			return nil, err
		}
		out = append(out, samples...)
	}
	return out, rows.Err()
}

// RideRow is one ride as stored, without its chunks.
type RideRow struct {
	Ride       *trackstandv1.Ride
	Settings   *trackstandv1.RideSettings
	ChunkCount *uint32
}

const rideColumns = `id, kind, name, started_at, ended_at, status, settings, chunk_count, summary`

func scanRide(scan func(...any) error) (RideRow, error) {
	var id, kind, name, status string
	var started int64
	var ended, chunkCount sql.NullInt64
	var settings, sum []byte
	if err := scan(&id, &kind, &name, &started, &ended, &status, &settings, &chunkCount, &sum); err != nil {
		return RideRow{}, err
	}
	r := &trackstandv1.Ride{Id: id, Name: name, StartedAt: timestamppb.New(time.Unix(started, 0)),
		Kind: trackstandv1.RideKind_RIDE_KIND_STATIC, Status: trackstandv1.RideStatus_RIDE_STATUS_RECORDING}
	if kind == kindRoute {
		r.Kind = trackstandv1.RideKind_RIDE_KIND_ROUTE
	}
	if status == statusFinished {
		r.Status = trackstandv1.RideStatus_RIDE_STATUS_FINISHED
	}
	if ended.Valid {
		r.EndedAt = timestamppb.New(time.Unix(ended.Int64, 0))
	}
	if sum != nil {
		r.Summary = &trackstandv1.RideSummary{}
		if err := proto.Unmarshal(sum, r.Summary); err != nil {
			return RideRow{}, err
		}
	}
	row := RideRow{Ride: r, Settings: &trackstandv1.RideSettings{}}
	if err := proto.Unmarshal(settings, row.Settings); err != nil {
		return RideRow{}, err
	}
	if chunkCount.Valid {
		n := uint32(chunkCount.Int64)
		row.ChunkCount = &n
	}
	return row, nil
}

// RideCursor is where a page of ListRides ends: the last ride's started_at and id.
type RideCursor struct {
	StartedAt int64
	ID        string
}

// ListRides returns up to limit of the caller's rides after cursor (nil: from the newest), ordered started_at
// descending then id ascending, and the cursor of the next page, nil when there is none.
func ListRides(ctx context.Context, q Querier, userID string, limit int, after *RideCursor) ([]*trackstandv1.Ride, *RideCursor, error) {
	query := `SELECT ` + rideColumns + ` FROM rides WHERE user_id = ?`
	args := []any{userID}
	if after != nil {
		query += ` AND (started_at < ? OR (started_at = ? AND id > ?))`
		args = append(args, after.StartedAt, after.StartedAt, after.ID)
	}
	query += ` ORDER BY started_at DESC, id ASC LIMIT ?`
	args = append(args, limit+1)
	rows, err := q.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, nil, fmt.Errorf("store: list rides: %w", err)
	}
	defer rows.Close()
	var out []*trackstandv1.Ride
	for rows.Next() {
		row, err := scanRide(rows.Scan)
		if err != nil {
			return nil, nil, fmt.Errorf("store: list rides: %w", err)
		}
		out = append(out, row.Ride)
	}
	if err := rows.Err(); err != nil {
		return nil, nil, fmt.Errorf("store: list rides: %w", err)
	}
	if len(out) <= limit {
		return out, nil, nil
	}
	out = out[:limit]
	last := out[limit-1]
	return out, &RideCursor{StartedAt: last.GetStartedAt().GetSeconds(), ID: last.GetId()}, nil
}

// FinishedRide is what the totals sum of one finished ride.
type FinishedRide struct {
	StartedAt time.Time
	DistanceM float64
	MovingS   uint32
	ElapsedS  uint32
}

// FinishedRides returns the figures of every finished ride of the caller's, newest first.
func FinishedRides(ctx context.Context, q Querier, userID string) ([]FinishedRide, error) {
	rows, err := q.QueryContext(ctx, `SELECT started_at, COALESCE(distance_m, 0), COALESCE(moving_s, 0), COALESCE(elapsed_s, 0)
		FROM rides WHERE user_id = ? AND status = ? ORDER BY started_at DESC, id ASC`, userID, statusFinished)
	if err != nil {
		return nil, fmt.Errorf("store: finished rides: %w", err)
	}
	defer rows.Close()
	var out []FinishedRide
	for rows.Next() {
		var started int64
		var f FinishedRide
		if err := rows.Scan(&started, &f.DistanceM, &f.MovingS, &f.ElapsedS); err != nil {
			return nil, fmt.Errorf("store: finished rides: %w", err)
		}
		f.StartedAt = time.Unix(started, 0).UTC()
		out = append(out, f)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("store: finished rides: %w", err)
	}
	return out, nil
}

// GetRideTx returns the caller's ride and its samples: chunks below chunk_count once finished, every chunk before.
// tx gives one snapshot of the ride and its chunks.
func GetRideTx(ctx context.Context, tx *sql.Tx, userID, rideID string) (RideRow, []*trackstandv1.Sample, error) {
	var owner string
	row, err := scanRide(func(dest ...any) error {
		return tx.QueryRowContext(ctx, `SELECT user_id, `+rideColumns+` FROM rides WHERE id = ?`, rideID).
			Scan(append([]any{&owner}, dest...)...)
	})
	if errors.Is(err, sql.ErrNoRows) || (err == nil && owner != userID) {
		return RideRow{}, nil, ErrRideNotFound
	}
	if err != nil {
		return RideRow{}, nil, fmt.Errorf("store: get ride: %w", err)
	}
	limit := uint32(1<<32 - 1)
	if row.ChunkCount != nil {
		limit = *row.ChunkCount
	}
	samples, err := loadSamples(ctx, tx, rideID, limit)
	if err != nil {
		return RideRow{}, nil, fmt.Errorf("store: get ride: %w", err)
	}
	return row, samples, nil
}

// RenameRideTx sets the name of the caller's ride.
func RenameRideTx(ctx context.Context, tx *sql.Tx, userID, rideID, name string) error {
	res, err := tx.ExecContext(ctx, `UPDATE rides SET name = ? WHERE id = ? AND user_id = ?`, name, rideID, userID)
	return affectedOne("rename ride", res, err)
}

// DeleteRideTx deletes the caller's ride; its chunks, shares and live snapshot go with it (ON DELETE CASCADE).
func DeleteRideTx(ctx context.Context, tx *sql.Tx, userID, rideID string) error {
	res, err := tx.ExecContext(ctx, `DELETE FROM rides WHERE id = ? AND user_id = ?`, rideID, userID)
	return affectedOne("delete ride", res, err)
}

func affectedOne(op string, res sql.Result, err error) error {
	if err != nil {
		return fmt.Errorf("store: %s: %w", op, err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("store: %s: %w", op, err)
	}
	if n == 0 {
		return ErrRideNotFound
	}
	return nil
}
