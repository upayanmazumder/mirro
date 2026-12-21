package syncclient

import (
	"errors"
	"testing"

	"connectrpc.com/connect"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

func appCode(err error) string {
	if domain, ok := errors.AsType[*apperr.Error](err); ok {
		return domain.Code
	}
	return ""
}

func TestLockedFieldSurvivesRPCMapping(t *testing.T) {
	rpcErr := connect.NewError(connect.CodeInvalidArgument, errors.New("validation_error"))
	rpcErr.Meta().Set("mirro-validation-field", "locked")
	domain, ok := errors.AsType[*apperr.Error](toAppErr(rpcErr))
	if !ok || domain.Code != "validation_error" || len(domain.Fields) != 1 || domain.Fields[0].Field != "locked" {
		t.Fatalf("mapped error=%+v", domain)
	}
}

func TestStatusMapping(t *testing.T) {
	cases := []struct {
		code    connect.Code
		message string
		want    string
	}{
		{connect.CodeNotFound, "version_not_found", "version_not_found"},
		{connect.CodeNotFound, "object_not_found", "object_not_found"},
		{connect.CodeNotFound, "board_not_found", "board_not_found"},
		{connect.CodeNotFound, "other", "not_found"},
		{connect.CodeFailedPrecondition, "board_full", "board_full"},
		{connect.CodeFailedPrecondition, "version_restore_conflict", "version_restore_conflict"},
		{connect.CodeInvalidArgument, "validation_error", "validation_error"},
		{connect.CodeUnauthenticated, "", "unauthenticated"},
		{connect.CodePermissionDenied, "forbidden", "forbidden"},
		{connect.CodeUnavailable, "", "service_unavailable"},
		{connect.CodeDeadlineExceeded, "", "request_timeout"},
		{connect.CodeInternal, "", "internal_error"},
	}
	for _, tc := range cases {
		err := toAppErr(connect.NewError(tc.code, errors.New(tc.message)))
		if got := appCode(err); got != tc.want {
			t.Fatalf("%v/%q: want %q, got %q", tc.code, tc.message, tc.want, got)
		}
	}
	existing := apperr.Forbidden()
	if got := toAppErr(existing); !errors.Is(got, existing) {
		t.Fatalf("app error was wrapped: %v", got)
	}
	if got := appCode(toAppErr(errors.New("private failure"))); got != "internal_error" {
		t.Fatalf("plain failure: %q", got)
	}
}
