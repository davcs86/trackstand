package service_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/genproto/googleapis/rpc/errdetails"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/davcs86/trackstand/api/internal/summary"
	apiv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

var defaultSettings = &apiv1.RideSettings{WheelMm: 2105, ZoneFloors: []uint32{95, 114, 133, 152, 171}}

func newRide(t *testing.T, started time.Time) *apiv1.CreateRideRequest {
	return &apiv1.CreateRideRequest{Id: newID(t), Kind: apiv1.RideKind_RIDE_KIND_ROUTE,
		StartedAt: timestamppb.New(started), Settings: defaultSettings}
}

// samples returns n one-second samples starting at second from, each with a fix, speed and heart rate.
func samples(from, n int) []*apiv1.Sample {
	out := make([]*apiv1.Sample, n)
	for i := range out {
		s := from + i
		out[i] = &apiv1.Sample{TMs: uint32(s * 1000), Lat: proto.Float64(4.6 + float64(s)*1e-4), Lon: proto.Float64(-74.1),
			Speed: proto.Float32(7.5), Distance: proto.Float64(7.5 * float64(s+1)), Hr: proto.Uint32(uint32(100 + s%80))}
	}
	return out
}

func keyed[T any](token, key string, msg *T) *connect.Request[T] {
	req := as(token, msg)
	req.Header().Set("Idempotency-Key", key)
	return req
}

func (e env) count(t *testing.T, query string, args ...any) int {
	t.Helper()
	var n int
	if err := e.db.Reader().QueryRowContext(context.Background(), query, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// record creates r and appends chunks of 60 samples covering n seconds; it returns the chunk count.
func (e env) record(t *testing.T, token string, r *apiv1.CreateRideRequest, n int) uint32 {
	t.Helper()
	ctx := context.Background()
	if _, err := e.client.CreateRide(ctx, keyed(token, newID(t), r)); err != nil {
		t.Fatal(err)
	}
	var seq uint32
	for from := 0; from < n; from += 60 {
		_, err := e.client.AppendRideChunk(ctx, keyed(token, newID(t),
			&apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: seq, Samples: samples(from, min(60, n-from))}))
		if err != nil {
			t.Fatal(err)
		}
		seq++
	}
	return seq
}

func (e env) finish(t *testing.T, token, rideID string, chunks uint32, ended time.Time) error {
	t.Helper()
	_, err := e.client.FinishRide(context.Background(), keyed(token, newID(t),
		&apiv1.FinishRideRequest{RideId: rideID, ChunkCount: chunks, EndedAt: timestamppb.New(ended)}))
	return err
}

func wantRefusal(t *testing.T, err error, code connect.Code, name string) {
	t.Helper()
	var ce *connect.Error
	if !errors.As(err, &ce) || ce.Code() != code || ce.Message() != name {
		t.Fatalf("err %v, want %v %s", err, code, name)
	}
}

// fieldOf returns the field a refusal names in its google.rpc.BadRequest detail, or "".
func fieldOf(t *testing.T, err error) string {
	t.Helper()
	var ce *connect.Error
	if !errors.As(err, &ce) {
		return ""
	}
	for _, d := range ce.Details() {
		v, derr := d.Value()
		if br, ok := v.(*errdetails.BadRequest); derr == nil && ok && len(br.GetFieldViolations()) == 1 {
			return br.GetFieldViolations()[0].GetField()
		}
	}
	return ""
}

func TestEachOutboxRPCTwiceWithOneKeyMakesOneRow(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	ctx := context.Background()
	r := newRide(t, time.Now().Add(-time.Hour))
	tables := []string{"rides", "ride_chunks", "idempotency_keys"}
	twice := func(name string, call func(key string) (connect.AnyResponse, error)) {
		key := newID(t)
		before := map[string]int{}
		for _, tb := range tables {
			before[tb] = e.count(t, `SELECT count(*) FROM `+tb)
		}
		var answers []connect.AnyResponse
		for range 2 {
			res, err := call(key)
			if err != nil {
				t.Fatalf("%s: %v", name, err)
			}
			answers = append(answers, res)
		}
		if answers[1].Header().Get("x-replayed") != "true" {
			t.Fatalf("%s: the second call ran the method again", name)
		}
		if !proto.Equal(answers[0].Any().(proto.Message), answers[1].Any().(proto.Message)) {
			t.Fatalf("%s: answers differ", name)
		}
		after := map[string]int{}
		for _, tb := range tables {
			after[tb] = e.count(t, `SELECT count(*) FROM `+tb)
		}
		want := map[string]int{"rides": before["rides"], "ride_chunks": before["ride_chunks"], "idempotency_keys": before["idempotency_keys"] + 1}
		switch name {
		case "CreateRide":
			want["rides"]++
		case "AppendRideChunk":
			want["ride_chunks"]++
		}
		for _, tb := range tables {
			if after[tb] != want[tb] {
				t.Fatalf("%s: %s has %d rows, want %d", name, tb, after[tb], want[tb])
			}
		}
	}
	twice("CreateRide", func(key string) (connect.AnyResponse, error) {
		return e.client.CreateRide(ctx, keyed(token, key, r))
	})
	twice("AppendRideChunk", func(key string) (connect.AnyResponse, error) {
		return e.client.AppendRideChunk(ctx, keyed(token, key, &apiv1.AppendRideChunkRequest{RideId: r.GetId(), Samples: samples(0, 60)}))
	})
	finish := &apiv1.FinishRideRequest{RideId: r.GetId(), ChunkCount: 1, EndedAt: timestamppb.Now()}
	twice("FinishRide", func(key string) (connect.AnyResponse, error) {
		return e.client.FinishRide(ctx, keyed(token, key, finish))
	})
	if n := e.count(t, `SELECT count(*) FROM rides WHERE status = 'finished'`); n != 1 {
		t.Fatalf("%d finished rides, want 1", n)
	}
}

func TestCreateRideAgainWithNewKeySucceeds(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now())
	for i := range 2 {
		if _, err := e.client.CreateRide(context.Background(), keyed(token, newID(t), r)); err != nil {
			t.Fatalf("call %d: %v", i, err)
		}
	}
	if n := e.count(t, `SELECT count(*) FROM rides`); n != 1 {
		t.Fatalf("%d rides, want 1", n)
	}
}

