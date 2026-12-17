// tenantkit: generated, do not edit

// Command trackstand-api serves trackstand's API: serve | admin <verb> | migrate.
package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"os"
	"slices"
	"time"

	"github.com/davcs86/homelab-tenant-kit/go/acl"
	"github.com/davcs86/homelab-tenant-kit/go/admincli"
	"github.com/davcs86/homelab-tenant-kit/go/app"
	"github.com/davcs86/homelab-tenant-kit/go/config"
	identityv1 "github.com/davcs86/homelab-tenant-kit/go/gen/tenantkit/identity/v1"
	"github.com/davcs86/homelab-tenant-kit/go/gen/tenantkit/identity/v1/identityv1connect"
	"github.com/davcs86/homelab-tenant-kit/go/health"
	"github.com/davcs86/homelab-tenant-kit/go/identity"
	"github.com/davcs86/homelab-tenant-kit/go/identity/adminsvc"
	"github.com/davcs86/homelab-tenant-kit/go/identity/local"
	"github.com/davcs86/homelab-tenant-kit/go/identity/sessionsvc"
	"github.com/davcs86/homelab-tenant-kit/go/importer"
	"github.com/davcs86/homelab-tenant-kit/go/rpc"
	"github.com/davcs86/homelab-tenant-kit/go/session"
	"github.com/davcs86/homelab-tenant-kit/go/store"

	aclfiles "github.com/davcs86/trackstand/api/acl"
	"github.com/davcs86/trackstand/api/internal/hooks"
	"github.com/davcs86/trackstand/api/internal/legacy"
	"github.com/davcs86/trackstand/api/internal/listeners"
	"github.com/davcs86/trackstand/api/internal/service"
	"github.com/davcs86/trackstand/api/internal/store/migrations"
	"github.com/davcs86/trackstand/api/internal/tasks"
	apiv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
	apiv1connect "github.com/davcs86/trackstand/gen/trackstand/v1/trackstandv1connect"
)

// groupPrefix starts each directory group that grants a role: <tenant>-<role>.
const groupPrefix = "trackstand-"

const (
	listenAddr        = ":8080"
	readHeaderTimeout = 10 * time.Second
	sessionTTL        = 720 * time.Hour
)

// sessionPolicy and sessionRolePolicies are tenantkit.yaml's sessions (spec 2026-12-09 §6.8): the lifetime of a session
// whose user holds no role sessionRolePolicies names, and each named role's; of a user's roles, the shortest wins.
var sessionPolicy = session.Policy{TTL: sessionTTL, Sliding: true, TouchInterval: 1 * time.Hour}

var sessionRolePolicies = map[string]session.Policy{}

// tenantListeners are tenantkit.yaml's listeners, name to port; serve refuses to start unless listeners.List returns
// exactly these.
var tenantListeners = map[string]int{}

// identitySources are the sources compiled in, from tenantkit.yaml.
var identitySources = []string{"local", "sso"}

// authModes are the AUTH_MODE values the compiled-in sources allow: local (passwords), oidc (single sign-on), both.
var authModes = []string{"local", "oidc", "both"}

type settings struct {
	DataDir  string `env:"DATA_DIR" default:"/data"`
	AuthMode string `env:"AUTH_MODE" default:"both"`
	// ImportFrom is the legacy file's directory, which serve imports from once; unset, nothing is imported.
	ImportFrom string `env:"IMPORT_FROM"`
	// ImportFile is the legacy file's name; the guard refuses a file by that name in DATA_DIR.
	ImportFile string `env:"IMPORT_FILE"`
	// ExternalAccounts is tenantkit.yaml's external_accounts: provision or existing.
	ExternalAccounts string `env:"EXTERNAL_ACCOUNTS" default:"provision"`
	// OIDCIssuer is the provider whose sign-ins the UI server proves; needed unless AUTH_MODE is local.
	OIDCIssuer string `env:"OIDC_ISSUER"`
}

