package store_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"buf.build/go/protovalidate"
	"github.com/davcs86/homelab-tenant-kit/go/acl"
	"github.com/davcs86/homelab-tenant-kit/go/identity/local"
	kitstore "github.com/davcs86/homelab-tenant-kit/go/store"
	"google.golang.org/protobuf/types/known/timestamppb"

	aclfiles "github.com/davcs86/trackstand/api/acl"
	"github.com/davcs86/trackstand/api/internal/store"
	"github.com/davcs86/trackstand/api/internal/store/migrations"
	trackstandv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

func TestDefaultProfilePassesValidation(t *testing.T) {
	if err := protovalidate.Validate(store.DefaultProfile()); err != nil {
		t.Fatal(err)
	}
}

// TestDefaultProfileValues pins the defaults of gate G0.4 and the cue and layout choices as literals.
func TestDefaultProfileValues(t *testing.T) {
	p := store.DefaultProfile()
	if p.GetUnits() != trackstandv1.Units_UNITS_METRIC || p.GetWheelMm() != 2105 || p.GetWheelConfirmed() ||
		p.GetMaxHr() != 190 || !p.GetAutoPause() || p.GetUpdatedAt() != nil {
		t.Fatalf("basics %v", p)
	}
	if !slices.Equal(p.GetZoneFloors(), []uint32{95, 114, 133, 152, 171}) {
		t.Fatalf("zone floors %v", p.GetZoneFloors())
	}
	if pr := p.GetPrivacy(); pr.GetStartHideM() != 500 || pr.GetEndHideM() != 500 || pr.GetLinkExpiryH() != 24 {
		t.Fatalf("privacy %v", pr)
	}
	c := p.GetCues()
	if c.GetDistanceOn() || c.GetTimeOn() || c.GetZoneOn() || c.GetSensorOn() || c.GetReadoutOn() ||
		c.GetDistanceEvery() != 5 || c.GetTimeEveryMin() != 10 || c.GetReadoutEveryMin() != 5 || len(c.GetReadoutMetrics()) != 0 {
		t.Fatalf("cues %v", c)
	}
	kinds := func(l *trackstandv1.Layout) []trackstandv1.TileKind {
		if len(l.GetPages()) != 1 {
			t.Fatalf("%d pages, want 1", len(l.GetPages()))
		}
		var out []trackstandv1.TileKind
		for _, tile := range l.GetPages()[0].GetTiles() {
			out = append(out, tile.GetKind())
		}
		return out
	}
	wantStatic := []trackstandv1.TileKind{trackstandv1.TileKind_TILE_KIND_RIDE_TIME, trackstandv1.TileKind_TILE_KIND_SPEED, trackstandv1.TileKind_TILE_KIND_DISTANCE,
		trackstandv1.TileKind_TILE_KIND_CADENCE, trackstandv1.TileKind_TILE_KIND_HEART_RATE, trackstandv1.TileKind_TILE_KIND_POWER}
	wantRoute := []trackstandv1.TileKind{trackstandv1.TileKind_TILE_KIND_SPEED, trackstandv1.TileKind_TILE_KIND_DISTANCE, trackstandv1.TileKind_TILE_KIND_RIDE_TIME,
		trackstandv1.TileKind_TILE_KIND_HEART_RATE, trackstandv1.TileKind_TILE_KIND_ASCENT, trackstandv1.TileKind_TILE_KIND_TRACK}
	if got := kinds(p.GetStaticLayout()); !slices.Equal(got, wantStatic) {
		t.Fatalf("static tiles %v", got)
	}
	if got := kinds(p.GetRouteLayout()); !slices.Equal(got, wantRoute) {
		t.Fatalf("route tiles %v", got)
	}
}

func TestSaveProfileUpdatedAtRisesWithinOneSecond(t *testing.T) {
	ctx := context.Background()
	roles, err := acl.LoadRoles(aclfiles.FS, "roles.yaml")
	if err != nil {
		t.Fatal(err)
	}
	db, err := kitstore.Open(ctx, kitstore.Config{Driver: "sqlite", DataDir: t.TempDir(), Name: "test"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	if err := migrations.Run(ctx, db, roles); err != nil {
		t.Fatal(err)
	}
	uid, err := local.Create(ctx, db, "rider1", "a test password, long enough", "rider")
	if err != nil {
		t.Fatal(err)
	}
	save := func(base *timestamppb.Timestamp, now time.Time) (time.Time, error) {
		tx, err := db.Writer().BeginTx(ctx, nil)
		if err != nil {
			t.Fatal(err)
		}
		at, err := store.SaveProfileTx(ctx, tx, uid, store.DefaultProfile(), base, now)
		if err != nil {
			_ = tx.Rollback()
			return at, err
		}
		if err := tx.Commit(); err != nil {
			t.Fatal(err)
		}
		return at, nil
	}
	now := time.Unix(1_800_000_000, 0)
	first, err := save(nil, now)
	if err != nil || !first.Equal(now) {
		t.Fatalf("first save at %v (%v), want %v", first, err, now)
	}
	// The clock has not moved: the second save still gets a later updated_at.
	second, err := save(timestamppb.New(first), now)
	if err != nil || !second.After(first) {
		t.Fatalf("second save at %v (%v), want after %v", second, err, first)
	}
	// An edit made from the copy fetched after the first save is stale.
	if _, err := save(timestamppb.New(first), now); !errors.Is(err, store.ErrStaleProfile) {
		t.Fatalf("save from the first copy: %v, want ErrStaleProfile", err)
	}
	// A clock behind the stored time (a step back) still moves forward.
	third, err := save(timestamppb.New(second), now.Add(-time.Hour))
	if err != nil || !third.After(second) {
		t.Fatalf("third save at %v (%v), want after %v", third, err, second)
	}
}
