package service_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/davcs86/homelab-tenant-kit/go/acl"
	identityv1 "github.com/davcs86/homelab-tenant-kit/go/gen/tenantkit/identity/v1"
	"github.com/davcs86/homelab-tenant-kit/go/gen/tenantkit/identity/v1/identityv1connect"
	"github.com/davcs86/homelab-tenant-kit/go/identity/local"
	"github.com/davcs86/homelab-tenant-kit/go/identity/sessionsvc"
	"github.com/davcs86/homelab-tenant-kit/go/rpc"
	"github.com/davcs86/homelab-tenant-kit/go/session"
	kitstore "github.com/davcs86/homelab-tenant-kit/go/store"
	"google.golang.org/protobuf/types/known/timestamppb"

	aclfiles "github.com/davcs86/trackstand/api/acl"
	"github.com/davcs86/trackstand/api/internal/service"
	"github.com/davcs86/trackstand/api/internal/store/migrations"
	apiv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
	apiv1connect "github.com/davcs86/trackstand/gen/trackstand/v1/trackstandv1connect"
)

const internalToken = "test-internal-token-0123456789abcdef"

type env struct {
	db       *kitstore.DB
	sessions identityv1connect.SessionServiceClient
	client   apiv1connect.TrackstandServiceClient
	log      *syncBuffer
}

// syncBuffer collects the service's log lines; the server writes them on its own goroutines.
type syncBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (s *syncBuffer) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.Write(p)
}

func (s *syncBuffer) String() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.String()
}

// newEnv serves the service and the kit's session service behind the kit's real chain over a fresh,
// migrated database.
func newEnv(t *testing.T) env {
	t.Helper()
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
	internal, err := rpc.InternalTokenAuthenticator(internalToken)
	if err != nil {
		t.Fatal(err)
	}
	sessions, err := session.NewManager(db, internal, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	discard := slog.New(slog.NewJSONHandler(io.Discard, nil))
	signIn, err := sessionsvc.New(db, local.NewSource(db), sessions, roles, sessionsvc.AuthModeLocal, discard)
	if err != nil {
		t.Fatal(err)
	}
	methods := maps.Clone(apiv1.Methods)
	maps.Copy(methods, identityv1.Methods)
	// The chain's request log and the service's log both land in logs, so a test can search every line.
	logs := &syncBuffer{}
	logger := slog.New(slog.NewJSONHandler(logs, nil))
	chain := rpc.NewHandler(methods, []rpc.Authenticator{internal, sessions}, acl.NewAuthorizer(db, roles), rpc.WithLogger(logger), rpc.WithReplay(db))
	mux := http.NewServeMux()
	mux.Handle(apiv1connect.NewTrackstandServiceHandler(service.New(db, logger), chain))
	mux.Handle(identityv1connect.NewSessionServiceHandler(signIn, chain))
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return env{
		db:       db,
		sessions: identityv1connect.NewSessionServiceClient(srv.Client(), srv.URL),
		client:   apiv1connect.NewTrackstandServiceClient(srv.Client(), srv.URL),
		log:      logs,
	}
}

// signIn creates a user holding roles, signs them in as the UI server does, and returns their session token.
func (e env) signIn(t *testing.T, username string, roles ...string) (userID, token string) {
	t.Helper()
	ctx := context.Background()
	const password = "a test password, long enough"
	id, err := local.Create(ctx, e.db, username, password, roles...)
	if err != nil {
		t.Fatal(err)
	}
	req := connect.NewRequest(&identityv1.SignInRequest{Username: username, Password: password, ClientAddress: "192.0.2.1"})
	req.Header().Set("Authorization", "Bearer "+internalToken)
	res, err := e.sessions.SignIn(ctx, req)
	if err != nil {
		t.Fatal(err)
	}
	return id, res.Msg.GetSessionToken()
}

func as[T any](token string, msg *T) *connect.Request[T] {
	req := connect.NewRequest(msg)
	req.Header().Set("Authorization", "Bearer "+internalToken)
	req.Header().Set(rpc.SessionHeader, token)
	return req
}

// newID returns an id in the form the UI's outbox gives items and idempotency keys.
func newID(t *testing.T) string {
	t.Helper()
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		t.Fatal(err)
	}
	return base64.RawURLEncoding.EncodeToString(b[:])
}