func TestAppendSameChunkAgainSucceeds(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now())
	e.record(t, token, r, 60)
	again := &apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: 0, Samples: samples(0, 60)}
	if _, err := e.client.AppendRideChunk(context.Background(), keyed(token, newID(t), again)); err != nil {
		t.Fatal(err)
	}
	// A row whose stored hash came from another encoding but whose samples are equal is the same content.
	if _, err := e.db.Writer().Exec(`UPDATE ride_chunks SET content_hash = zeroblob(32)`); err != nil {
		t.Fatal(err)
	}
	if _, err := e.client.AppendRideChunk(context.Background(), keyed(token, newID(t), again)); err != nil {
		t.Fatalf("equal samples under a different stored hash: %v", err)
	}
	if n := e.count(t, `SELECT count(*) FROM ride_chunks`); n != 1 {
		t.Fatalf("%d chunks, want 1", n)
	}
}

func TestAppendDifferentContentSameSeqIsChunkConflict(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now())
	e.record(t, token, r, 60)
	other := samples(0, 60)
	other[59].Hr = proto.Uint32(181)
	_, err := e.client.AppendRideChunk(context.Background(), keyed(token, newID(t),
		&apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: 0, Samples: other}))
	wantRefusal(t, err, connect.CodeFailedPrecondition, "chunk_conflict")
	// The hash mismatches and the decoded samples differ too.
	if _, err := e.db.Writer().Exec(`UPDATE ride_chunks SET content_hash = zeroblob(32)`); err != nil {
		t.Fatal(err)
	}
	_, err = e.client.AppendRideChunk(context.Background(), keyed(token, newID(t),
		&apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: 0, Samples: other}))
	wantRefusal(t, err, connect.CodeFailedPrecondition, "chunk_conflict")
}