type serveSettings struct {
	InternalAPIToken string `env:"INTERNAL_API_TOKEN,required"`
	// ServiceKeys are the keys of the tenant's keyed services, a secret: required when roles.yaml declares
	// service_classes, refused when it does not, and never accepted by a Connect listener (spec 2026-12-09 §6.7).
	ServiceKeys string `env:"SERVICE_KEYS"`
}

func main() {
	if err := run(context.Background(), os.Args[1:], os.Getenv, os.Stdin, os.Stdout, os.Stderr); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string, getenv func(string) string, stdin io.Reader, stdout, stderr io.Writer) error {
	var cfg settings
	if err := config.Load(getenv, &cfg); err != nil {
		return err
	}
	if !slices.Contains(authModes, cfg.AuthMode) {
		return fmt.Errorf("config: AUTH_MODE must be one of %v", authModes)
	}
	accounts, err := identity.ParseExternalAccounts(cfg.ExternalAccounts)
	if err != nil {
		return fmt.Errorf("config: EXTERNAL_ACCOUNTS %w", err)
	}
	// Before anything opens the store, on every start: legacy data in DATA_DIR refuses it.
	if err := importer.Guard(cfg.DataDir, "trackstand.db", cfg.ImportFile); err != nil {
		return err
	}
	imp := importer.Settings{DataDir: cfg.DataDir, From: cfg.ImportFrom, File: cmp.Or(cfg.ImportFile, "trackstand.db")}

	roles, err := acl.LoadRoles(aclfiles.FS, "roles.yaml")
	if err != nil {
		return err
	}
	// The tenant's user-created hook runs inside every creation's transaction: the admin CLI's, the admin RPCs', a first
	// sign-in's and identity.CreateUserTx's.
	identity.SetUserCreatedHook(hooks.UserCreated)
	var db *store.DB
	var lock *importer.Lock
	defer func() {
		if db != nil {
			_ = db.Close()
		}
		if lock != nil {
			_ = lock.Release()
		}
	}()
	open := func(ctx context.Context) error {
		var err error
		if db, err = store.Open(ctx, store.Config{Driver: "sqlite", DataDir: cfg.DataDir, Name: "trackstand"}); err != nil {
			return err
		}
		return migrations.Run(ctx, db, roles)
	}
	return app.Run(ctx, app.Spec{
		Args:   args,
		Stdout: stdout,
		Start: func(ctx context.Context, log *slog.Logger) (app.Runtime, error) {
			var s serveSettings
			if err := config.Load(getenv, &s); err != nil {
				return app.Runtime{}, err
			}
			serviceKeys, err := rpc.ParseServiceKeys(s.ServiceKeys, roles)
			if err != nil {
				return app.Runtime{}, fmt.Errorf("config: %w", err)
			}
			var signIn []sessionsvc.Option
			if cfg.AuthMode != sessionsvc.AuthModeLocal {
				if cfg.OIDCIssuer == "" {
					return app.Runtime{}, errors.New("config: OIDC_ISSUER is required unless AUTH_MODE is local")
				}
				signIn = append(signIn, sessionsvc.WithOIDC(sessionsvc.OIDC{Issuer: cfg.OIDCIssuer, GroupPrefix: groupPrefix, Accounts: accounts}))
			}
			// Held until serve returns; the kernel releases it if the process dies first.
			l, err := importer.TakeLock(cfg.DataDir)
			if err != nil {
				return app.Runtime{}, err
			}
			lock = l
			if err := open(ctx); err != nil {
				return app.Runtime{}, err
			}
			// After migrations, before any task or listener; a refused import stays up serving only /healthz.
			if _, err := importer.Run(ctx, db, imp, legacy.New(), log); err != nil {
				if r := (*importer.Refusal)(nil); errors.As(err, &r) {
					return refused(r), nil
				}
				return app.Runtime{}, err
			}
			svc := service.New(db, log)
			// Every setting of the kit's is checked before tenant code runs: tasks.List and listeners.List may refuse
			// settings of their own, which must not hide the kit's refusal.
			h, err := newAPIMux(db, roles, svc, s.InternalAPIToken, cfg.AuthMode, log, signIn...)
			if err != nil {
				return app.Runtime{}, err
			}
			// The tenant's tasks and listeners get the service keys and the kit's authorizer; the Connect chain's
			// authenticators stay the internal token's and the sessions'.
			deps := app.Deps{DB: db, Log: log, Getenv: getenv, ServiceKeys: serviceKeys, Authorizer: acl.NewAuthorizer(db, roles)}
			jobs, checks, err := tasks.List(svc, deps)
			if err != nil {
				return app.Runtime{}, err
			}
			handleHealthz(h, db, checks)
			servers := []*http.Server{{Addr: listenAddr, Handler: h, ReadHeaderTimeout: readHeaderTimeout}}
			deps.Checks = append([]health.Check{db.Check()}, checks...)
			tenant, err := listeners.List(svc, deps)
			if err != nil {
				return app.Runtime{}, err
			}
			if err := checkListeners(tenant); err != nil {
				return app.Runtime{}, err
			}
			return app.Runtime{Servers: servers, Listeners: tenant, Tasks: jobs}, nil
		},
		Admin: func(ctx context.Context, args []string) error {
			if err := importer.RefuseWhilePending(ctx, cfg.DataDir, "trackstand.db"); err != nil {
				return err
			}
			if err := open(ctx); err != nil {
				return err
			}
			return admincli.Run(ctx, admincli.Env{DB: db, Roles: roles, Stdin: stdin, Stdout: stdout, Stderr: stderr,
				Sources: identitySources, AuthMode: cfg.AuthMode, RoleLoss: hooks.RoleLoss, PreChange: hooks.PreChange}, args)
		},
		Migrate: func(ctx context.Context) error {
			if err := importer.RefuseWhilePending(ctx, cfg.DataDir, "trackstand.db"); err != nil {
				return err
			}
			return open(ctx)
		},
		// --import-status reads DATA_DIR only and writes nothing; --import-check and --import hold the import lock,
		// and --import stops before any task or listener.
		MigrateArgs: func(ctx context.Context, args []string) error {
			if len(args) != 1 {
				return fmt.Errorf("migrate %v: give one of %v, alone", args, app.MigrateFlags)
			}
			if args[0] == "--import-status" {
				present, err := importer.Status(ctx, cfg.DataDir, "trackstand.db")
				if err != nil {
					return err
				}
				if present {
					_, err = fmt.Fprintln(stdout, "marker present")
				} else {
					_, err = fmt.Fprintln(stdout, "no marker")
				}
				return err
			}
			if cfg.ImportFrom == "" {
				return fmt.Errorf("config: migrate %s needs IMPORT_FROM", args[0])
			}
			l, err := importer.TakeLock(cfg.DataDir)
			if err != nil {
				return err
			}
			lock = l
			if args[0] == "--import-check" {
				return importer.CheckOnly(ctx, imp, legacy.New(), stdout)
			}
			if err := open(ctx); err != nil {
				return err
			}
			out, err := importer.Run(ctx, db, imp, legacy.New(), slog.New(slog.NewJSONHandler(stdout, nil)))
			return errors.Join(err, out.Print(stdout))
		},
	})
}

