package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	trackstandv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

// ErrStaleProfile: the save started from a version other than the stored one.
var ErrStaleProfile = errors.New("store: profile changed since the edit began")

// DefaultProfile is what a rider with no saved profile gets: updated_at unset, wheel unconfirmed. Every cue is off but
// carries a valid interval, so the profile passes validation as it stands.
func DefaultProfile() *trackstandv1.Profile {
	page := func(kinds ...trackstandv1.TileKind) *trackstandv1.Layout {
		tiles := make([]*trackstandv1.Tile, len(kinds))
		for i, k := range kinds {
			tiles[i] = &trackstandv1.Tile{Kind: k, Size: trackstandv1.TileSize_TILE_SIZE_1X1}
		}
		return &trackstandv1.Layout{Pages: []*trackstandv1.DashboardPage{{Tiles: tiles}}}
	}
	return &trackstandv1.Profile{
		Units:        trackstandv1.Units_UNITS_METRIC,
		WheelMm:      2105,
		MaxHr:        190,
		ZoneFloors:   []uint32{95, 114, 133, 152, 171},
		AutoPause:    true,
		Cues:         &trackstandv1.CueRules{DistanceEvery: 5, TimeEveryMin: 10, ReadoutEveryMin: 5},
		StaticLayout: page(trackstandv1.TileKind_TILE_KIND_RIDE_TIME, trackstandv1.TileKind_TILE_KIND_SPEED, trackstandv1.TileKind_TILE_KIND_DISTANCE, trackstandv1.TileKind_TILE_KIND_CADENCE, trackstandv1.TileKind_TILE_KIND_HEART_RATE, trackstandv1.TileKind_TILE_KIND_POWER),
		RouteLayout:  page(trackstandv1.TileKind_TILE_KIND_SPEED, trackstandv1.TileKind_TILE_KIND_DISTANCE, trackstandv1.TileKind_TILE_KIND_RIDE_TIME, trackstandv1.TileKind_TILE_KIND_HEART_RATE, trackstandv1.TileKind_TILE_KIND_ASCENT, trackstandv1.TileKind_TILE_KIND_TRACK),
		Privacy:      &trackstandv1.Privacy{StartHideM: 500, EndHideM: 500, LinkExpiryH: 24},
	}
}

// GetProfile returns the caller's stored profile, or the defaults when they have none.
func GetProfile(ctx context.Context, q Querier, userID string) (*trackstandv1.Profile, error) {
	p, _, err := storedProfile(ctx, q, userID)
	if err != nil {
		return nil, fmt.Errorf("store: get profile: %w", err)
	}
	if p == nil {
		return DefaultProfile(), nil
	}
	return p, nil
}

// storedProfile returns the caller's row (nil when none), with updated_at set from its column.
func storedProfile(ctx context.Context, q Querier, userID string) (*trackstandv1.Profile, int64, error) {
	var b []byte
	var at int64
	err := q.QueryRowContext(ctx, `SELECT profile, updated_at FROM profiles WHERE user_id = ?`, userID).Scan(&b, &at)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, 0, nil
	}
	if err != nil {
		return nil, 0, err
	}
	p := &trackstandv1.Profile{}
	if err := proto.Unmarshal(b, p); err != nil {
		return nil, 0, err
	}
	p.UpdatedAt = timestamppb.New(time.Unix(at, 0))
	return p, at, nil
}

// SaveProfileTx stores the caller's profile when base is the stored updated_at (nil base: no row yet), else
// ErrStaleProfile. The new updated_at, in whole seconds, is max(now, previous+1): it rises on every save, so a copy
// fetched in the same second as a later save is still stale.
func SaveProfileTx(ctx context.Context, tx *sql.Tx, userID string, p *trackstandv1.Profile, base *timestamppb.Timestamp, now time.Time) (time.Time, error) {
	_, stored, err := storedProfile(ctx, tx, userID)
	if err != nil {
		return time.Time{}, fmt.Errorf("store: save profile: %w", err)
	}
	var baseSec int64
	if base != nil {
		baseSec = base.AsTime().Unix()
	}
	if baseSec != stored {
		return time.Time{}, ErrStaleProfile
	}
	at := max(now.Unix(), stored+1)
	stripped := proto.Clone(p).(*trackstandv1.Profile)
	stripped.UpdatedAt = nil
	b, err := marshal.Marshal(stripped)
	if err != nil {
		return time.Time{}, fmt.Errorf("store: save profile: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO profiles (user_id, profile, updated_at) VALUES (?, ?, ?)
		ON CONFLICT (user_id) DO UPDATE SET profile = excluded.profile, updated_at = excluded.updated_at`, userID, b, at); err != nil {
		return time.Time{}, fmt.Errorf("store: save profile: %w", err)
	}
	return time.Unix(at, 0), nil
}
