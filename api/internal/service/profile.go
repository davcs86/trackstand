package service

import (
	"context"
	"database/sql"
	"time"

	"connectrpc.com/connect"
	"github.com/davcs86/homelab-tenant-kit/go/rpc"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/davcs86/trackstand/api/internal/store"
	apiv1 "github.com/davcs86/trackstand/gen/trackstand/v1"
)

func (s *Service) GetProfile(ctx context.Context, _ *connect.Request[apiv1.GetProfileRequest]) (*connect.Response[apiv1.GetProfileResponse], error) {
	p, err := store.GetProfile(ctx, s.db.Reader(), userID(ctx))
	if err != nil {
		return nil, s.internal(ctx, "get profile", err)
	}
	return connect.NewResponse(&apiv1.GetProfileResponse{Profile: p}), nil
}

func (s *Service) SaveProfile(ctx context.Context, req *connect.Request[apiv1.SaveProfileRequest]) (*connect.Response[apiv1.SaveProfileResponse], error) {
	// Replay-marked: every write goes through tx, and nothing outside it may happen here, or a replay repeats it.
	res, err := rpc.ReplayTx(ctx, func(tx *sql.Tx) (*apiv1.SaveProfileResponse, error) {
		m := req.Msg
		at, err := store.SaveProfileTx(ctx, tx, userID(ctx), m.GetProfile(), m.GetBaseUpdatedAt(), time.Now())
		if err != nil {
			return nil, err
		}
		return &apiv1.SaveProfileResponse{UpdatedAt: timestamppb.New(at)}, nil
	})
	if err != nil {
		return nil, s.refusal(ctx, "save profile", err)
	}
	return connect.NewResponse(res), nil
}
