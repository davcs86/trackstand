package service_test

import (
	"context"
	"strings"
	"testing"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/davcs86/trackstand/api/internal/store"
	apiv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

func (e env) getProfile(t *testing.T, token string) *apiv1.Profile {
	t.Helper()
	res, err := e.client.GetProfile(context.Background(), as(token, &apiv1.GetProfileRequest{}))
	if err != nil {
		t.Fatal(err)
	}
	return res.Msg.GetProfile()
}

func (e env) saveProfile(token, key string, p *apiv1.Profile, base *timestamppb.Timestamp) (*apiv1.SaveProfileResponse, error) {
	res, err := e.client.SaveProfile(context.Background(), keyed(token, key, &apiv1.SaveProfileRequest{Profile: p, BaseUpdatedAt: base}))
	if err != nil {
		return nil, err
	}
	return res.Msg, nil
}

func TestNewRiderGetsDefaults(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	got := e.getProfile(t, token)
	if !proto.Equal(got, store.DefaultProfile()) {
		t.Fatalf("profile %v, want the defaults", got)
	}
	if got.GetUpdatedAt() != nil || got.GetWheelConfirmed() {
		t.Fatalf("defaults carry updated_at %v / wheel_confirmed %v", got.GetUpdatedAt(), got.GetWheelConfirmed())
	}
}

func TestAdminCannotGetProfile(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "boss", "admin")
	_, err := e.client.GetProfile(context.Background(), as(token, &apiv1.GetProfileRequest{}))
	if connect.CodeOf(err) != connect.CodePermissionDenied {
		t.Fatalf("err %v, want permission_denied", err)
	}
}

func TestAdminCannotSaveProfile(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "boss", "admin")
	_, err := e.saveProfile(token, newID(t), store.DefaultProfile(), nil)
	if connect.CodeOf(err) != connect.CodePermissionDenied {
		t.Fatalf("err %v, want permission_denied", err)
	}
	if n := e.count(t, `SELECT count(*) FROM profiles`); n != 0 {
		t.Fatalf("%d rows stored for an admin", n)
	}
}

func TestSaveFromCurrentVersionSucceeds(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	p := e.getProfile(t, token)
	p.WheelMm, p.WheelConfirmed, p.Units = 2136, true, apiv1.Units_UNITS_IMPERIAL
	first, err := e.saveProfile(token, newID(t), p, p.GetUpdatedAt())
	if err != nil {
		t.Fatal(err)
	}
	got := e.getProfile(t, token)
	if got.GetWheelMm() != 2136 || !got.GetWheelConfirmed() || got.GetUnits() != apiv1.Units_UNITS_IMPERIAL {
		t.Fatalf("stored %v", got)
	}
	if !got.GetUpdatedAt().AsTime().Equal(first.GetUpdatedAt().AsTime()) {
		t.Fatalf("GetProfile updated_at %v, SaveProfile said %v", got.GetUpdatedAt(), first.GetUpdatedAt())
	}
	// Saves in quick succession (the same second) still move updated_at forward, so each edit starts from the last.
	got.MaxHr = 185
	second, err := e.saveProfile(token, newID(t), got, got.GetUpdatedAt())
	if err != nil || !second.GetUpdatedAt().AsTime().After(first.GetUpdatedAt().AsTime()) {
		t.Fatalf("second save %v (%v), want updated_at after %v", second, err, first.GetUpdatedAt())
	}
}

func TestSaveFromOlderVersionIsStale(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	start := e.getProfile(t, token)
	first, err := e.saveProfile(token, newID(t), start, nil)
	if err != nil {
		t.Fatal(err)
	}
	// An edit begun from the defaults (zero base) is stale now that a row exists.
	_, err = e.saveProfile(token, newID(t), start, nil)
	wantRefusal(t, err, connect.CodeFailedPrecondition, "stale_profile")
	if f := fieldOf(t, err); f != "base_updated_at" {
		t.Fatalf("field %q, want base_updated_at", f)
	}
	// So is one made from a copy fetched before another save, even within the same second.
	p := e.getProfile(t, token)
	p.MaxHr = 180
	if _, err := e.saveProfile(token, newID(t), p, first.GetUpdatedAt()); err != nil {
		t.Fatal(err)
	}
	p.MaxHr = 170
	_, err = e.saveProfile(token, newID(t), p, first.GetUpdatedAt())
	wantRefusal(t, err, connect.CodeFailedPrecondition, "stale_profile")
	if got := e.getProfile(t, token); got.GetMaxHr() != 180 {
		t.Fatalf("a stale save changed max_hr to %d", got.GetMaxHr())
	}
}