func TestFinishWithMissingSeqIsRefusedAndRideStaysRecording(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	ctx := context.Background()
	r := newRide(t, time.Now())
	if _, err := e.client.CreateRide(ctx, keyed(token, newID(t), r)); err != nil {
		t.Fatal(err)
	}
	for _, seq := range []uint32{0, 2} {
		if _, err := e.client.AppendRideChunk(ctx, keyed(token, newID(t),
			&apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: seq, Samples: samples(int(seq)*60, 60)})); err != nil {
			t.Fatal(err)
		}
	}
	err := e.finish(t, token, r.GetId(), 3, time.Now())
	wantRefusal(t, err, connect.CodeFailedPrecondition, "missing_chunks")
	if f := fieldOf(t, err); f != "chunk_count" {
		t.Fatalf("missing_chunks names field %q, want chunk_count", f)
	}
	if n := e.count(t, `SELECT count(*) FROM rides WHERE status = 'recording' AND summary IS NULL AND finish_known_at IS NULL`); n != 1 {
		t.Fatal("the refused finish changed the ride")
	}
}

type sharedRide struct {
	settings *apiv1.RideSettings
	samples  []*apiv1.Sample
}

func loadSharedRide(t *testing.T, name string) sharedRide {
	t.Helper()
	b, err := os.ReadFile("../../../testdata/rides/" + name)
	if err != nil {
		t.Fatal(err)
	}
	var raw struct {
		Settings json.RawMessage
		Samples  []json.RawMessage
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		t.Fatal(err)
	}
	r := sharedRide{settings: &apiv1.RideSettings{}}
	if err := protojson.Unmarshal(raw.Settings, r.settings); err != nil {
		t.Fatal(err)
	}
	for _, s := range raw.Samples {
		m := &apiv1.Sample{}
		if err := protojson.Unmarshal(s, m); err != nil {
			t.Fatal(err)
		}
		r.samples = append(r.samples, m)
	}
	return r
}

func TestFinishStoresSummaryEqualToSummaryCompute(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	ctx := context.Background()
	shared := loadSharedRide(t, "hr-zones.json")
	r := newRide(t, time.Now())
	r.Settings = shared.settings
	if _, err := e.client.CreateRide(ctx, keyed(token, newID(t), r)); err != nil {
		t.Fatal(err)
	}
	// Several chunks, so the summary runs over their concatenation in seq order; sent out of order.
	const per = 3
	var chunks [][]*apiv1.Sample
	for from := 0; from < len(shared.samples); from += per {
		chunks = append(chunks, shared.samples[from:min(from+per, len(shared.samples))])
	}
	for i := len(chunks) - 1; i >= 0; i-- {
		if _, err := e.client.AppendRideChunk(ctx, keyed(token, newID(t),
			&apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: uint32(i), Samples: chunks[i]})); err != nil {
			t.Fatal(err)
		}
	}
	if err := e.finish(t, token, r.GetId(), uint32(len(chunks)), time.Now()); err != nil {
		t.Fatal(err)
	}
	got, err := e.client.GetRide(ctx, as(token, &apiv1.GetRideRequest{RideId: r.GetId()}))
	if err != nil {
		t.Fatal(err)
	}
	want := summary.Compute(shared.samples, shared.settings)
	if !proto.Equal(got.Msg.GetRide().GetSummary(), want) {
		t.Fatalf("summary %v, want %v", got.Msg.GetRide().GetSummary(), want)
	}
	if got.Msg.GetRide().GetStatus() != apiv1.RideStatus_RIDE_STATUS_FINISHED {
		t.Fatalf("status %v, want finished", got.Msg.GetRide().GetStatus())
	}
	var dist float64
	var moving, elapsed uint32
	if err := e.db.Reader().QueryRow(`SELECT distance_m, moving_s, elapsed_s FROM rides`).Scan(&dist, &moving, &elapsed); err != nil {
		t.Fatal(err)
	}
	if dist != want.GetDistanceM() || moving != want.GetMovingS() || elapsed != want.GetElapsedS() {
		t.Fatalf("summed columns %v %d %d, want %v %d %d", dist, moving, elapsed, want.GetDistanceM(), want.GetMovingS(), want.GetElapsedS())
	}
}