func TestMethodAccess(t *testing.T) {
	const svc = "/trackstand.v1.TrackstandService/"
	want := map[string]rpc.MethodAccess{
		svc + "CreateRide":      {Permission: apiv1.PermRideWrite, Replay: true},
		svc + "AppendRideChunk": {Permission: apiv1.PermRideWrite, Replay: true},
		svc + "FinishRide":      {Permission: apiv1.PermRideWrite, Replay: true},
		svc + "ListRides":       {Permission: apiv1.PermRideRead},
		svc + "GetRideTotals":   {Permission: apiv1.PermRideRead},
		svc + "GetRide":         {Permission: apiv1.PermRideRead},
		svc + "RenameRide":      {Permission: apiv1.PermRideWrite},
		svc + "DeleteRide":      {Permission: apiv1.PermRideWrite},
		svc + "GetProfile":      {Permission: apiv1.PermProfileWrite},
		svc + "SaveProfile":     {Permission: apiv1.PermProfileWrite, Replay: true},
		svc + "MintShare":       {Permission: apiv1.PermShareWrite},
		svc + "ListShares":      {Permission: apiv1.PermShareWrite},
		svc + "RevokeShare":     {Permission: apiv1.PermShareWrite, Replay: true},
		svc + "PublishLive":     {Permission: apiv1.PermShareWrite},
		svc + "EndLive":         {Permission: apiv1.PermShareWrite},
		svc + "GetSharedRide":   {Public: true},
	}
	if !maps.Equal(apiv1.Methods, want) {
		t.Fatalf("access table %v, want %v", apiv1.Methods, want)
	}
}

// MintShare's answer holds the token: a stored replay answer would keep it in an idempotency row.
func TestReplayMarkedMethodsAreTheOutboxFive(t *testing.T) {
	var got []string
	for procedure, access := range apiv1.Methods {
		if access.Replay {
			got = append(got, procedure)
		}
	}
	slices.Sort(got)
	want := []string{
		"/trackstand.v1.TrackstandService/AppendRideChunk",
		"/trackstand.v1.TrackstandService/CreateRide",
		"/trackstand.v1.TrackstandService/FinishRide",
		"/trackstand.v1.TrackstandService/RevokeShare",
		"/trackstand.v1.TrackstandService/SaveProfile",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("replay-marked %v, want %v", got, want)
	}
}

func TestAdminCannotReadRides(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "tester", "admin")
	_, err := e.client.ListRides(context.Background(), as(token, &apiv1.ListRidesRequest{}))
	if connect.CodeOf(err) != connect.CodePermissionDenied {
		t.Fatalf("err %v, want permission_denied", err)
	}
}

func TestUserWithoutRoleIsDenied(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "tester")
	_, err := e.client.ListRides(context.Background(), as(token, &apiv1.ListRidesRequest{}))
	if connect.CodeOf(err) != connect.CodePermissionDenied {
		t.Fatalf("err %v, want permission_denied", err)
	}
}

func TestCreateRideNeedsAnIDOfTheOutboxForm(t *testing.T) {
	e := newEnv(t)
	_, token := e.signIn(t, "tester", "rider")
	started := timestamppb.Now()
	for _, id := range []string{"", "short", strings.Repeat("a", 65), "not/an-id-of-the-outbox-form"} {
		req := &apiv1.CreateRideRequest{Id: id, Kind: apiv1.RideKind_RIDE_KIND_STATIC, StartedAt: started,
			Settings: &apiv1.RideSettings{WheelMm: 2105, ZoneFloors: []uint32{95, 114, 133, 152, 171}}}
		_, err := e.client.CreateRide(context.Background(), as(token, req))
		if connect.CodeOf(err) != connect.CodeInvalidArgument {
			t.Fatalf("id %q: err %v, want invalid_argument", id, err)
		}
	}
}

func TestGetSharedRideNeedsATokenOfTheMintedForm(t *testing.T) {
	e := newEnv(t)
	for _, token := range []string{"", strings.Repeat("a", 42), strings.Repeat("a", 44), strings.Repeat("a", 42) + "/"} {
		_, err := e.client.GetSharedRide(context.Background(), connect.NewRequest(&apiv1.GetSharedRideRequest{Token: token}))
		if connect.CodeOf(err) != connect.CodeInvalidArgument {
			t.Fatalf("token %q: err %v, want invalid_argument", token, err)
		}
	}
}
