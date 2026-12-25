package service_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/davcs86/trackstand/api/internal/service"
	"github.com/davcs86/trackstand/api/internal/track"
	apiv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

func (e env) mint(token string, r *apiv1.CreateRideRequest, withLocation bool) (*apiv1.MintShareResponse, error) {
	res, err := e.client.MintShare(context.Background(), as(token, &apiv1.MintShareRequest{Ride: r, WithLocation: withLocation}))
	if err != nil {
		return nil, err
	}
	return res.Msg, nil
}

func (e env) mustMint(t *testing.T, token string, r *apiv1.CreateRideRequest, withLocation bool) *apiv1.MintShareResponse {
	t.Helper()
	res, err := e.mint(token, r, withLocation)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

// shared calls GetSharedRide as the share page does: no credential at all.
func (e env) shared(shareToken string) (*apiv1.GetSharedRideResponse, error) {
	res, err := e.client.GetSharedRide(context.Background(), connect.NewRequest(&apiv1.GetSharedRideRequest{Token: shareToken}))
	if err != nil {
		return nil, err
	}
	return res.Msg, nil
}

func (e env) mustShared(t *testing.T, shareToken string) *apiv1.GetSharedRideResponse {
	t.Helper()
	res, err := e.shared(shareToken)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func (e env) publish(token, rideID string, snap *apiv1.Snapshot) error {
	_, err := e.client.PublishLive(context.Background(), as(token, &apiv1.PublishLiveRequest{RideId: rideID, Snapshot: snap}))
	return err
}

// publishAt publishes the snapshot of the second in which s was recorded.
func (e env) publishAt(t *testing.T, token, rideID string, s *apiv1.Sample) {
	t.Helper()
	if err := e.publish(token, rideID, &apiv1.Snapshot{TMs: s.TMs, Lat: s.Lat, Lon: s.Lon, Accuracy: s.Accuracy}); err != nil {
		t.Fatal(err)
	}
}

func (e env) revoke(token, key, shareID string) (*connect.Response[apiv1.RevokeShareResponse], error) {
	return e.client.RevokeShare(context.Background(), keyed(token, key, &apiv1.RevokeShareRequest{ShareId: shareID}))
}

func randomShareToken(t *testing.T) string {
	t.Helper()
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		t.Fatal(err)
	}
	return base64.RawURLEncoding.EncodeToString(b[:])
}

// fix is the snapshot of second i of a ride recorded with samples(): the same position, an accurate fix.
func fix(i int) *apiv1.Snapshot {
	return &apiv1.Snapshot{RideTimeS: uint32(i), TMs: uint32(i * 1000), DistanceM: proto.Float64(1234), Speed: proto.Float32(7.5),
		Hr: proto.Uint32(140), Cadence: proto.Uint32(88), Power: proto.Uint32(210),
		Lat: proto.Float64(4.6 + float64(i)*1e-4), Lon: proto.Float64(-74.1), Accuracy: proto.Float32(5)}
}

func pt(p *apiv1.TrackPoint) track.Point { return track.Point{Lat: p.GetLat(), Lon: p.GetLon()} }

var (
	shareIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{22,64}$`)
	tokenPattern   = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
)

func TestMintCreatesQueuedRide(t *testing.T) {
	e := newEnv(t)
	userID, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now())
	before := time.Now()
	res := e.mustMint(t, token, r, true)
	if !shareIDPattern.MatchString(res.GetShareId()) {
		t.Fatalf("share id %q does not match RevokeShare's pattern", res.GetShareId())
	}
	if !tokenPattern.MatchString(res.GetToken()) {
		t.Fatalf("token %q is not 43 base64url characters", res.GetToken())
	}
	// The default link expiry is 24 h, fixed at mint.
	if exp := res.GetExpiresAt().AsTime(); exp.Before(before.Add(24*time.Hour).Truncate(time.Second)) || exp.After(time.Now().Add(24*time.Hour)) {
		t.Fatalf("expires_at %v, want 24 h from now", exp)
	}
	if n := e.count(t, `SELECT count(*) FROM rides WHERE id = ? AND user_id = ? AND status = 'recording'`, r.GetId(), userID); n != 1 {
		t.Fatal("minting did not create the ride")
	}
	// The queued CreateRide then arrives through the outbox and succeeds.
	if _, err := e.client.CreateRide(context.Background(), keyed(token, newID(t), r)); err != nil {
		t.Fatal(err)
	}
	// Another rider's ride id is not found; a finished ride takes no link.
	_, other := e.signIn(t, "rider2", "rider")
	_, err := e.mint(other, r, false)
	wantRefusal(t, err, connect.CodeNotFound, "ride_not_found")
	done, _ := e.finishedRide(t, token)
	_, err = e.mint(token, done, true)
	wantRefusal(t, err, connect.CodeFailedPrecondition, "ride_finished")
}

func TestMintUsesProfileExpiry(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	p := e.getProfile(t, token)
	p.Privacy.LinkExpiryH = 2
	if _, err := e.saveProfile(token, newID(t), p, p.GetUpdatedAt()); err != nil {
		t.Fatal(err)
	}
	res := e.mustMint(t, token, newRide(t, time.Now()), false)
	if d := time.Until(res.GetExpiresAt().AsTime()); d > 2*time.Hour || d < 2*time.Hour-time.Minute {
		t.Fatalf("expires in %v, want 2 h", d)
	}
}

func TestMintSixthLiveLinkRefused(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now())
	var ids []string
	for range 5 {
		ids = append(ids, e.mustMint(t, token, r, false).GetShareId())
	}
	_, err := e.mint(token, r, false)
	wantRefusal(t, err, connect.CodeFailedPrecondition, "too_many_shares")
	if n := e.count(t, `SELECT count(*) FROM shares`); n != 5 {
		t.Fatalf("%d shares stored, want 5", n)
	}
	// A revoked link and an expired link no longer count.
	if _, err := e.revoke(token, newID(t), ids[0]); err != nil {
		t.Fatal(err)
	}
	e.mustMint(t, token, r, false)
	if _, err := e.db.Writer().Exec(`UPDATE shares SET expires_at = ? WHERE id = ?`, time.Now().Unix(), ids[1]); err != nil {
		t.Fatal(err)
	}
	e.mustMint(t, token, r, false)
	_, err = e.mint(token, r, false)
	wantRefusal(t, err, connect.CodeFailedPrecondition, "too_many_shares")
	// The limit is per ride.
	e.mustMint(t, token, newRide(t, time.Now()), false)
}

func (e env) listShares(t *testing.T, token, rideID string) []*apiv1.Share {
	t.Helper()
	res, err := e.client.ListShares(context.Background(), as(token, &apiv1.ListSharesRequest{RideId: rideID}))
	if err != nil {
		t.Fatal(err)
	}
	return res.Msg.GetShares()
}

func TestListSharesAreTheRidesLiveLinks(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now())
	if got := e.listShares(t, token, r.GetId()); len(got) != 0 {
		t.Fatalf("a ride the server does not know has links: %v", got)
	}
	var minted []*apiv1.MintShareResponse
	for i := range 4 {
		minted = append(minted, e.mustMint(t, token, r, i == 1))
		if _, err := e.db.Writer().Exec(`UPDATE shares SET created_at = ? WHERE id = ?`, 1000+i, minted[i].GetShareId()); err != nil {
			t.Fatal(err)
		}
	}
	e.mustMint(t, token, newRide(t, time.Now()), false) // another ride's
	if _, err := e.revoke(token, newID(t), minted[0].GetShareId()); err != nil {
		t.Fatal(err)
	}
	if _, err := e.db.Writer().Exec(`UPDATE shares SET expires_at = ? WHERE id = ?`, time.Now().Unix(), minted[2].GetShareId()); err != nil {
		t.Fatal(err)
	}
	got := e.listShares(t, token, r.GetId())
	if len(got) != 2 {
		t.Fatalf("%d links, want the 2 live ones: %v", len(got), got)
	}
	for i, m := range []int{1, 3} {
		want := &apiv1.Share{ShareId: minted[m].GetShareId(), WithLocation: m == 1,
			CreatedAt: timestamppb.New(time.Unix(int64(1000+m), 0)), ExpiresAt: minted[m].GetExpiresAt()}
		if !proto.Equal(got[i], want) {
			t.Fatalf("link %d is %v, want %v", i, got[i], want)
		}
	}
	// Another rider's ride answers as one that nobody has.
	_, other := e.signIn(t, "rider2", "rider")
	if got := e.listShares(t, other, r.GetId()); len(got) != 0 {
		t.Fatalf("another rider reads %v", got)
	}
}

func TestShareTokenNeverStored(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now())
	e.record(t, token, r, 120)
	keysBefore := e.count(t, `SELECT count(*) FROM idempotency_keys`)
	// MintShare is not replay-marked: the chain refuses a key, so its answer is never stored for a replay.
	_, err := e.client.MintShare(context.Background(), keyed(token, newID(t), &apiv1.MintShareRequest{Ride: r, WithLocation: true}))
	wantRefusal(t, err, connect.CodeInvalidArgument, "idempotency_key_not_supported")
	res, err := e.client.MintShare(context.Background(), as(token, &apiv1.MintShareRequest{Ride: r, WithLocation: true}))
	if err != nil {
		t.Fatal(err)
	}
	shareToken := res.Msg.GetToken()
	if n := e.count(t, `SELECT count(*) FROM idempotency_keys`); n != keysBefore {
		t.Fatalf("MintShare wrote %d idempotency rows", n-keysBefore)
	}
	// Use the link every way: publish, view, revoke, view again, and fail a store call while it is in hand.
	if err := e.publish(token, r.GetId(), fix(120)); err != nil {
		t.Fatal(err)
	}
	e.mustShared(t, shareToken)
	if _, err := e.db.Writer().Exec(`DROP TABLE live`); err != nil {
		t.Fatal(err)
	}
	_, err = e.shared(shareToken)
	if connect.CodeOf(err) != connect.CodeInternal || strings.Contains(err.Error(), shareToken) {
		t.Fatalf("failed view: %v, want internal without the token", err)
	}
	if _, err := e.revoke(token, newID(t), res.Msg.GetShareId()); err != nil {
		t.Fatal(err)
	}
	_, err = e.shared(shareToken)
	if connect.CodeOf(err) != connect.CodeNotFound || strings.Contains(err.Error(), shareToken) {
		t.Fatalf("revoked view: %v", err)
	}

	if logged := e.log.String(); logged == "" || strings.Contains(logged, shareToken) {
		t.Fatalf("the log holds the token (or nothing was logged):\n%s", logged)
	}
	for table, cols := range e.textColumns(t) {
		for _, col := range cols {
			if n := e.count(t, `SELECT count(*) FROM "`+table+`" WHERE instr(CAST("`+col+`" AS BLOB), CAST(? AS BLOB)) > 0`, shareToken); n != 0 {
				t.Fatalf("%s.%s holds the token", table, col)
			}
		}
	}
	if n := e.count(t, `SELECT count(*) FROM shares WHERE length(token_hash) = 32`); n != 1 {
		t.Fatal("the share's hash is not stored")
	}
}

// textColumns returns every column of every table whose values can hold text: TEXT, BLOB, or untyped.
func (e env) textColumns(t *testing.T) map[string][]string {
	t.Helper()
	rows, err := e.db.Reader().Query(`SELECT m.name, p.name, p.type FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.type = 'table'`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	out := map[string][]string{}
	n := 0
	for rows.Next() {
		var table, col, typ string
		if err := rows.Scan(&table, &col, &typ); err != nil {
			t.Fatal(err)
		}
		if typ = strings.ToUpper(typ); typ == "TEXT" || typ == "BLOB" || typ == "" || typ == "ANY" {
			out[table] = append(out[table], col)
			n++
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if out["idempotency_keys"] == nil || out["shares"] == nil || n < 20 {
		t.Fatalf("column scan found too little: %v", out)
	}
	return out
}

func TestSharedRideSameNotFoundForUnknownRevokedExpiredEnded(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	_, unknown := e.shared(randomShareToken(t))
	var want *connect.Error
	if !errors.As(unknown, &want) || want.Code() != connect.CodeNotFound {
		t.Fatalf("unknown token: %v, want not_found", unknown)
	}
	same := func(name string, err error) {
		t.Helper()
		var ce *connect.Error
		if !errors.As(err, &ce) || ce.Code() != want.Code() || ce.Message() != want.Message() || len(ce.Details()) != len(want.Details()) {
			t.Fatalf("%s: %v, want exactly %v", name, err, want)
		}
	}

	revoked := e.mustMint(t, token, newRide(t, time.Now()), true)
	if _, err := e.revoke(token, newID(t), revoked.GetShareId()); err != nil {
		t.Fatal(err)
	}
	_, err := e.shared(revoked.GetToken())
	same("revoked", err)

	expired := e.mustMint(t, token, newRide(t, time.Now()), true)
	e.mustShared(t, expired.GetToken())
	if _, err := e.db.Writer().Exec(`UPDATE shares SET expires_at = ? WHERE id = ?`, time.Now().Unix(), expired.GetShareId()); err != nil {
		t.Fatal(err)
	}
	_, err = e.shared(expired.GetToken())
	same("expired", err)

	r := newRide(t, time.Now())
	ended := e.mustMint(t, token, r, true)
	if _, err := e.client.EndLive(context.Background(), as(token, &apiv1.EndLiveRequest{RideId: r.GetId()})); err != nil {
		t.Fatal(err)
	}
	// Within 15 minutes of the finish the link still shows the ride, finished.
	if got := e.mustShared(t, ended.GetToken()); got.GetStatus() != apiv1.RideStatus_RIDE_STATUS_FINISHED {
		t.Fatalf("status %v, want finished", got.GetStatus())
	}
	if _, err := e.db.Writer().Exec(`UPDATE rides SET finish_known_at = ? WHERE id = ?`, time.Now().Add(-15*time.Minute).Unix(), r.GetId()); err != nil {
		t.Fatal(err)
	}
	_, err = e.shared(ended.GetToken())
	same("ended", err)
}

// A link says when its ride finished: when the server learned of it, and once the phone has sent the ride, its real end.
func TestSharedRideSaysWhenItFinished(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-time.Hour))
	chunks := e.record(t, token, r, 90)
	link := e.mustMint(t, token, r, false)
	if got := e.mustShared(t, link.GetToken()).GetFinishedAt(); got != nil {
		t.Fatalf("finished_at %v while it is ridden, want none", got)
	}
	before := time.Now().Truncate(time.Second)
	if _, err := e.client.EndLive(context.Background(), as(token, &apiv1.EndLiveRequest{RideId: r.GetId()})); err != nil {
		t.Fatal(err)
	}
	if got := e.mustShared(t, link.GetToken()).GetFinishedAt().AsTime(); got.Before(before) || got.After(time.Now()) {
		t.Fatalf("finished_at %v after EndLive, want now", got)
	}
	ended := time.Now().Add(-3 * time.Minute).Truncate(time.Second)
	if err := e.finish(t, token, r.GetId(), chunks, ended); err != nil {
		t.Fatal(err)
	}
	if got := e.mustShared(t, link.GetToken()).GetFinishedAt().AsTime(); !got.Equal(ended) {
		t.Fatalf("finished_at %v, want the ride's end %v", got, ended)
	}
}

func TestSharedRideWithoutLocationHasNoTrackNoPosition(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-10*time.Minute))
	e.record(t, token, r, 600)
	link := e.mustMint(t, token, r, false)
	got := e.mustShared(t, link.GetToken())
	if got.GetSnapshot() != nil || got.GetSnapshotAt() != nil {
		t.Fatalf("snapshot before the first publish: %v", got.GetSnapshot())
	}
	if err := e.publish(token, r.GetId(), fix(600)); err != nil {
		t.Fatal(err)
	}
	got = e.mustShared(t, link.GetToken())
	snap := got.GetSnapshot()
	if got.GetWithLocation() || len(got.GetTrack()) != 0 || snap.Lat != nil || snap.Lon != nil {
		t.Fatalf("location leaked: with_location %v, %d track points, position %v,%v", got.GetWithLocation(), len(got.GetTrack()), snap.Lat, snap.Lon)
	}
	if got.GetRiderName() != "rider1" || got.GetKind() != apiv1.RideKind_RIDE_KIND_ROUTE ||
		got.GetStatus() != apiv1.RideStatus_RIDE_STATUS_RECORDING || snap.GetHr() != 140 || snap.GetPower() != 210 ||
		snap.GetDistanceM() != 1234 || got.GetSnapshotAt() == nil || !got.GetStartedAt().AsTime().Equal(r.GetStartedAt().AsTime().Truncate(time.Second)) {
		t.Fatalf("figures: %v", got)
	}
}

// lineM is the length of the lines the track draws.
func lineM(trk []*apiv1.TrackPoint) float64 {
	var m float64
	for i := 1; i < len(trk); i++ {
		if !trk[i].GetBreakBefore() {
			m += track.Distance(pt(trk[i-1]), pt(trk[i]))
		}
	}
	return m
}

// TestLinkWithLocationTellsOnlyTheLinesDistance: the whole distance less the line drawn is the hidden road. So a link
// with location has the length of its line in place of the whole distance, live, paused and finished, and no field of
// the answer has the whole one. A link with the figures only has it as before.
func TestLinkWithLocationTellsOnlyTheLinesDistance(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-20*time.Minute))
	link, figures := e.mustMint(t, token, r, true), e.mustMint(t, token, r, false)
	const whole = 6789.25
	wire := binary.LittleEndian.AppendUint64(nil, math.Float64bits(whole))
	drawn := func(when string) float64 {
		t.Helper()
		if got := e.mustShared(t, figures.GetToken()).GetSnapshot().GetDistanceM(); got != whole {
			t.Fatalf("%s: the link with the figures only has %v m, want %v", when, got, whole)
		}
		got := e.mustShared(t, link.GetToken())
		b, err := proto.Marshal(got)
		if err != nil {
			t.Fatal(err)
		}
		if bytes.Contains(b, wire) {
			t.Fatalf("%s: the answer has the whole distance", when)
		}
		want := lineM(got.GetTrack())
		if m := got.GetSnapshot().DistanceM; want == 0 && m != nil || want > 0 && (m == nil || math.Abs(*m-want) > 0.01) {
			t.Fatalf("%s: distance %v, want that of the line, %.2f m", when, got.GetSnapshot().DistanceM, want)
		}
		return want
	}
	ride := ridden(0, 400, 200)
	last := ride[len(ride)-1]
	publish := func(state apiv1.SnapshotState) {
		t.Helper()
		if err := e.publish(token, r.GetId(), &apiv1.Snapshot{TMs: last.TMs, DistanceM: proto.Float64(whole), Lat: last.Lat, Lon: last.Lon,
			Accuracy: last.Accuracy, State: state.Enum()}); err != nil {
			t.Fatal(err)
		}
	}
	publish(apiv1.SnapshotState_SNAPSHOT_STATE_RECORDING)
	if m := drawn("no fix uploaded"); m != 0 {
		t.Fatalf("a line of %.0f m before the first chunk", m)
	}
	chunks := e.upload(t, token, r.GetId(), 0, ride)
	live := drawn("live")
	if live < 1000 {
		t.Fatalf("a line of %.0f m: the test does not exercise the rule", live)
	}
	hole(t, e.mustShared(t, link.GetToken()).GetTrack()) // whose width is not in the distance
	publish(apiv1.SnapshotState_SNAPSHOT_STATE_PAUSED)
	drawn("paused")
	if err := e.finish(t, token, r.GetId(), chunks, time.Now()); err != nil {
		t.Fatal(err)
	}
	drawn("finished")
	// The distance changes with the line it belongs to.
	p := e.getProfile(t, token)
	p.Privacy.StartHideM = 1000
	if _, err := e.saveProfile(token, newID(t), p, p.GetUpdatedAt()); err != nil {
		t.Fatal(err)
	}
	if less := drawn("tightened"); less == 0 || less > live-400 {
		t.Fatalf("a line of %.0f m, before %.0f m", less, live)
	}
	p = e.getProfile(t, token)
	p.Privacy.StartHideM = 5000
	if _, err := e.saveProfile(token, newID(t), p, p.GetUpdatedAt()); err != nil {
		t.Fatal(err)
	}
	if m := drawn("nothing to show"); m != 0 {
		t.Fatalf("a line of %.0f m", m)
	}
}

// TestDistanceLeavesOutTheHiddenMiddle: the ride passes its hidden start on the way. The two lines on either side of it
// count, the way between them does not.
func TestDistanceLeavesOutTheHiddenMiddle(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-20*time.Minute))
	link := e.mustMint(t, token, r, true)
	e.upload(t, token, r.GetId(), 0, ridden(0, -300, 300))
	if err := e.publish(token, r.GetId(), fix(300)); err != nil {
		t.Fatal(err)
	}
	got := e.mustShared(t, link.GetToken())
	trk := got.GetTrack()
	a, b := hole(t, trk)
	m, want := got.GetSnapshot().GetDistanceM(), lineM(trk)
	if math.Abs(m-want) > 0.01 {
		t.Fatalf("%.0f m, want the %.0f m of the lines", m, want)
	}
	if hidden := track.Distance(a, b); hidden < 1000 {
		t.Fatalf("%.0f m are hidden on the way: the test does not exercise the rule", hidden)
	}
}

// TestDistanceIsNotTheSensorsAtTheLastPointDrawn: the samples' own distance holds the hidden start.
func TestDistanceIsNotTheSensorsAtTheLastPointDrawn(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-20*time.Minute))
	link := e.mustMint(t, token, r, true)
	ride := ridden(0, 400)
	for i, s := range ride {
		s.Distance = proto.Float64(float64(i) * 11.12)
	}
	e.upload(t, token, r.GetId(), 0, ride)
	if err := e.publish(token, r.GetId(), fix(400)); err != nil {
		t.Fatal(err)
	}
	got := e.mustShared(t, link.GetToken())
	trk := got.GetTrack()
	line := track.Distance(pt(trk[0]), pt(trk[len(trk)-1])) // a straight road
	sensor := track.Distance(pt(trk[0]), track.Point{Lat: 4.6, Lon: -74.1}) + line
	if m := got.GetSnapshot().GetDistanceM(); math.Abs(m-line) > 1 || sensor-line < 500 {
		t.Fatalf("%.0f m, want the %.0f m of the line; the sensor had %.0f m there", m, line, sensor)
	}
}

// TestSharedRideNeverShowsLivePosition: with location the rider's position is never sent as such; the track,
// including the latest snapshot's position, stops the end distance of path short of it.
func TestSharedRideNeverShowsLivePosition(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-10*time.Minute))
	e.record(t, token, r, 300) // fixes every ~11 m north, 0..299
	link := e.mustMint(t, token, r, true)
	if err := e.publish(token, r.GetId(), fix(299)); err != nil {
		t.Fatal(err)
	}
	before := e.mustShared(t, link.GetToken())
	if err := e.publish(token, r.GetId(), fix(400)); err != nil { // 100 s further north than the last chunk
		t.Fatal(err)
	}
	got := e.mustShared(t, link.GetToken())
	if got.GetSnapshot().Lat != nil || got.GetSnapshot().Lon != nil {
		t.Fatal("the snapshot's position is sent")
	}
	trk := got.GetTrack()
	if len(trk) <= len(before.GetTrack()) {
		t.Fatalf("the snapshot position did not extend the track: %d then %d points", len(before.GetTrack()), len(trk))
	}
	rider := track.Point{Lat: fix(400).GetLat(), Lon: fix(400).GetLon()}
	if d := track.Distance(pt(trk[len(trk)-1]), rider); d < 500 {
		t.Fatalf("the track ends %.0f m from the rider, want at least 500", d)
	}
}

// standing is the snapshot a paused phone goes on publishing: the last second recorded at p, without its live figures.
func standing(p track.Point) *apiv1.Snapshot {
	return &apiv1.Snapshot{RideTimeS: p.T / 1000, TMs: p.T, DistanceM: proto.Float64(1234),
		Lat: proto.Float64(p.Lat), Lon: proto.Float64(p.Lon), Accuracy: proto.Float32(5),
		State: apiv1.SnapshotState_SNAPSHOT_STATE_PAUSED.Enum()}
}

// TestPausedRiderStaysHidden: a viewer learns that the rider stands still and not where, out on the road, with the
// last chunk still on the phone, and back at the start.
func TestPausedRiderStaysHidden(t *testing.T) {
	start := track.Point{Lat: 4.6, Lon: -74.1}
	north := func(seconds ...int) []track.Point {
		var out []track.Point
		for i, k := range seconds {
			out = append(out, track.Point{Lat: 4.6 + float64(k)*1e-4, Lon: -74.1, T: uint32(i * 1000)})
		}
		return out
	}
	var out, home []int
	for k := range 300 { // ~11 m a second
		out = append(out, k)
	}
	home = append(home, out[:180]...)
	for k := 178; k >= 9; k-- { // ends ~100 m from the start
		home = append(home, k)
	}
	for name, c := range map[string]struct {
		ride     []track.Point
		uploaded int
		hides    bool // the privacy distances leave part of this track to draw
	}{
		"on the road":             {north(out...), 300, true},
		"the last chunk queued":   {north(out...), 240, true},
		"at the start again":      {north(home...), len(home), true},
		"before leaving it":       {north(out[:30]...), 30, false},
		"nothing uploaded so far": {north(out...), 0, false},
	} {
		t.Run(name, func(t *testing.T) {
			e := newEnv(t)
			_, token := e.signIn(t, "rider1", "rider")
			r := newRide(t, time.Now().Add(-10*time.Minute))
			link := e.mustMint(t, token, r, true)
			for seq := 0; seq*60 < c.uploaded; seq++ {
				var chunk []*apiv1.Sample
				for _, p := range c.ride[seq*60 : min(c.uploaded, seq*60+60)] {
					chunk = append(chunk, &apiv1.Sample{TMs: p.T, Lat: proto.Float64(p.Lat), Lon: proto.Float64(p.Lon), Accuracy: proto.Float32(5)})
				}
				if _, err := e.client.AppendRideChunk(context.Background(), keyed(token, newID(t),
					&apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: uint32(seq), Samples: chunk})); err != nil {
					t.Fatal(err)
				}
			}
			at := c.ride[len(c.ride)-1]
			var first *apiv1.GetSharedRideResponse
			for range 3 { // every 5 s for as long as the pause lasts
				if err := e.publish(token, r.GetId(), standing(at)); err != nil {
					t.Fatal(err)
				}
				got := e.mustShared(t, link.GetToken())
				snap := got.GetSnapshot()
				if snap.GetState() != apiv1.SnapshotState_SNAPSHOT_STATE_PAUSED || snap.GetTMs() != at.T {
					t.Fatalf("snapshot %v, want paused at %d ms", snap, at.T)
				}
				if snap.Lat != nil || snap.Lon != nil || snap.Accuracy != nil {
					t.Fatal("the position of a standing rider is sent")
				}
				if (len(got.GetTrack()) > 0) != c.hides {
					t.Fatalf("%d track points", len(got.GetTrack()))
				}
				for _, p := range got.GetTrack() {
					if d := track.Distance(pt(p), at); d < 500 {
						t.Fatalf("drawn %.0f m from where the rider stands, want at least 500", d)
					}
					if d := track.Distance(pt(p), start); d < 500 {
						t.Fatalf("drawn %.0f m from the start, want at least 500", d)
					}
				}
				if first == nil {
					first = got
				}
				if !slices.EqualFunc(got.GetTrack(), first.GetTrack(), func(a, b *apiv1.TrackPoint) bool { return proto.Equal(a, b) }) {
					t.Fatal("the track changes while the rider stands still")
				}
			}
		})
	}
}

// upload sends the samples as chunks of 60 from seq on, and returns the next seq.
func (e env) upload(t *testing.T, token, rideID string, seq uint32, samples []*apiv1.Sample) uint32 {
	t.Helper()
	for chunk := range slices.Chunk(samples, 60) {
		if _, err := e.client.AppendRideChunk(context.Background(), keyed(token, newID(t),
			&apiv1.AppendRideChunkRequest{RideId: rideID, Seq: seq, Samples: chunk})); err != nil {
			t.Fatal(err)
		}
		seq++
	}
	return seq
}

// TestNoFixDoesNotUncoverTheRider: the rider passed home on the way out and is back there, where the phone has no fix.
// While the last chunk is late, snapshots without a drawable position do not move the hidden end back along the ride.
func TestNoFixDoesNotUncoverTheRider(t *testing.T) {
	const home = 200 // of ~11 m each from the start; the ride turns at 400
	var ride []*apiv1.Sample
	add := func(k int, fix bool) {
		s := &apiv1.Sample{TMs: uint32(len(ride) * 1000)}
		if fix {
			s.Lat, s.Lon, s.Accuracy = proto.Float64(4.6+float64(k)*1e-4), proto.Float64(-74.1), proto.Float32(5)
		}
		ride = append(ride, s)
	}
	for k := range 400 {
		add(k, true)
	}
	for k := 400; k >= home; k-- {
		add(k, true)
	}
	last := ride[len(ride)-1]
	for range 5 {
		add(home, false)
	}
	at := track.Point{Lat: last.GetLat(), Lon: last.GetLon()}
	rough := func(s *apiv1.Snapshot) {
		s.Lat, s.Lon, s.Accuracy = proto.Float64(4.63), proto.Float64(-74.1), proto.Float32(80)
	}
	for _, late := range []int{30, 54, 120} {
		for name, c := range map[string]struct {
			state apiv1.SnapshotState
			with  func(*apiv1.Snapshot)
		}{
			"paused":                {apiv1.SnapshotState_SNAPSHOT_STATE_PAUSED, nil},
			"recording":             {apiv1.SnapshotState_SNAPSHOT_STATE_RECORDING, nil},
			"paused, a rough fix":   {apiv1.SnapshotState_SNAPSHOT_STATE_PAUSED, rough},
			"an app from before it": {apiv1.SnapshotState_SNAPSHOT_STATE_UNSPECIFIED, nil},
		} {
			t.Run(fmt.Sprintf("%s, %d s late", name, late), func(t *testing.T) {
				e := newEnv(t)
				_, token := e.signIn(t, "rider1", "rider")
				r := newRide(t, time.Now().Add(-20*time.Minute))
				link := e.mustMint(t, token, r, true)
				look := func(when string) {
					t.Helper()
					trk := e.mustShared(t, link.GetToken()).GetTrack()
					if len(trk) == 0 {
						t.Fatalf("%s: no track, the test does not exercise the rule", when)
					}
					near := math.Inf(1)
					for _, p := range trk {
						near = min(near, track.Distance(pt(p), at))
					}
					if near < 500 {
						t.Fatalf("%s: drawn %.0f m from where the rider is, want at least 500", when, near)
					}
				}
				chunks := e.upload(t, token, r.GetId(), 0, ride[:len(ride)-late])
				if err := e.publish(token, r.GetId(), &apiv1.Snapshot{TMs: last.TMs, Lat: last.Lat, Lon: last.Lon, Accuracy: last.Accuracy,
					State: apiv1.SnapshotState_SNAPSHOT_STATE_RECORDING.Enum()}); err != nil {
					t.Fatal(err)
				}
				look("at the last fix")
				for range 3 {
					snap := &apiv1.Snapshot{TMs: ride[len(ride)-1].TMs, State: c.state.Enum()}
					if c.with != nil {
						c.with(snap)
					}
					if err := e.publish(token, r.GetId(), snap); err != nil {
						t.Fatal(err)
					}
					look("without a fix")
				}
				e.upload(t, token, r.GetId(), chunks, ride[len(ride)-late:])
				look("all uploaded")
			})
		}
	}
}

// TestPauseWithoutFixKeepsItsTime: a pause minutes after the last fix keeps the position known and says when it began.
func TestPauseWithoutFixKeepsItsTime(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-10*time.Minute))
	link := e.mustMint(t, token, r, true)
	for _, snap := range []*apiv1.Snapshot{fix(100), {TMs: 400_000, State: apiv1.SnapshotState_SNAPSHOT_STATE_PAUSED.Enum()}} {
		if err := e.publish(token, r.GetId(), snap); err != nil {
			t.Fatal(err)
		}
	}
	got := e.mustShared(t, link.GetToken()).GetSnapshot()
	if got.GetTMs() != 400_000 {
		t.Fatalf("paused at %d ms, want 400000", got.GetTMs())
	}
	if got.Lat != nil || got.PositionTMs != nil {
		t.Fatal("the answer has the position or its time")
	}
}

// ridden is a ride on one straight road north, ~11 m each second, over the places given as seconds from its start.
func ridden(places ...int) []*apiv1.Sample {
	var out []*apiv1.Sample
	at := places[0]
	add := func() {
		out = append(out, &apiv1.Sample{TMs: uint32(len(out) * 1000), Lat: proto.Float64(4.6 + float64(at)*1e-4), Lon: proto.Float64(-74.1), Accuracy: proto.Float32(5)})
	}
	add()
	for _, to := range places[1:] {
		for at != to {
			if at < to {
				at++
			} else {
				at--
			}
			add()
		}
	}
	return out
}

// hole returns the two marks on either side of the first break in the track.
func hole(t *testing.T, trk []*apiv1.TrackPoint) (track.Point, track.Point) {
	t.Helper()
	for i, p := range trk {
		if p.GetBreakBefore() {
			return pt(trk[i-1]), pt(p)
		}
	}
	t.Fatalf("no hole in %d points", len(trk))
	return track.Point{}, track.Point{}
}

// TestHoleDoesNotPointAtTheHiddenPlace: a rider who stops at a place passed on the way out, or passes the start again,
// leaves a hole in the line. Over many places its middle is spread evenly over both sides of them, up to 175 m off.
func TestHoleDoesNotPointAtTheHiddenPlace(t *testing.T) {
	const places = 60
	for name, c := range map[string]struct {
		ride  func(from int) []*apiv1.Sample
		place func([]*apiv1.Sample) *apiv1.Sample
	}{
		// 4.4 km out and 2.2 km back; from the start 2.2 km south, and north through it for 4.4 km.
		"end":   {func(from int) []*apiv1.Sample { return ridden(from, from+400, from+200) }, func(s []*apiv1.Sample) *apiv1.Sample { return s[len(s)-1] }},
		"start": {func(from int) []*apiv1.Sample { return ridden(from, from-200, from+200) }, func(s []*apiv1.Sample) *apiv1.Sample { return s[0] }},
	} {
		t.Run(name, func(t *testing.T) {
			e := newEnv(t)
			_, token := e.signIn(t, "rider1", "rider")
			south, near := 0, 0
			var sum float64
			for i := range places {
				ride := c.ride(40 * i)
				place := pt(&apiv1.TrackPoint{Lat: c.place(ride).GetLat(), Lon: c.place(ride).GetLon()})
				r := newRide(t, time.Now().Add(-20*time.Minute))
				link := e.mustMint(t, token, r, true)
				e.upload(t, token, r.GetId(), 0, ride)
				e.publishAt(t, token, r.GetId(), ride[len(ride)-1])
				a, b := hole(t, e.mustShared(t, link.GetToken()).GetTrack())
				middle := track.Point{Lat: (a.Lat + b.Lat) / 2, Lon: (a.Lon + b.Lon) / 2}
				off := track.Distance(middle, place)
				if off > 186 { // half a square and its margin, and the marks' own 11 m
					t.Fatalf("the hole's middle lies %.0f m from the place, want at most 175", off)
				}
				if min(track.Distance(a, place), track.Distance(b, place)) < 500 {
					t.Fatal("the hole ends within the distance of the place")
				}
				if middle.Lat < place.Lat {
					south++
				}
				if off < 25 {
					near++
				}
				sum += off
			}
			// On a road north the middle lies 75 m off on average, half of them south, one in six within 25 m.
			if mean := sum / places; mean < 65 || south < 25 || south > 35 || near > 15 {
				t.Fatalf("over %d places the hole's middle lies %.0f m from them on average, %d within 25 m, %d on their south side", places, mean, near, south)
			}
		})
	}
}

// TestHiddenCircleStaysForTheRide: a viewer sees the same hole before, during and after a pause, on every link, after
// Finish, and from a server that was started again.
func TestHiddenCircleStaysForTheRide(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-20*time.Minute))
	link := e.mustMint(t, token, r, true)
	ride := ridden(0, 400, 200)
	chunks := e.upload(t, token, r.GetId(), 0, ride)
	e.publishAt(t, token, r.GetId(), ride[len(ride)-1])
	a, b := hole(t, e.mustShared(t, link.GetToken()).GetTrack())
	same := func(when string, got *apiv1.GetSharedRideResponse) {
		t.Helper()
		if c, d := hole(t, got.GetTrack()); a != c || b != d {
			t.Fatalf("%s: the hole lies from %v to %v, before from %v to %v", when, c, d, a, b)
		}
	}
	last := ride[len(ride)-1]
	for _, state := range []apiv1.SnapshotState{apiv1.SnapshotState_SNAPSHOT_STATE_RECORDING, apiv1.SnapshotState_SNAPSHOT_STATE_PAUSED,
		apiv1.SnapshotState_SNAPSHOT_STATE_PAUSED, apiv1.SnapshotState_SNAPSHOT_STATE_RECORDING} {
		snap := &apiv1.Snapshot{TMs: last.TMs, Lat: last.Lat, Lon: last.Lon, Accuracy: last.Accuracy, State: state.Enum()}
		if err := e.publish(token, r.GetId(), snap); err != nil {
			t.Fatal(err)
		}
		same(state.String(), e.mustShared(t, link.GetToken()))
	}
	same("another link", e.mustShared(t, e.mustMint(t, token, r, true).GetToken()))
	if err := e.finish(t, token, r.GetId(), chunks, time.Now()); err != nil {
		t.Fatal(err)
	}
	same("finished", e.mustShared(t, link.GetToken()))
	again := service.New(e.db, slog.New(slog.NewJSONHandler(io.Discard, nil)))
	res, err := again.GetSharedRide(context.Background(), connect.NewRequest(&apiv1.GetSharedRideRequest{Token: link.GetToken()}))
	if err != nil {
		t.Fatal(err)
	}
	same("started again", res.Msg)
}

// TestSharedTrackBreaksAtHiddenStart: a ride that comes back through its start reaches the viewer as two lines.
func TestSharedTrackBreaksAtHiddenStart(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-10*time.Minute))
	if _, err := e.client.CreateRide(context.Background(), keyed(token, newID(t), r)); err != nil {
		t.Fatal(err)
	}
	// About 1.7 km north, back through the start, then 1.7 km south: a fix every ~11 m.
	var offsets []int
	for k := 0; k <= 150; k++ {
		offsets = append(offsets, k)
	}
	for k := 149; k >= -150; k-- {
		offsets = append(offsets, k)
	}
	var all []*apiv1.Sample
	for i, k := range offsets {
		all = append(all, &apiv1.Sample{TMs: uint32(i * 1000), Lat: proto.Float64(4.6 + float64(k)*1e-4), Lon: proto.Float64(-74.1)})
	}
	for seq := 0; seq*60 < len(all); seq++ {
		_, err := e.client.AppendRideChunk(context.Background(), keyed(token, newID(t),
			&apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: uint32(seq), Samples: all[seq*60 : min(len(all), seq*60+60)]}))
		if err != nil {
			t.Fatal(err)
		}
	}
	link := e.mustMint(t, token, r, true)
	e.publishAt(t, token, r.GetId(), all[len(all)-1])
	trk := e.mustShared(t, link.GetToken()).GetTrack()
	breaks := 0
	for i, q := range trk {
		if q.GetBreakBefore() {
			breaks++
			if i == 0 {
				t.Fatal("the first point carries a break")
			}
			if q.GetLat() >= 4.6 {
				t.Fatalf("break at lat %v, want on the way south", q.GetLat())
			}
		}
	}
	if breaks != 1 {
		t.Fatalf("%d breaks, want 1", breaks)
	}
}

// lastLat returns the latitude of the track's last point, or 0 for an empty track.
func lastLat(trk []*apiv1.TrackPoint) float64 {
	if len(trk) == 0 {
		return 0
	}
	return trk[len(trk)-1].GetLat()
}

// TestSharedTrackIgnoresStaleSnapshot: chunks uploaded after the last snapshot (the phone was offline) put the
// snapshot behind them; it must not lift the end hiding off the chunk path.
func TestSharedTrackIgnoresStaleSnapshot(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-10*time.Minute))
	e.record(t, token, r, 300) // ~11 m a second north, 0..299
	link := e.mustMint(t, token, r, true)
	if err := e.publish(token, r.GetId(), fix(299)); err != nil {
		t.Fatal(err)
	}
	without := lastLat(e.mustShared(t, link.GetToken()).GetTrack())
	lastFix := track.Point{Lat: 4.6 + 299*1e-4, Lon: -74.1}
	if d := track.Distance(track.Point{Lat: without, Lon: -74.1}, lastFix); d < 500 {
		t.Fatalf("at the last fix the track ends %.0f m before it", d)
	}
	for name, snap := range map[string]*apiv1.Snapshot{
		"behind the chunks": fix(100),
		"rough":             func() *apiv1.Snapshot { s := fix(400); s.Accuracy = proto.Float32(31); return s }(),
	} {
		if err := e.publish(token, r.GetId(), snap); err != nil {
			t.Fatal(err)
		}
		if got := lastLat(e.mustShared(t, link.GetToken()).GetTrack()); got != without {
			t.Fatalf("%s: the track ends at %v, want %v (the chunk path's own end hiding)", name, got, without)
		}
	}
	// A fresh, accurate snapshot extends it.
	if err := e.publish(token, r.GetId(), fix(400)); err != nil {
		t.Fatal(err)
	}
	if got := lastLat(e.mustShared(t, link.GetToken()).GetTrack()); got <= without {
		t.Fatalf("a fresh snapshot did not extend the track: %v, before %v", got, without)
	}
}

// TestSharedTrackDrawsContiguousChunksOnly: a chunk refused or still queued must not move the start circle or the end.
func TestSharedTrackDrawsContiguousChunksOnly(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-10*time.Minute))
	if _, err := e.client.CreateRide(context.Background(), keyed(token, newID(t), r)); err != nil {
		t.Fatal(err)
	}
	link := e.mustMint(t, token, r, true)
	if err := e.publish(token, r.GetId(), fix(1)); err != nil { // older than every chunk drawn
		t.Fatal(err)
	}
	appendSeq := func(seq int) {
		t.Helper()
		_, err := e.client.AppendRideChunk(context.Background(), keyed(token, newID(t),
			&apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: uint32(seq), Samples: samples(seq*60, 60)}))
		if err != nil {
			t.Fatal(err)
		}
	}
	for _, seq := range []int{1, 2, 3, 4} {
		appendSeq(seq)
	}
	if trk := e.mustShared(t, link.GetToken()).GetTrack(); len(trk) != 0 {
		t.Fatalf("seq 0 absent: %d points drawn, want none", len(trk))
	}
	appendSeq(0)
	full := lastLat(e.mustShared(t, link.GetToken()).GetTrack())
	if full == 0 {
		t.Fatal("nothing drawn with chunks 0..4")
	}
	appendSeq(6) // 5 missing: 6 is not drawn
	if got := lastLat(e.mustShared(t, link.GetToken()).GetTrack()); got != full {
		t.Fatalf("a chunk after a gap moved the end: %v, want %v", got, full)
	}
	appendSeq(5)
	if got := lastLat(e.mustShared(t, link.GetToken()).GetTrack()); got <= full {
		t.Fatalf("filling the gap did not extend the track: %v, before %v", got, full)
	}
}

func TestSharedRideShowsOneRideOnly(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	a := newRide(t, time.Now().Add(-2*time.Hour))
	b := newRide(t, time.Now().Add(-time.Hour))
	b.Kind = apiv1.RideKind_RIDE_KIND_STATIC
	e.record(t, token, a, 300)
	e.record(t, token, b, 180)
	la, lb := e.mustMint(t, token, a, true), e.mustMint(t, token, b, true)
	for id, last := range map[string]int{a.GetId(): 299, b.GetId(): 179} {
		if err := e.publish(token, id, fix(last)); err != nil {
			t.Fatal(err)
		}
	}
	ga, gb := e.mustShared(t, la.GetToken()), e.mustShared(t, lb.GetToken())
	if !ga.GetStartedAt().AsTime().Equal(a.GetStartedAt().AsTime().Truncate(time.Second)) || ga.GetKind() != apiv1.RideKind_RIDE_KIND_ROUTE {
		t.Fatalf("link a answers %v", ga)
	}
	if !gb.GetStartedAt().AsTime().Equal(b.GetStartedAt().AsTime().Truncate(time.Second)) || gb.GetKind() != apiv1.RideKind_RIDE_KIND_STATIC {
		t.Fatalf("link b answers %v", gb)
	}
	// Ride a is 300 s (~3.3 km), ride b 180 s (~2 km): each track is its own ride's length.
	if len(ga.GetTrack()) == len(gb.GetTrack()) || len(ga.GetTrack()) == 0 || len(gb.GetTrack()) == 0 {
		t.Fatalf("tracks %d and %d points", len(ga.GetTrack()), len(gb.GetTrack()))
	}
}

func TestTighterPrivacyAppliesToExistingLink(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-10*time.Minute))
	e.record(t, token, r, 400) // ~4.4 km north
	link := e.mustMint(t, token, r, true)
	if err := e.publish(token, r.GetId(), fix(399)); err != nil {
		t.Fatal(err)
	}
	first := e.mustShared(t, link.GetToken()).GetTrack()
	if len(first) == 0 {
		t.Fatal("nothing drawn under the defaults")
	}
	p := e.getProfile(t, token)
	p.Privacy.StartHideM, p.Privacy.EndHideM = 1200, 800
	if _, err := e.saveProfile(token, newID(t), p, p.GetUpdatedAt()); err != nil {
		t.Fatal(err)
	}
	second := e.mustShared(t, link.GetToken()).GetTrack()
	if len(second) == 0 || len(second) >= len(first) {
		t.Fatalf("%d points then %d, want fewer but some", len(first), len(second))
	}
	start := track.Point{Lat: 4.6, Lon: -74.1}
	for _, q := range second {
		if track.Distance(start, pt(q)) <= 1200 {
			t.Fatal("a point within the tightened start distance is drawn")
		}
	}
	// Tighter still: the ride is now shorter than the two distances together.
	p = e.getProfile(t, token)
	p.Privacy.StartHideM, p.Privacy.EndHideM = 5000, 5000
	if _, err := e.saveProfile(token, newID(t), p, p.GetUpdatedAt()); err != nil {
		t.Fatal(err)
	}
	if got := e.mustShared(t, link.GetToken()).GetTrack(); len(got) != 0 {
		t.Fatalf("%d points drawn for a ride shorter than start + end", len(got))
	}
}

func TestSharedTrackFollowsNewChunks(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-10*time.Minute))
	e.record(t, token, r, 180)
	link := e.mustMint(t, token, r, true)
	if err := e.publish(token, r.GetId(), fix(179)); err != nil {
		t.Fatal(err)
	}
	before := len(e.mustShared(t, link.GetToken()).GetTrack())
	if _, err := e.client.AppendRideChunk(context.Background(), keyed(token, newID(t),
		&apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: 3, Samples: samples(180, 60)})); err != nil {
		t.Fatal(err)
	}
	if after := len(e.mustShared(t, link.GetToken()).GetTrack()); after <= before {
		t.Fatalf("track %d points, then %d after a new chunk", before, after)
	}
}

func TestRevokeTwiceWithOneKey(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	link := e.mustMint(t, token, newRide(t, time.Now()), true)
	key := newID(t)
	for i := range 2 {
		res, err := e.revoke(token, key, link.GetShareId())
		if err != nil {
			t.Fatal(err)
		}
		if replayed := res.Header().Get("x-replayed") == "true"; replayed != (i == 1) {
			t.Fatalf("call %d replayed=%v", i, replayed)
		}
	}
	var at int64
	if err := e.db.Reader().QueryRow(`SELECT revoked_at FROM shares WHERE id = ?`, link.GetShareId()).Scan(&at); err != nil {
		t.Fatal(err)
	}
	// Again under a new key: still revoked, revoked_at kept.
	if _, err := e.revoke(token, newID(t), link.GetShareId()); err != nil {
		t.Fatal(err)
	}
	if n := e.count(t, `SELECT count(*) FROM shares WHERE id = ? AND revoked_at = ?`, link.GetShareId(), at); n != 1 {
		t.Fatal("revoked_at changed")
	}
	// Another rider cannot revoke it, nor an unknown id.
	_, other := e.signIn(t, "rider2", "rider")
	_, err := e.revoke(other, newID(t), link.GetShareId())
	wantRefusal(t, err, connect.CodeNotFound, "share_not_found")
	_, err = e.revoke(token, newID(t), newID(t))
	wantRefusal(t, err, connect.CodeNotFound, "share_not_found")
}

func TestPublishLiveRefusedWithoutLiveShare(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now())
	if _, err := e.client.CreateRide(context.Background(), keyed(token, newID(t), r)); err != nil {
		t.Fatal(err)
	}
	wantRefusal(t, e.publish(token, r.GetId(), fix(1)), connect.CodeNotFound, "no_live_share")
	link := e.mustMint(t, token, r, true)
	if err := e.publish(token, r.GetId(), fix(1)); err != nil {
		t.Fatal(err)
	}
	if err := e.publish(token, r.GetId(), fix(2)); err != nil {
		t.Fatal(err)
	}
	if n := e.count(t, `SELECT count(*) FROM live WHERE ride_id = ?`, r.GetId()); n != 1 {
		t.Fatalf("%d live rows, want one upserted", n)
	}
	if got := e.mustShared(t, link.GetToken()).GetSnapshot(); got.GetRideTimeS() != 2 {
		t.Fatalf("snapshot %v, want the latest", got)
	}
	// Another rider's ride, an unknown ride.
	_, other := e.signIn(t, "rider2", "rider")
	wantRefusal(t, e.publish(other, r.GetId(), fix(3)), connect.CodeNotFound, "ride_not_found")
	wantRefusal(t, e.publish(token, newID(t), fix(3)), connect.CodeNotFound, "ride_not_found")
	// Once the ride is known finished, nothing more is published.
	if _, err := e.client.EndLive(context.Background(), as(token, &apiv1.EndLiveRequest{RideId: r.GetId()})); err != nil {
		t.Fatal(err)
	}
	wantRefusal(t, e.publish(token, r.GetId(), fix(3)), connect.CodeNotFound, "no_live_share")
	// A revoked link is not live.
	r2 := newRide(t, time.Now())
	l2 := e.mustMint(t, token, r2, false)
	if _, err := e.revoke(token, newID(t), l2.GetShareId()); err != nil {
		t.Fatal(err)
	}
	wantRefusal(t, e.publish(token, r2.GetId(), fix(1)), connect.CodeNotFound, "no_live_share")
}

func TestEndLiveSetsFinishKnownAtOnce(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now())
	e.mustMint(t, token, r, false)
	end := func(tok string) error {
		_, err := e.client.EndLive(context.Background(), as(tok, &apiv1.EndLiveRequest{RideId: r.GetId()}))
		return err
	}
	if err := end(token); err != nil {
		t.Fatal(err)
	}
	if _, err := e.db.Writer().Exec(`UPDATE rides SET finish_known_at = 1000 WHERE id = ?`, r.GetId()); err != nil {
		t.Fatal(err)
	}
	if err := end(token); err != nil {
		t.Fatal(err)
	}
	if n := e.count(t, `SELECT count(*) FROM rides WHERE id = ? AND finish_known_at = 1000`, r.GetId()); n != 1 {
		t.Fatal("a second EndLive moved finish_known_at")
	}
	_, other := e.signIn(t, "rider2", "rider")
	wantRefusal(t, end(other), connect.CodeNotFound, "ride_not_found")
	// A ride the server knows finished takes no new link.
	_, err := e.mint(token, r, false)
	wantRefusal(t, err, connect.CodeFailedPrecondition, "ride_finished")
}

func TestAnonymousReachesOnlyGetSharedRide(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	calls := map[string]func() error{
		"CreateRide": func() error {
			_, err := e.client.CreateRide(ctx, connect.NewRequest(&apiv1.CreateRideRequest{}))
			return err
		},
		"AppendRideChunk": func() error {
			_, err := e.client.AppendRideChunk(ctx, connect.NewRequest(&apiv1.AppendRideChunkRequest{}))
			return err
		},
		"FinishRide": func() error {
			_, err := e.client.FinishRide(ctx, connect.NewRequest(&apiv1.FinishRideRequest{}))
			return err
		},
		"ListRides": func() error {
			_, err := e.client.ListRides(ctx, connect.NewRequest(&apiv1.ListRidesRequest{}))
			return err
		},
		"GetRideTotals": func() error {
			_, err := e.client.GetRideTotals(ctx, connect.NewRequest(&apiv1.GetRideTotalsRequest{}))
			return err
		},
		"GetRide": func() error { _, err := e.client.GetRide(ctx, connect.NewRequest(&apiv1.GetRideRequest{})); return err },
		"RenameRide": func() error {
			_, err := e.client.RenameRide(ctx, connect.NewRequest(&apiv1.RenameRideRequest{}))
			return err
		},
		"DeleteRide": func() error {
			_, err := e.client.DeleteRide(ctx, connect.NewRequest(&apiv1.DeleteRideRequest{}))
			return err
		},
		"GetProfile": func() error {
			_, err := e.client.GetProfile(ctx, connect.NewRequest(&apiv1.GetProfileRequest{}))
			return err
		},
		"SaveProfile": func() error {
			_, err := e.client.SaveProfile(ctx, connect.NewRequest(&apiv1.SaveProfileRequest{}))
			return err
		},
		"MintShare": func() error {
			_, err := e.client.MintShare(ctx, connect.NewRequest(&apiv1.MintShareRequest{}))
			return err
		},
		"ListShares": func() error {
			_, err := e.client.ListShares(ctx, connect.NewRequest(&apiv1.ListSharesRequest{}))
			return err
		},
		"RevokeShare": func() error {
			_, err := e.client.RevokeShare(ctx, connect.NewRequest(&apiv1.RevokeShareRequest{}))
			return err
		},
		"PublishLive": func() error {
			_, err := e.client.PublishLive(ctx, connect.NewRequest(&apiv1.PublishLiveRequest{}))
			return err
		},
		"EndLive": func() error { _, err := e.client.EndLive(ctx, connect.NewRequest(&apiv1.EndLiveRequest{})); return err },
	}
	var want []string
	for procedure, access := range apiv1.Methods {
		name := procedure[strings.LastIndex(procedure, "/")+1:]
		if access.Public {
			if name != "GetSharedRide" {
				t.Fatalf("%s is public", name)
			}
			continue
		}
		want = append(want, name)
	}
	var got []string
	for name, call := range calls {
		got = append(got, name)
		if err := call(); connect.CodeOf(err) != connect.CodeUnauthenticated {
			t.Fatalf("%s without credentials: %v, want unauthenticated", name, err)
		}
	}
	slices.Sort(want)
	slices.Sort(got)
	if !slices.Equal(got, want) {
		t.Fatalf("checked %v, the service has %v", got, want)
	}
	// The public one answers without credentials.
	_, err := e.shared(randomShareToken(t))
	if connect.CodeOf(err) != connect.CodeNotFound {
		t.Fatalf("GetSharedRide without credentials: %v, want not_found", err)
	}
}

// The stored snapshot keeps the rider's position until FinishRide tells that every chunk is here, and its figures for the
// grace period.
func TestFinishForgetsLivePosition(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-10*time.Minute))
	chunks := e.record(t, token, r, 300)
	link := e.mustMint(t, token, r, true)
	if err := e.publish(token, r.GetId(), fix(400)); err != nil {
		t.Fatal(err)
	}
	stored := func() *apiv1.Snapshot {
		t.Helper()
		var b []byte
		if err := e.db.Reader().QueryRow(`SELECT snapshot FROM live WHERE ride_id = ?`, r.GetId()).Scan(&b); err != nil {
			t.Fatal(err)
		}
		s := &apiv1.Snapshot{}
		if err := proto.Unmarshal(b, s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	for _, step := range []struct {
		name string
		do   func() error
		kept bool
	}{
		{"PublishLive", func() error { return nil }, true},
		{"EndLive", func() error { return e.endLive(token, r.GetId()) }, true},
		{"FinishRide", func() error { return e.finish(t, token, r.GetId(), chunks, time.Now()) }, false},
	} {
		if err := step.do(); err != nil {
			t.Fatal(err)
		}
		s := stored()
		if kept := s.Lat != nil && s.Lon != nil && s.Accuracy != nil; kept != step.kept || !kept && (s.Lat != nil || s.Lon != nil || s.Accuracy != nil) {
			t.Fatalf("the snapshot stored after %s: %v; position kept %v, want %v", step.name, s, kept, step.kept)
		}
		if s.GetHr() != 140 || s.GetRideTimeS() != 400 {
			t.Fatalf("stored snapshot after %s lost its figures: %v", step.name, s)
		}
		got := e.mustShared(t, link.GetToken()).GetSnapshot()
		if got.GetHr() != 140 || got.Lat != nil || got.Lon != nil || got.Accuracy != nil {
			t.Fatalf("the link after %s: %v, want the last figures and no position", step.name, got)
		}
	}
}

// A link with location starts without the position an earlier one left: the phone may hold the ride since then, and the
// end would be hidden round the last chunk. A link that follows the ride already keeps the position.
func TestNewLinkForgetsThePositionOfADeadOne(t *testing.T) {
	expire := func(e env, t *testing.T, _, shareID string) {
		if _, err := e.db.Writer().Exec(`UPDATE shares SET expires_at = ? WHERE id = ?`, time.Now().Unix(), shareID); err != nil {
			t.Fatal(err)
		}
	}
	revoke := func(e env, t *testing.T, token, shareID string) {
		if _, err := e.revoke(token, newID(t), shareID); err != nil {
			t.Fatal(err)
		}
	}
	for name, c := range map[string]struct {
		end  func(e env, t *testing.T, token, shareID string)
		kept bool
	}{
		"revoked":    {end: revoke},
		"expired":    {end: expire},
		"still live": {end: func(env, *testing.T, string, string) {}, kept: true},
	} {
		t.Run(name, func(t *testing.T) {
			e := newEnv(t)
			_, token := e.signIn(t, "rider1", "rider")
			r := newRide(t, time.Now().Add(-20*time.Minute))
			ride := ridden(0, 300)
			figures := e.mustMint(t, token, r, false)
			first := e.mustMint(t, token, r, true)
			e.upload(t, token, r.GetId(), 0, ride)
			if err := e.publish(token, r.GetId(), fix(300)); err != nil {
				t.Fatal(err)
			}
			c.end(e, t, token, first.GetShareId())

			e.mustMint(t, token, r, false)
			second := e.mustMint(t, token, r, true)
			got := e.mustShared(t, second.GetToken())
			if c.kept {
				if len(got.GetTrack()) == 0 {
					t.Fatalf("a second link beside a live one has no line: %v", got.GetNoTrackReason())
				}
				return
			}
			if len(got.GetTrack()) != 0 || got.GetNoTrackReason() != apiv1.NoTrackReason_NO_TRACK_REASON_NO_POSITION_YET {
				t.Fatalf("before the phone sent where it is: %d points, %v", len(got.GetTrack()), got.GetNoTrackReason())
			}
			if hr := e.mustShared(t, figures.GetToken()).GetSnapshot().GetHr(); hr != 140 {
				t.Fatalf("the other link lost its figures: heart rate %d", hr)
			}
			if err := e.publish(token, r.GetId(), fix(330)); err != nil {
				t.Fatal(err)
			}
			if got := e.mustShared(t, second.GetToken()); len(got.GetTrack()) == 0 {
				t.Fatalf("no line after the phone's first snapshot: %v", got.GetNoTrackReason())
			}
		})
	}
}

func (e env) endLive(token, rideID string) error {
	_, err := e.client.EndLive(context.Background(), as(token, &apiv1.EndLiveRequest{RideId: rideID}))
	return err
}

// nearest is how close the track comes to at, in metres.
func nearest(trk []*apiv1.TrackPoint, at *apiv1.Sample) float64 {
	near := math.Inf(1)
	for _, p := range trk {
		near = min(near, track.Distance(pt(p), track.Point{Lat: at.GetLat(), Lon: at.GetLon()}))
	}
	return near
}

// TestFinishKeepsTheEndHidden: the rider passed home on the way out and finishes there. The server hears of the finish
// before the phone has uploaded the last seconds.
func TestFinishKeepsTheEndHidden(t *testing.T) {
	ride := ridden(0, 400, 200)
	home := ride[len(ride)-1]
	for _, late := range []int{0, 30, 59, 119, 179} {
		t.Run(fmt.Sprintf("%d s late", late), func(t *testing.T) {
			e := newEnv(t)
			_, token := e.signIn(t, "rider1", "rider")
			r := newRide(t, time.Now().Add(-20*time.Minute))
			link := e.mustMint(t, token, r, true)
			look := func(when string) {
				t.Helper()
				trk := e.mustShared(t, link.GetToken()).GetTrack()
				if len(trk) == 0 {
					t.Fatalf("%s: no track, the test does not exercise the rule", when)
				}
				if near := nearest(trk, home); near < 500 {
					t.Errorf("%s: drawn %.0f m from where the ride ended, want at least 500", when, near)
				}
			}
			chunks := e.upload(t, token, r.GetId(), 0, ride[:len(ride)-late])
			if err := e.publish(token, r.GetId(), &apiv1.Snapshot{TMs: home.TMs, Lat: home.Lat, Lon: home.Lon, Accuracy: home.Accuracy}); err != nil {
				t.Fatal(err)
			}
			look("before Finish")
			if err := e.endLive(token, r.GetId()); err != nil {
				t.Fatal(err)
			}
			look("after Finish")
			if late > 0 {
				chunks = e.upload(t, token, r.GetId(), chunks, ride[len(ride)-late:])
			}
			look("all uploaded")
			if err := e.finish(t, token, r.GetId(), chunks, time.Now()); err != nil {
				t.Fatal(err)
			}
			look("the ride finished on the server")
		})
	}
}

// TestNothingIsDrawnBeforeThePositionIsKnown: a link made at home, on the way back past which the last chunks are still on
// the phone. Until a snapshot has a usable position or the ride is complete, nobody knows round what to hide the end.
func TestNothingIsDrawnBeforeThePositionIsKnown(t *testing.T) {
	ride := ridden(0, 400, 200)
	home := ride[len(ride)-1]
	const late = 120
	rough := &apiv1.Snapshot{TMs: home.TMs, DistanceM: proto.Float64(6789.25), Lat: home.Lat, Lon: home.Lon, Accuracy: proto.Float32(80)}
	good := proto.Clone(rough).(*apiv1.Snapshot)
	good.Accuracy = home.Accuracy
	for name, c := range map[string]struct {
		first *apiv1.Snapshot
		ended bool
	}{
		"no snapshot yet":                    {nil, false},
		"only a rough fix":                   {rough, false},
		"only figures":                       {&apiv1.Snapshot{TMs: home.TMs}, false},
		"finished before the first snapshot": {nil, true},
		"finished after a rough fix":         {rough, true},
	} {
		t.Run(name, func(t *testing.T) {
			e := newEnv(t)
			_, token := e.signIn(t, "rider1", "rider")
			r := newRide(t, time.Now().Add(-20*time.Minute))
			link := e.mustMint(t, token, r, true)
			chunks := e.upload(t, token, r.GetId(), 0, ride[:len(ride)-late])
			if c.first != nil {
				if err := e.publish(token, r.GetId(), c.first); err != nil {
					t.Fatal(err)
				}
			}
			if c.ended {
				if err := e.endLive(token, r.GetId()); err != nil {
					t.Fatal(err)
				}
			}
			got := e.mustShared(t, link.GetToken())
			if n := len(got.GetTrack()); n != 0 || got.GetSnapshot().GetDistanceM() != 0 {
				t.Fatalf("%d points and %v m drawn, %.0f m from the rider at the nearest", n, got.GetSnapshot().GetDistanceM(), nearest(got.GetTrack(), home))
			}
			if c.ended {
				chunks = e.upload(t, token, r.GetId(), chunks, ride[len(ride)-late:])
				if err := e.finish(t, token, r.GetId(), chunks, time.Now()); err != nil {
					t.Fatal(err)
				}
			} else if err := e.publish(token, r.GetId(), good); err != nil {
				t.Fatal(err)
			}
			trk := e.mustShared(t, link.GetToken()).GetTrack()
			if near := nearest(trk, home); len(trk) == 0 || near < 500 {
				t.Fatalf("then: %d points, %.0f m from the rider at the nearest, want at least 500", len(trk), near)
			}
		})
	}
}

// TestStandingClockKeepsTheRiderHidden: after the phone's clock was set back and the page loaded again, the ride's time
// stands still, so the position sent and the last chunk have one time. Either may be the newer: both are hidden.
func TestStandingClockKeepsTheRiderHidden(t *testing.T) {
	ride := ridden(0, 400, 200) // the clock stands from the turn on
	for _, s := range ride[400:] {
		s.TMs = ride[400].TMs
	}
	home := ride[len(ride)-1]
	for name, c := range map[string]struct {
		uploaded, published int // the first of the ride's seconds that is not
	}{
		"the last chunks queued":           {len(ride) - 120, len(ride)},
		"the last chunk queued":            {len(ride) - 30, len(ride)},
		"all uploaded":                     {len(ride), len(ride)},
		"snapshots lost since a while ago": {len(ride), len(ride) - 130},
	} {
		t.Run(name, func(t *testing.T) {
			e := newEnv(t)
			_, token := e.signIn(t, "rider1", "rider")
			r := newRide(t, time.Now().Add(-20*time.Minute))
			link := e.mustMint(t, token, r, true)
			e.upload(t, token, r.GetId(), 0, ride[:c.uploaded])
			at := ride[c.published-1]
			e.publishAt(t, token, r.GetId(), at)
			trk := e.mustShared(t, link.GetToken()).GetTrack()
			if len(trk) == 0 {
				t.Fatal("no track, the test does not exercise the rule")
			}
			if near := nearest(trk, home); near < 500 {
				t.Errorf("drawn %.0f m from the rider, want at least 500", near)
			}
			if near := nearest(trk, at); near < 500 {
				t.Errorf("drawn %.0f m from the position sent, want at least 500", near)
			}
		})
	}
}

// TestNoTrackSaysWhy: without a line to show, a link with location learns whether there may be one later, whether the ride
// is hidden whole, or whether it has no position, so far or for good. Only a complete ride is sure to get none.
func TestNoTrackSaysWhy(t *testing.T) {
	bare := func(n int, accuracy *float32) []*apiv1.Sample {
		var out []*apiv1.Sample
		for i := range n {
			s := &apiv1.Sample{TMs: uint32(i * 1000)}
			if accuracy != nil {
				s.Lat, s.Lon, s.Accuracy = proto.Float64(4.6+float64(i)*1e-4), proto.Float64(-74.1), accuracy
			}
			out = append(out, s)
		}
		return out
	}
	const notYet, hidden, noFix, none = apiv1.NoTrackReason_NO_TRACK_REASON_NOT_YET, apiv1.NoTrackReason_NO_TRACK_REASON_HIDDEN,
		apiv1.NoTrackReason_NO_TRACK_REASON_NO_FIX, apiv1.NoTrackReason_NO_TRACK_REASON_UNSPECIFIED
	const noPosition = apiv1.NoTrackReason_NO_TRACK_REASON_NO_POSITION_YET
	for name, c := range map[string]struct {
		ride           []*apiv1.Sample
		live, complete apiv1.NoTrackReason
	}{
		"shorter than the two distances": {ridden(0, 60), notYet, hidden},
		"no fix at all":                  {bare(300, nil), noPosition, noFix},
		"no accurate fix":                {bare(300, proto.Float32(80)), noPosition, noFix},
		"long enough for a line":         {ridden(0, 300), none, none},
	} {
		t.Run(name, func(t *testing.T) {
			e := newEnv(t)
			_, token := e.signIn(t, "rider1", "rider")
			r := newRide(t, time.Now().Add(-20*time.Minute))
			link, figures := e.mustMint(t, token, r, true), e.mustMint(t, token, r, false)
			look := func(when string, want apiv1.NoTrackReason) {
				t.Helper()
				got := e.mustShared(t, link.GetToken())
				if got.GetNoTrackReason() != want || (len(got.GetTrack()) == 0) != (want != none) {
					t.Fatalf("%s: %v with %d points, want %v", when, got.GetNoTrackReason(), len(got.GetTrack()), want)
				}
				if got := e.mustShared(t, figures.GetToken()).GetNoTrackReason(); got != none {
					t.Fatalf("%s: the link with the figures only says %v", when, got)
				}
			}
			look("before the first chunk", noPosition)
			chunks := e.upload(t, token, r.GetId(), 0, c.ride)
			look("before the first snapshot", noPosition)
			e.publishAt(t, token, r.GetId(), c.ride[len(c.ride)-1])
			look("live", c.live)
			if err := e.endLive(token, r.GetId()); err != nil {
				t.Fatal(err)
			}
			look("finished, the phone may hold more", c.live)
			if err := e.finish(t, token, r.GetId(), chunks, time.Now()); err != nil {
				t.Fatal(err)
			}
			look("complete", c.complete)
			look("complete, from the cache", c.complete)
		})
	}
}