func TestFinishSetsFinishKnownAt(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-time.Hour))
	chunks := e.record(t, token, r, 90)
	ended := time.Now().Add(-time.Minute).Truncate(time.Second)
	before := time.Now().Unix()
	if err := e.finish(t, token, r.GetId(), chunks, ended); err != nil {
		t.Fatal(err)
	}
	var known, endedAt, count int64
	if err := e.db.Reader().QueryRow(`SELECT finish_known_at, ended_at, chunk_count FROM rides`).Scan(&known, &endedAt, &count); err != nil {
		t.Fatal(err)
	}
	if known < before || known > time.Now().Unix() || endedAt != ended.Unix() || count != int64(chunks) {
		t.Fatalf("finish_known_at %d (want %d..now), ended_at %d (want %d), chunk_count %d (want %d)",
			known, before, endedAt, ended.Unix(), count, chunks)
	}
	// Finishing again (the phone's "Send again") keeps the first time the server learned it.
	if _, err := e.db.Writer().Exec(`UPDATE rides SET finish_known_at = 1`); err != nil {
		t.Fatal(err)
	}
	if err := e.finish(t, token, r.GetId(), chunks, ended); err != nil {
		t.Fatal(err)
	}
	if n := e.count(t, `SELECT finish_known_at FROM rides`); n != 1 {
		t.Fatalf("finish_known_at %d, want the earlier 1", n)
	}
}

// Another rider's ride answers exactly as an unknown id: same code, same message, no existence leak.
func TestOtherRidersRideIsNotFound(t *testing.T) {
	e := newEnv(t)
	_, owner := e.signIn(t, "owner", "rider")
	_, other := e.signIn(t, "other", "rider")
	ctx := context.Background()
	r := newRide(t, time.Now())
	chunks := e.record(t, owner, r, 60)
	unknown := newID(t)
	calls := map[string]func(t *testing.T, token, id string) error{
		"AppendRideChunk": func(t *testing.T, token, id string) error {
			_, err := e.client.AppendRideChunk(ctx, keyed(token, newID(t), &apiv1.AppendRideChunkRequest{RideId: id, Seq: 1, Samples: samples(60, 1)}))
			return err
		},
		"FinishRide": func(t *testing.T, token, id string) error { return e.finish(t, token, id, chunks, time.Now()) },
		"GetRide": func(t *testing.T, token, id string) error {
			_, err := e.client.GetRide(ctx, as(token, &apiv1.GetRideRequest{RideId: id}))
			return err
		},
		"RenameRide": func(t *testing.T, token, id string) error {
			_, err := e.client.RenameRide(ctx, as(token, &apiv1.RenameRideRequest{RideId: id, Name: "mine now"}))
			return err
		},
		"DeleteRide": func(t *testing.T, token, id string) error {
			_, err := e.client.DeleteRide(ctx, as(token, &apiv1.DeleteRideRequest{RideId: id}))
			return err
		},
	}
	for name, call := range calls {
		t.Run(name, func(t *testing.T) {
			wantRefusal(t, call(t, other, r.GetId()), connect.CodeNotFound, "ride_not_found")
			wantRefusal(t, call(t, other, unknown), connect.CodeNotFound, "ride_not_found")
		})
	}
	list, err := e.client.ListRides(ctx, as(other, &apiv1.ListRidesRequest{}))
	if err != nil || len(list.Msg.GetRides()) != 0 {
		t.Fatalf("the other rider lists %v (%v), want nothing", list.Msg.GetRides(), err)
	}
	if n := e.count(t, `SELECT count(*) FROM rides WHERE name = '' AND status = 'recording'`); n != 1 {
		t.Fatal("another rider's call changed the ride")
	}
	if n := e.count(t, `SELECT count(*) FROM ride_chunks`); n != 1 {
		t.Fatal("another rider's call added a chunk")
	}
}

func TestCreateRideWithOtherUsersIdIsNotFound(t *testing.T) {
	e := newEnv(t)
	ownerID, owner := e.signIn(t, "owner", "rider")
	_, other := e.signIn(t, "other", "rider")
	r := newRide(t, time.Now())
	if _, err := e.client.CreateRide(context.Background(), keyed(owner, newID(t), r)); err != nil {
		t.Fatal(err)
	}
	_, err := e.client.CreateRide(context.Background(), keyed(other, newID(t), r))
	wantRefusal(t, err, connect.CodeNotFound, "ride_not_found")
	if n := e.count(t, `SELECT count(*) FROM rides WHERE user_id = ?`, ownerID); n != 1 {
		t.Fatal("the owner's ride changed")
	}
}