// refused is serve's runtime after a refused import: the kit's listeners answer only /healthz, 503 with the code, and
// no task or tenant listener starts.
func refused(r *importer.Refusal) app.Runtime {
	return app.Runtime{Servers: []*http.Server{
		{Addr: listenAddr, Handler: r.Handler(), ReadHeaderTimeout: readHeaderTimeout},
	}}
}

// checkListeners refuses listeners that differ from tenantListeners, naming each missing, extra, repeated or
// re-ported one.
func checkListeners(got []app.Listener) error {
	var errs []error
	seen := map[string]bool{}
	for _, l := range got {
		want, listed := tenantListeners[l.Name]
		switch {
		case seen[l.Name]:
			errs = append(errs, fmt.Errorf("listener %s: listeners.List returns it twice", l.Name))
		case !listed:
			errs = append(errs, fmt.Errorf("listener %s: listeners.List returns it on port %d, tenantkit.yaml does not list it", l.Name, l.Port))
		case l.Port != want:
			errs = append(errs, fmt.Errorf("listener %s: listeners.List returns port %d, tenantkit.yaml lists port %d", l.Name, l.Port, want))
		}
		seen[l.Name] = true
	}
	for _, name := range slices.Sorted(maps.Keys(tenantListeners)) {
		if !seen[name] {
			errs = append(errs, fmt.Errorf("listener %s: tenantkit.yaml lists it on port %d, listeners.List does not return it", name, tenantListeners[name]))
		}
	}
	if len(errs) > 0 {
		return fmt.Errorf("listeners differ from tenantkit.yaml: %w", errors.Join(errs...))
	}
	return nil
}

