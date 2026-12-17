package store_test

import (
	"context"
	"errors"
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
)

func TestDefaultProfilePassesValidation(t *testing.T) {
	p := store.DefaultProfile()
	if err := protovalidate.Validate(p); err != nil {
		t.Fatal(err)
	}
	if p.GetWheelConfirmed() || p.GetUpdatedAt() != nil || p.GetWheelMm() != 2105 || p.GetMaxHr() != 190 {
		t.Fatalf("defaults %v", p)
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