func TestDeleteRemovesChunksSharesLive(t *testing.T) {
	e := newEnv(t)
	userID, token := e.signIn(t, "rider1", "rider")
	ctx := context.Background()
	r := newRide(t, time.Now())
	e.record(t, token, r, 150)
	now := time.Now().Unix()
	if _, err := e.db.Writer().Exec(`INSERT INTO shares (id, ride_id, user_id, token_hash, with_location, created_at, expires_at)
		VALUES ('s1', ?, ?, zeroblob(32), 1, ?, ?)`, r.GetId(), userID, now, now+3600); err != nil {
		t.Fatal(err)
	}
	if _, err := e.db.Writer().Exec(`INSERT INTO live (ride_id, updated_at, snapshot) VALUES (?, ?, x'')`, r.GetId(), now); err != nil {
		t.Fatal(err)
	}
	if _, err := e.client.DeleteRide(ctx, as(token, &apiv1.DeleteRideRequest{RideId: r.GetId()})); err != nil {
		t.Fatal(err)
	}
	for _, tb := range []string{"rides", "ride_chunks", "shares", "live"} {
		if n := e.count(t, `SELECT count(*) FROM `+tb); n != 0 {
			t.Fatalf("%s keeps %d rows", tb, n)
		}
	}
	_, err := e.client.GetRide(ctx, as(token, &apiv1.GetRideRequest{RideId: r.GetId()}))
	wantRefusal(t, err, connect.CodeNotFound, "ride_not_found")
}

func TestRenameRide(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	ctx := context.Background()
	r := newRide(t, time.Now())
	e.record(t, token, r, 1)
	if _, err := e.client.RenameRide(ctx, as(token, &apiv1.RenameRideRequest{RideId: r.GetId(), Name: "Sunday loop"})); err != nil {
		t.Fatal(err)
	}
	got, err := e.client.GetRide(ctx, as(token, &apiv1.GetRideRequest{RideId: r.GetId()}))
	if err != nil || got.Msg.GetRide().GetName() != "Sunday loop" {
		t.Fatalf("ride %v (%v), want it named Sunday loop", got.Msg.GetRide(), err)
	}
}

func TestListRidesNewestFirst(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	ctx := context.Background()
	base := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC)
	// Two rides share a start: they come in id order. 53 rides make two pages of 50 and the largest page by default.
	var want []string
	sameStart := []string{"BBBBBBBBBBBBBBBBBBBBBB", "AAAAAAAAAAAAAAAAAAAAAA"}
	for _, id := range sameStart {
		r := newRide(t, base.Add(time.Hour))
		r.Id = id
		if _, err := e.client.CreateRide(ctx, keyed(token, newID(t), r)); err != nil {
			t.Fatal(err)
		}
	}
	want = append(want, sameStart[1], sameStart[0])
	for i := range 51 {
		r := newRide(t, base.Add(-time.Duration(i)*time.Hour))
		if _, err := e.client.CreateRide(ctx, keyed(token, newID(t), r)); err != nil {
			t.Fatal(err)
		}
		want = append(want, r.GetId())
	}
	var got []string
	token2 := ""
	pages := 0
	for {
		res, err := e.client.ListRides(ctx, as(token, &apiv1.ListRidesRequest{PageToken: token2}))
		if err != nil {
			t.Fatal(err)
		}
		pages++
		for _, r := range res.Msg.GetRides() {
			got = append(got, r.GetId())
		}
		token2 = res.Msg.GetNextPageToken()
		if token2 == "" {
			break
		}
	}
	if pages != 2 || strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("%d pages, ids %v, want 2 pages of %v", pages, got, want)
	}
	small, err := e.client.ListRides(ctx, as(token, &apiv1.ListRidesRequest{PageSize: 2}))
	if err != nil || len(small.Msg.GetRides()) != 2 || small.Msg.GetNextPageToken() == "" {
		t.Fatalf("page of 2: %v (%v)", small.Msg, err)
	}
	_, err = e.client.ListRides(ctx, as(token, &apiv1.ListRidesRequest{PageToken: "not-a-token"}))
	if connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatalf("err %v, want invalid_argument", err)
	}
}

