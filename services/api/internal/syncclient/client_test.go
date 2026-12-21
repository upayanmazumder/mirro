package syncclient

import (
	"errors"
	"testing"

	"connectrpc.com/connect"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

func TestToAppErr(t *testing.T) {
	for _, tc := range []struct {
		name string
		err  error
		code string
	}{
		{"board_not_found", connect.NewError(connect.CodeNotFound, errors.New("board_not_found")), "board_not_found"},
		{"object_not_found", connect.NewError(connect.CodeNotFound, errors.New("object_not_found")), "object_not_found"},
		{"board_full", connect.NewError(connect.CodeFailedPrecondition, errors.New("board_full")), "board_full"},
		{"validation_error", connect.NewError(connect.CodeInvalidArgument, errors.New("validation_error")), "validation_error"},
		{"unavailable", connect.NewError(connect.CodeUnavailable, errors.New("down")), "service_unavailable"},
		{"deadline", connect.NewError(connect.CodeDeadlineExceeded, errors.New("slow")), "request_timeout"},
		{"unknown", errors.New("private failure"), "internal_error"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := toAppErr(tc.err)
			var domain *apperr.Error
			if !errors.As(err, &domain) || domain.Code != tc.code {
				t.Fatalf("err=%v", err)
			}
		})
	}
}