// newHandler serves the tenant's RPCs and the kit's session, admin and access-token services behind one
// interceptor chain, and /healthz. signIn configures the session service (sessionsvc.WithOIDC, sessionsvc.WithLDAP).
func newHandler(db *store.DB, roles acl.RoleSet, svc *service.Service, checks []health.Check, internalToken, authMode string, log *slog.Logger, signIn ...sessionsvc.Option) (http.Handler, error) {
	mux, err := newAPIMux(db, roles, svc, internalToken, authMode, log, signIn...)
	if err != nil {
		return nil, err
	}
	handleHealthz(mux, db, checks)
	return mux, nil
}

// handleHealthz serves the API listener's /healthz: the store check, then tasks.List's checks.
func handleHealthz(mux *http.ServeMux, db *store.DB, checks []health.Check) {
	mux.Handle("GET /healthz", health.Handler(append([]health.Check{db.Check()}, checks...)...))
}

// newAPIMux is newHandler without /healthz: serve builds it, checking the kit's settings, before tasks.List returns
// the checks /healthz runs.
func newAPIMux(db *store.DB, roles acl.RoleSet, svc *service.Service, internalToken, authMode string, log *slog.Logger, signIn ...sessionsvc.Option) (*http.ServeMux, error) {
	internal, err := rpc.InternalTokenAuthenticator(internalToken)
	if err != nil {
		return nil, fmt.Errorf("config: INTERNAL_API_TOKEN: %w", err)
	}
	sessions, err := session.NewManager(db, internal, sessionTTL, session.WithPolicies(sessionPolicy, sessionRolePolicies), session.WithLogger(log))
	if err != nil {
		return nil, err
	}
	sessionService, err := sessionsvc.New(db, local.NewSource(db), sessions, roles, authMode, log, signIn...)
	if err != nil {
		return nil, err
	}
	admin, err := adminsvc.New(db, roles, authMode, log, adminsvc.WithRoleLossHook(hooks.RoleLoss),
		adminsvc.WithPreChangeHook(hooks.PreChange))
	if err != nil {
		return nil, err
	}
	methods := maps.Clone(apiv1.Methods)
	for procedure, rule := range identityv1.Methods {
		if _, taken := methods[procedure]; taken {
			return nil, fmt.Errorf("the contracts and the kit both define %s", procedure)
		}
		methods[procedure] = rule
	}
	chain := rpc.NewHandler(methods, []rpc.Authenticator{internal, sessions}, acl.NewAuthorizer(db, roles), rpc.WithLogger(log),
		rpc.WithReplay(db))
	mux := http.NewServeMux()
	mux.Handle(apiv1connect.NewTrackstandServiceHandler(svc, chain))
	mux.Handle(identityv1connect.NewSessionServiceHandler(sessionService, chain))
	mux.Handle(identityv1connect.NewAdminServiceHandler(admin, chain))
	mux.Handle(identityv1connect.NewAccessTokenServiceHandler(admin, chain))
	return mux, nil
}