func TestTotalsByWeekAndMonth(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	ctx := context.Background()
	// 2026-12-27 is a Sunday in ISO week 52; 2026-12-28 is Monday of 2026-W53; 2027-01-01 is in 2026-W53 too.
	starts := []time.Time{
		time.Date(2026, 12, 27, 23, 30, 0, 0, time.UTC),
		time.Date(2026, 12, 28, 7, 0, 0, 0, time.UTC),
		time.Date(2027, 1, 1, 7, 0, 0, 0, time.UTC),
	}
	for _, s := range starts {
		r := newRide(t, s)
		chunks := e.record(t, token, r, 60)
		if err := e.finish(t, token, r.GetId(), chunks, s.Add(time.Minute)); err != nil {
			t.Fatal(err)
		}
	}
	// A recording ride is not summed.
	e.record(t, token, newRide(t, starts[2]), 60)
	res, err := e.client.GetRideTotals(ctx, as(token, &apiv1.GetRideTotalsRequest{}))
	if err != nil {
		t.Fatal(err)
	}
	const d = 7.5 * 60
	want := &apiv1.GetRideTotalsResponse{
		Weeks: []*apiv1.RideTotal{
			{Period: "2026-W53", RideCount: 2, DistanceM: 2 * d, MovingS: 120, ElapsedS: 120},
			{Period: "2026-W52", RideCount: 1, DistanceM: d, MovingS: 60, ElapsedS: 60},
		},
		Months: []*apiv1.RideTotal{
			{Period: "2027-01", RideCount: 1, DistanceM: d, MovingS: 60, ElapsedS: 60},
			{Period: "2026-12", RideCount: 2, DistanceM: 2 * d, MovingS: 120, ElapsedS: 120},
		},
	}
	if !proto.Equal(res.Msg, want) {
		t.Fatalf("totals %v, want %v", res.Msg, want)
	}
}

func TestGetRideDownsamplesTo600(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-2*time.Hour))
	const n = 3000
	chunks := e.record(t, token, r, n)
	if err := e.finish(t, token, r.GetId(), chunks, time.Now()); err != nil {
		t.Fatal(err)
	}
	res, err := e.client.GetRide(context.Background(), as(token, &apiv1.GetRideRequest{RideId: r.GetId()}))
	if err != nil {
		t.Fatal(err)
	}
	chart, track := res.Msg.GetChart(), res.Msg.GetTrack()
	if len(chart) != 600 || len(track) != 1000 {
		t.Fatalf("%d chart points, %d track points; want 600 and 1000", len(chart), len(track))
	}
	if chart[0].GetTS() != 0 || chart[599].GetTS() != n-1 || track[999].GetLat() != 4.6+float64(n-1)*1e-4 {
		t.Fatalf("first or last point dropped: chart %d..%d, last fix %v", chart[0].GetTS(), chart[599].GetTS(), track[999])
	}
	for i := 1; i < len(chart); i++ {
		if chart[i].GetTS() <= chart[i-1].GetTS() {
			t.Fatalf("chart not in time order at %d", i)
		}
	}
	if !proto.Equal(res.Msg.GetSettings(), defaultSettings) {
		t.Fatalf("settings %v, want the ride's", res.Msg.GetSettings())
	}
	// A short ride is returned whole.
	short := newRide(t, time.Now())
	e.record(t, token, short, 5)
	res, err = e.client.GetRide(context.Background(), as(token, &apiv1.GetRideRequest{RideId: short.GetId()}))
	if err != nil || len(res.Msg.GetChart()) != 5 || len(res.Msg.GetTrack()) != 5 {
		t.Fatalf("short ride: %v (%v), want 5 points each", res.Msg, err)
	}
}

