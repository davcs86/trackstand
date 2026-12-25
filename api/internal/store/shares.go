package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"google.golang.org/protobuf/proto"

	"github.com/davcs86/trackstand/api/internal/track"
	trackstandv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

var (
	// ErrTooManyShares: the ride already has MaxLiveShares live links.
	ErrTooManyShares = errors.New("store: too many live links")
	// ErrShareNotFound: no link with that id belongs to the caller; for a token, no link that is still live.
	ErrShareNotFound = errors.New("store: share not found")
	// ErrNoLiveShare: the caller's ride has no live link, or the server knows it finished.
	ErrNoLiveShare = errors.New("store: no live link")
)

const (
	// MaxLiveShares is how many unrevoked, unexpired links a ride may have.
	MaxLiveShares = 5
	// ShareGrace is how long a link outlives the server learning its ride finished.
	ShareGrace = 15 * time.Minute
)

// NewShare is a link to store; TokenHash is the SHA-256 of the token, which is never stored.
type NewShare struct {
	ID           string
	TokenHash    []byte
	WithLocation bool
	ExpiresAt    time.Time
}

// MintShareTx creates the caller's ride as CreateRideTx does when absent, then stores s for it. A finished ride
// (FinishRide or EndLive) is ErrRideFinished; a ride with MaxLiveShares live links is ErrTooManyShares. The first live
// link with location forgets the position that an earlier one left.
func MintShareTx(ctx context.Context, tx *sql.Tx, userID string, ride *trackstandv1.CreateRideRequest, s NewShare, now time.Time) error {
	if err := CreateRideTx(ctx, tx, userID, ride); err != nil {
		return err
	}
	rideID := ride.GetId()
	var status string
	var known sql.NullInt64
	if err := tx.QueryRowContext(ctx, `SELECT status, finish_known_at FROM rides WHERE id = ?`, rideID).Scan(&status, &known); err != nil {
		return fmt.Errorf("store: mint share: %w", err)
	}
	if status == statusFinished || known.Valid {
		return ErrRideFinished
	}
	var live, located int
	if err := tx.QueryRowContext(ctx, `SELECT count(*), COALESCE(sum(with_location), 0) FROM shares
		WHERE ride_id = ? AND revoked_at IS NULL AND expires_at > ?`, rideID, now.Unix()).Scan(&live, &located); err != nil {
		return fmt.Errorf("store: mint share: %w", err)
	}
	if live >= MaxLiveShares {
		return ErrTooManyShares
	}
	if s.WithLocation && located == 0 {
		// The phone may hold the ride since then: the end would be hidden round the last chunk, not round the rider.
		if err := forgetLivePosition(ctx, tx, rideID); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO shares (id, ride_id, user_id, token_hash, with_location, created_at, expires_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)`, s.ID, rideID, userID, s.TokenHash, s.WithLocation, now.Unix(), s.ExpiresAt.Unix()); err != nil {
		return fmt.Errorf("store: mint share: %w", err)
	}
	return nil
}

// Share is a live link as its owner may see it: the token is not stored.
type Share struct {
	ID           string
	WithLocation bool
	CreatedAt    time.Time
	ExpiresAt    time.Time
}

// LiveShares returns the ride's unrevoked, unexpired links, oldest first; none when the ride is not the caller's.
func LiveShares(ctx context.Context, q Querier, userID, rideID string, now time.Time) ([]Share, error) {
	rows, err := q.QueryContext(ctx, `SELECT id, with_location, created_at, expires_at FROM shares
		WHERE ride_id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at, id`, rideID, userID, now.Unix())
	if err != nil {
		return nil, fmt.Errorf("store: live shares: %w", err)
	}
	defer rows.Close()
	var shares []Share
	for rows.Next() {
		var s Share
		var created, expires int64
		if err := rows.Scan(&s.ID, &s.WithLocation, &created, &expires); err != nil {
			return nil, fmt.Errorf("store: live shares: %w", err)
		}
		s.CreatedAt, s.ExpiresAt = time.Unix(created, 0), time.Unix(expires, 0)
		shares = append(shares, s)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("store: live shares: %w", err)
	}
	return shares, nil
}

// RevokeShareTx revokes the caller's link; revoking it again keeps the first revoked_at and succeeds.
func RevokeShareTx(ctx context.Context, tx *sql.Tx, userID, shareID string, now time.Time) error {
	res, err := tx.ExecContext(ctx, `UPDATE shares SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND user_id = ?`,
		now.Unix(), shareID, userID)
	if err := affectedOne("revoke share", res, err); errors.Is(err, ErrRideNotFound) {
		return ErrShareNotFound
	} else if err != nil {
		return err
	}
	return nil
}

// PublishLiveTx stores the latest snapshot of the caller's ride; one without a drawable position keeps the newest
// position known. The ride must have a live link and not be known finished (ErrNoLiveShare).
func PublishLiveTx(ctx context.Context, tx *sql.Tx, userID, rideID string, snap *trackstandv1.Snapshot, now time.Time) error {
	var owner, status string
	var known sql.NullInt64
	err := tx.QueryRowContext(ctx, `SELECT user_id, status, finish_known_at FROM rides WHERE id = ?`, rideID).Scan(&owner, &status, &known)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && owner != userID) {
		return ErrRideNotFound
	}
	if err != nil {
		return fmt.Errorf("store: publish live: %w", err)
	}
	if status == statusFinished || known.Valid {
		return ErrNoLiveShare
	}
	var live int
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM shares WHERE ride_id = ? AND revoked_at IS NULL AND expires_at > ?`,
		rideID, now.Unix()).Scan(&live); err != nil {
		return fmt.Errorf("store: publish live: %w", err)
	}
	if live == 0 {
		return ErrNoLiveShare
	}
	if _, ok := track.FromSnapshot(snap); !ok {
		// Without it the end distance would be hidden round an older place: the last chunk may still be on the phone.
		known, err := liveSnapshot(ctx, tx, rideID)
		if err != nil {
			return err
		}
		if at, ok := track.FromSnapshot(known); ok {
			snap = proto.Clone(snap).(*trackstandv1.Snapshot)
			snap.Lat, snap.Lon, snap.Accuracy, snap.PositionTMs = known.Lat, known.Lon, known.Accuracy, proto.Uint32(at.T)
		}
	}
	b, err := marshal.Marshal(snap)
	if err != nil {
		return fmt.Errorf("store: publish live: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO live (ride_id, updated_at, snapshot) VALUES (?, ?, ?)
		ON CONFLICT (ride_id) DO UPDATE SET updated_at = excluded.updated_at, snapshot = excluded.snapshot`,
		rideID, now.Unix(), b); err != nil {
		return fmt.Errorf("store: publish live: %w", err)
	}
	return nil
}

// EndLiveTx records that the caller's ride finished, keeping an earlier record. The live position stays until
// FinishRide: the last chunk may still be on the phone, and the end is hidden round it.
func EndLiveTx(ctx context.Context, tx *sql.Tx, userID, rideID string, now time.Time) error {
	res, err := tx.ExecContext(ctx, `UPDATE rides SET finish_known_at = COALESCE(finish_known_at, ?) WHERE id = ? AND user_id = ?`,
		now.Unix(), rideID, userID)
	return affectedOne("end live", res, err)
}

// liveSnapshot returns the ride's stored snapshot, nil before the first.
func liveSnapshot(ctx context.Context, tx *sql.Tx, rideID string) (*trackstandv1.Snapshot, error) {
	var b []byte
	err := tx.QueryRowContext(ctx, `SELECT snapshot FROM live WHERE ride_id = ?`, rideID).Scan(&b)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("store: live snapshot: %w", err)
	}
	snap := &trackstandv1.Snapshot{}
	if err := proto.Unmarshal(b, snap); err != nil {
		return nil, fmt.Errorf("store: live snapshot: %w", err)
	}
	return snap, nil
}

// forgetLivePosition drops the position from the ride's stored snapshot, keeping its figures for the links' grace.
func forgetLivePosition(ctx context.Context, tx *sql.Tx, rideID string) error {
	snap, err := liveSnapshot(ctx, tx, rideID)
	if err != nil || snap == nil || (snap.Lat == nil && snap.Lon == nil && snap.Accuracy == nil) {
		return err
	}
	snap.Lat, snap.Lon, snap.Accuracy, snap.PositionTMs = nil, nil, nil, nil
	b, err := marshal.Marshal(snap)
	if err != nil {
		return fmt.Errorf("store: forget live position: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `UPDATE live SET snapshot = ? WHERE ride_id = ?`, b, rideID); err != nil {
		return fmt.Errorf("store: forget live position: %w", err)
	}
	return nil
}

// SharedRide is what a live link shows of its ride.
type SharedRide struct {
	RideID       string
	OwnerID      string
	RiderName    string
	WithLocation bool
	Kind         trackstandv1.RideKind
	StartedAt    time.Time
	// Finished: the server knows the ride finished (FinishRide or EndLive).
	Finished bool
	// FinishedAt is the ride's end, or when the server learned of the finish until FinishRide tells it; zero before.
	FinishedAt time.Time
	// Complete: FinishRide was applied, so every chunk is here. Until then the phone may hold the end of the ride.
	Complete bool
	// ChunkLimit bounds the chunks the track is drawn from: chunk_count once complete.
	ChunkLimit uint32
	// Snapshot is nil before the first PublishLive.
	Snapshot   *trackstandv1.Snapshot
	SnapshotAt time.Time
}

// SharedRideByTokenTx returns the ride of the link whose token hashes to tokenHash, or ErrShareNotFound when there is
// none, or it is revoked, expired, or 15 minutes past its ride's known finish.
func SharedRideByTokenTx(ctx context.Context, tx *sql.Tx, tokenHash []byte, now time.Time) (SharedRide, error) {
	var r SharedRide
	var kind, status string
	var started, expires int64
	var revoked, known, ended, chunkCount sql.NullInt64
	// The rider's name is the kit's username: the kit's users table has no display name.
	err := tx.QueryRowContext(ctx, `SELECT r.id, r.user_id, u.username, s.with_location, s.expires_at, s.revoked_at,
			r.kind, r.started_at, r.status, r.finish_known_at, r.ended_at, r.chunk_count
		FROM shares s JOIN rides r ON r.id = s.ride_id JOIN users u ON u.id = r.user_id
		WHERE s.token_hash = ?`, tokenHash).
		Scan(&r.RideID, &r.OwnerID, &r.RiderName, &r.WithLocation, &expires, &revoked, &kind, &started, &status, &known, &ended, &chunkCount)
	if errors.Is(err, sql.ErrNoRows) {
		return SharedRide{}, ErrShareNotFound
	}
	if err != nil {
		return SharedRide{}, fmt.Errorf("store: shared ride: %w", err)
	}
	if revoked.Valid || expires <= now.Unix() || (known.Valid && known.Int64+int64(ShareGrace/time.Second) <= now.Unix()) {
		return SharedRide{}, ErrShareNotFound
	}
	r.Kind = trackstandv1.RideKind_RIDE_KIND_STATIC
	if kind == kindRoute {
		r.Kind = trackstandv1.RideKind_RIDE_KIND_ROUTE
	}
	r.StartedAt = time.Unix(started, 0)
	r.Complete = status == statusFinished
	r.Finished = r.Complete || known.Valid
	if ended.Valid {
		r.FinishedAt = time.Unix(ended.Int64, 0)
	} else if known.Valid {
		r.FinishedAt = time.Unix(known.Int64, 0)
	}
	r.ChunkLimit = 1<<32 - 1
	if chunkCount.Valid {
		r.ChunkLimit = uint32(chunkCount.Int64)
	}
	var at int64
	var b []byte
	err = tx.QueryRowContext(ctx, `SELECT updated_at, snapshot FROM live WHERE ride_id = ?`, r.RideID).Scan(&at, &b)
	if errors.Is(err, sql.ErrNoRows) {
		return r, nil
	}
	if err != nil {
		return SharedRide{}, fmt.Errorf("store: shared ride: %w", err)
	}
	r.Snapshot = &trackstandv1.Snapshot{}
	if err := proto.Unmarshal(b, r.Snapshot); err != nil {
		return SharedRide{}, fmt.Errorf("store: shared ride: %w", err)
	}
	r.SnapshotAt = time.Unix(at, 0)
	return r, nil
}

// ContiguousChunks returns how many of the ride's chunks below limit run unbroken from seq 0, and the t_ms of the
// last sample of the last of them (0 when there are none). A stored chunk never changes, so the count names the
// samples it covers.
func ContiguousChunks(ctx context.Context, q Querier, rideID string, limit uint32) (n uint32, lastT uint32, err error) {
	rows, err := q.QueryContext(ctx, `SELECT seq, last_t FROM ride_chunks WHERE ride_id = ? AND seq < ? ORDER BY seq`, rideID, limit)
	if err != nil {
		return 0, 0, fmt.Errorf("store: contiguous chunks: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var seq, t uint32
		if err := rows.Scan(&seq, &t); err != nil {
			return 0, 0, fmt.Errorf("store: contiguous chunks: %w", err)
		}
		if seq != n {
			break
		}
		n, lastT = n+1, t
	}
	if err := rows.Err(); err != nil {
		return 0, 0, fmt.Errorf("store: contiguous chunks: %w", err)
	}
	return n, lastT, nil
}

// RideSamples returns the ride's samples from its chunks below limit, in order; it does not check ownership.
func RideSamples(ctx context.Context, q Querier, rideID string, limit uint32) ([]*trackstandv1.Sample, error) {
	s, err := loadSamples(ctx, q, rideID, limit)
	if err != nil {
		return nil, fmt.Errorf("store: ride samples: %w", err)
	}
	return s, nil
}