func TestSaveTwiceWithOneKeyMakesOneRow(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	p := e.getProfile(t, token)
	key := newID(t)
	first, err := e.saveProfile(token, key, p, nil)
	if err != nil {
		t.Fatal(err)
	}
	// The replay would be stale if it ran again; it answers the stored acknowledgement.
	again, err := e.saveProfile(token, key, p, nil)
	if err != nil || !proto.Equal(first, again) {
		t.Fatalf("replay %v (%v), want %v", again, err, first)
	}
	if n := e.count(t, `SELECT count(*) FROM profiles`); n != 1 {
		t.Fatalf("%d profile rows, want 1", n)
	}
}

func TestProfileBoundsRefused(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	cases := []struct {
		name, field string
		edit        func(p *apiv1.Profile)
	}{
		{"wheel low", "profile.wheel_mm", func(p *apiv1.Profile) { p.WheelMm = 999 }},
		{"wheel high", "profile.wheel_mm", func(p *apiv1.Profile) { p.WheelMm = 3001 }},
		{"max hr low", "profile.max_hr", func(p *apiv1.Profile) { p.MaxHr = 99 }},
		{"max hr high", "profile.max_hr", func(p *apiv1.Profile) { p.MaxHr = 231 }},
		{"floors equal", "profile.zone_floors", func(p *apiv1.Profile) { p.ZoneFloors = []uint32{95, 95, 133, 152, 171} }},
		{"floors descending", "profile.zone_floors", func(p *apiv1.Profile) { p.ZoneFloors = []uint32{171, 152, 133, 114, 95} }},
		{"expiry zero", "profile.privacy.link_expiry_h", func(p *apiv1.Profile) { p.Privacy.LinkExpiryH = 0 }},
		{"expiry high", "profile.privacy.link_expiry_h", func(p *apiv1.Profile) { p.Privacy.LinkExpiryH = 25 }},
		{"start hide high", "profile.privacy.start_hide_m", func(p *apiv1.Profile) { p.Privacy.StartHideM = 5001 }},
		{"end hide high", "profile.privacy.end_hide_m", func(p *apiv1.Profile) { p.Privacy.EndHideM = 5001 }},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			p := store.DefaultProfile()
			c.edit(p)
			_, err := e.saveProfile(token, newID(t), p, nil)
			if connect.CodeOf(err) != connect.CodeInvalidArgument {
				t.Fatalf("err %v, want invalid_argument", err)
			}
			// The kit's validation names the field in the message.
			if want := "validation error: " + c.field + ":"; !strings.Contains(err.Error(), want) {
				t.Fatalf("err %v, want it to name %s", err, c.field)
			}
		})
	}
	if n := e.count(t, `SELECT count(*) FROM profiles`); n != 0 {
		t.Fatalf("%d rows stored from refused saves", n)
	}
}

func TestOtherRidersProfileUnreachable(t *testing.T) {
	e := newEnv(t)
	_, a := e.signIn(t, "rider-a", "rider")
	_, b := e.signIn(t, "rider-b", "rider")
	p := store.DefaultProfile()
	p.WheelMm, p.WheelConfirmed, p.MaxHr = 2200, true, 201
	if _, err := e.saveProfile(a, newID(t), p, nil); err != nil {
		t.Fatal(err)
	}
	got := e.getProfile(t, b)
	if !proto.Equal(got, store.DefaultProfile()) {
		t.Fatalf("rider B reads %v, want the defaults", got)
	}
	// B saves from the defaults: no row of B's own yet, so the base matches, and A's row is untouched.
	q := store.DefaultProfile()
	q.MaxHr = 150
	if _, err := e.saveProfile(b, newID(t), q, nil); err != nil {
		t.Fatalf("B's first save: %v", err)
	}
	if a := e.getProfile(t, a); a.GetMaxHr() != 201 || a.GetWheelMm() != 2200 {
		t.Fatalf("rider A's profile changed to %v", a)
	}
	if n := e.count(t, `SELECT count(*) FROM profiles`); n != 2 {
		t.Fatalf("%d rows, want 2", n)
	}
}