func TestStoreFailureIsLoggedNotLeaked(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	if _, err := e.db.Writer().Exec(`DROP TABLE ride_chunks`); err != nil {
		t.Fatal(err)
	}
	r := newRide(t, time.Now())
	r.Name = "a private ride name"
	if _, err := e.client.CreateRide(context.Background(), as(token, r)); err != nil {
		t.Fatal(err)
	}
	_, err := e.client.AppendRideChunk(context.Background(), as(token, &apiv1.AppendRideChunkRequest{RideId: r.GetId(), Samples: samples(0, 1)}))
	if connect.CodeOf(err) != connect.CodeInternal {
		t.Fatalf("err %v, want internal", err)
	}
	if strings.Contains(err.Error(), "ride_chunks") {
		t.Fatalf("the client sees the store error: %v", err)
	}
	logged := e.log.String()
	if !strings.Contains(logged, `"error":"sqlite_1"`) {
		t.Fatalf("the store error's class is not logged; log:\n%s", logged)
	}
	for _, text := range []string{"no such table", "ride_chunks", "a private ride name", r.GetId()} {
		if strings.Contains(logged, text) {
			t.Fatalf("the log carries %q, the error's own text or request content:\n%s", text, logged)
		}
	}
}

// finishedRide records 90 s (two chunks) and finishes it.
func (e env) finishedRide(t *testing.T, token string) (*apiv1.CreateRideRequest, uint32) {
	t.Helper()
	r := newRide(t, time.Now().Add(-time.Hour))
	chunks := e.record(t, token, r, 90)
	if err := e.finish(t, token, r.GetId(), chunks, time.Now().Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
	return r, chunks
}

type rideState struct {
	endedAt, knownAt, chunkCount int64
	summary                      []byte
	chunks                       int
}

func (e env) rideState(t *testing.T, rideID string) rideState {
	t.Helper()
	var st rideState
	if err := e.db.Reader().QueryRow(`SELECT ended_at, finish_known_at, chunk_count, summary FROM rides WHERE id = ?`, rideID).
		Scan(&st.endedAt, &st.knownAt, &st.chunkCount, &st.summary); err != nil {
		t.Fatal(err)
	}
	st.chunks = e.count(t, `SELECT count(*) FROM ride_chunks WHERE ride_id = ?`, rideID)
	return st
}

func TestAppendNewSeqToFinishedRideIsRefused(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r, chunks := e.finishedRide(t, token)
	before := e.rideState(t, r.GetId())
	ctx := context.Background()
	for _, seq := range []uint32{chunks, chunks + 5} {
		_, err := e.client.AppendRideChunk(ctx, keyed(token, newID(t),
			&apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: seq, Samples: samples(int(seq)*60, 60)}))
		wantRefusal(t, err, connect.CodeFailedPrecondition, "ride_finished")
	}
	// Different content under a stored seq is refused as finished too.
	other := samples(0, 60)
	other[0].Hr = proto.Uint32(181)
	_, err := e.client.AppendRideChunk(ctx, keyed(token, newID(t), &apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: 0, Samples: other}))
	wantRefusal(t, err, connect.CodeFailedPrecondition, "ride_finished")
	if after := e.rideState(t, r.GetId()); after.chunks != before.chunks {
		t.Fatalf("%d chunks, want %d", after.chunks, before.chunks)
	}
}

func TestAppendIdenticalChunkToFinishedRideSucceeds(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r, _ := e.finishedRide(t, token)
	ctx := context.Background()
	again := &apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: 1, Samples: samples(60, 30)}
	if _, err := e.client.AppendRideChunk(ctx, keyed(token, newID(t), again)); err != nil {
		t.Fatalf("same hash: %v", err)
	}
	if _, err := e.db.Writer().Exec(`UPDATE ride_chunks SET content_hash = zeroblob(32)`); err != nil {
		t.Fatal(err)
	}
	if _, err := e.client.AppendRideChunk(ctx, keyed(token, newID(t), again)); err != nil {
		t.Fatalf("equal samples under a different stored hash: %v", err)
	}
	if n := e.count(t, `SELECT count(*) FROM ride_chunks`); n != 2 {
		t.Fatalf("%d chunks, want 2", n)
	}
}

func TestFinishAgainWithOtherCountIsRefused(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r, chunks := e.finishedRide(t, token)
	before := e.rideState(t, r.GetId())
	for _, count := range []uint32{chunks - 1, chunks + 1} {
		wantRefusal(t, e.finish(t, token, r.GetId(), count, time.Now()), connect.CodeFailedPrecondition, "ride_finished")
	}
	if after := e.rideState(t, r.GetId()); !reflect.DeepEqual(after, before) {
		t.Fatalf("ride changed: %+v, was %+v", after, before)
	}
}

