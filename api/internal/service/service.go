// Package service implements TrackstandService, one method per RPC. The kit's interceptor chain has
// authenticated, validated and authorized every call before a method runs.
package service

import (
	"context"
	"errors"
	"log/slog"

	"connectrpc.com/connect"
	kitstore "github.com/davcs86/homelab-tenant-kit/go/store"

	"github.com/davcs86/trackstand/api/internal/track"

	apiv1connect "github.com/davcs86/trackstand/gen/trackstand/v1/trackstandv1connect"
)

// Service implements apiv1connect.TrackstandServiceHandler. A method not written yet answers unimplemented.
type Service struct {
	apiv1connect.UnimplementedTrackstandServiceHandler
	db     *kitstore.DB
	log    *slog.Logger
	tracks *track.Cache
}

var _ apiv1connect.TrackstandServiceHandler = (*Service)(nil)

// New returns the service over db; log receives the causes of internal errors.
func New(db *kitstore.DB, log *slog.Logger) *Service {
	return &Service{db: db, log: log, tracks: track.NewCache(sharedTrackRides)}
}

// sharedTrackRides is how many rides' shared tracks are kept decoded.
const sharedTrackRides = 64

// internal logs the cause's class and returns an opaque error: the cause's text may quote a stored value.
// Never log that text or request content here.
func (s *Service) internal(ctx context.Context, op string, cause error) error {
	s.log.ErrorContext(ctx, "service: "+op+" failed", slog.String("error", kitstore.ErrorClass(cause)))
	return connect.NewError(connect.CodeInternal, errors.New("internal error"))
}