func TestFinishAgainWithSameCountChangesNothing(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r, chunks := e.finishedRide(t, token)
	before := e.rideState(t, r.GetId())
	if err := e.finish(t, token, r.GetId(), chunks, time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if after := e.rideState(t, r.GetId()); !reflect.DeepEqual(after, before) {
		t.Fatalf("ride changed: %+v, was %+v", after, before)
	}
}

// The history track leaves out fixes worse than 30 m, as the shared track does; a fix with no accuracy is drawn.
func TestGetRideTrackLeavesOutRoughFixes(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-time.Hour))
	if _, err := e.client.CreateRide(context.Background(), keyed(token, newID(t), r)); err != nil {
		t.Fatal(err)
	}
	s := samples(0, 4)
	s[0].Accuracy = proto.Float32(120) // a cold start's rough fix
	s[1].Accuracy = proto.Float32(30)
	s[2].Accuracy = proto.Float32(30.5)
	_, err := e.client.AppendRideChunk(context.Background(), keyed(token, newID(t),
		&apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: 0, Samples: s}))
	if err != nil {
		t.Fatal(err)
	}
	res, err := e.client.GetRide(context.Background(), as(token, &apiv1.GetRideRequest{RideId: r.GetId()}))
	if err != nil {
		t.Fatal(err)
	}
	var got []float64
	for _, p := range res.Msg.GetTrack() {
		got = append(got, p.GetLat())
	}
	if want := []float64{s[1].GetLat(), s[3].GetLat()}; !reflect.DeepEqual(got, want) {
		t.Fatalf("track lats %v, want %v (the 30 m fix and the one with no accuracy)", got, want)
	}
	if len(res.Msg.GetChart()) != 4 {
		t.Fatalf("%d chart points, want all 4", len(res.Msg.GetChart()))
	}
}

// A stretch that was not recorded is marked on the fix after it, however thin the track; a pause on the spot is none.
func TestGetRideTrackMarksAStretchNotRecorded(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "rider1", "rider")
	r := newRide(t, time.Now().Add(-2*time.Hour))
	if _, err := e.client.CreateRide(context.Background(), keyed(token, newID(t), r)); err != nil {
		t.Fatal(err)
	}
	const n = 3000
	all := samples(0, n)
	for i, s := range all {
		s.Lat, s.Lon = proto.Float64(51+float64(i)*1e-5), proto.Float64(0)
		if i >= 1501 {
			*s.Lat += 0.02 // 2.2 km on
		}
	}
	all[700].Gap = true // 1.1 m from the fix before it
	all[1500].Gap = true
	all[1500].Lat, all[1500].Lon = nil, nil // the first fix after the gap comes a second later
	for seq := 0; seq*60 < n; seq++ {
		_, err := e.client.AppendRideChunk(context.Background(), keyed(token, newID(t),
			&apiv1.AppendRideChunkRequest{RideId: r.GetId(), Seq: uint32(seq), Samples: all[seq*60 : seq*60+60]}))
		if err != nil {
			t.Fatal(err)
		}
	}
	res, err := e.client.GetRide(context.Background(), as(token, &apiv1.GetRideRequest{RideId: r.GetId()}))
	if err != nil {
		t.Fatal(err)
	}
	pts := res.Msg.GetTrack()
	var marked []int
	for i, p := range pts {
		if p.GetBreakBefore() {
			t.Errorf("point %d has break_before, which is for hidden points", i)
		}
		if p.GetUnrecordedBefore() {
			marked = append(marked, i)
		}
	}
	if len(marked) != 1 || marked[0] == 0 {
		t.Fatalf("marked points %v, want one", marked)
	}
	if before, after := pts[marked[0]-1].GetLat(), pts[marked[0]].GetLat(); before != all[1499].GetLat() || after != all[1501].GetLat() {
		t.Fatalf("the stretch runs from %v to %v, want %v to %v", before, after, all[1499].GetLat(), all[1501].GetLat())
	}
}
