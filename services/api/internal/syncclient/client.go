package syncclient

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb/syncpbconnect"
)

type Client struct {
	rpc syncpbconnect.BoardSyncClient
}

func New(addr string) *Client {
	protocols := new(http.Protocols)
	// Tonic listens for h2c only, so http:// URLs must not negotiate HTTP/1.1.
	protocols.SetHTTP1(false)
	protocols.SetHTTP2(true)
	protocols.SetUnencryptedHTTP2(true)
	httpClient := &http.Client{Transport: &http.Transport{Protocols: protocols}, Timeout: 15 * time.Second}
	baseURL := addr
	if !strings.Contains(baseURL, "://") {
		baseURL = "http://" + baseURL
	}
	return &Client{rpc: syncpbconnect.NewBoardSyncClient(httpClient, baseURL, connect.WithGRPC())}
}

func (c *Client) GetVersionObjects(ctx context.Context, boardID, versionID uuid.UUID) ([]*syncpb.BoardObject, error) {
	response, err := c.rpc.GetVersionObjects(ctx, connect.NewRequest(&syncpb.GetVersionObjectsRequest{
		BoardId:   boardID.String(),
		VersionId: versionID.String(),
	}))
	if err != nil {
		return nil, toAppErr(err)
	}
	return response.Msg.Objects, nil
}

func (c *Client) GetObjects(ctx context.Context, boardID uuid.UUID) ([]*syncpb.BoardObject, error) {
	response, err := c.rpc.GetObjects(ctx, connect.NewRequest(&syncpb.GetObjectsRequest{BoardId: boardID.String()}))
	if err != nil {
		return nil, toAppErr(err)
	}
	return response.Msg.Objects, nil
}

func (c *Client) ApplyMutations(ctx context.Context, boardID, actorID uuid.UUID, origin string, mutations []*syncpb.Mutation) ([]string, string, error) {
	response, err := c.rpc.ApplyMutations(ctx, connect.NewRequest(&syncpb.ApplyMutationsRequest{
		BoardId:     boardID.String(),
		ActorUserId: actorID.String(),
		Origin:      origin,
		Mutations:   mutations,
	}))
	if err != nil {
		return nil, "", toAppErr(err)
	}
	return response.Msg.ObjectIds, response.Msg.ChangesetJson, nil
}

func (c *Client) RevertChangeset(ctx context.Context, boardID uuid.UUID, changeset, origin string) (int, int, error) {
	response, err := c.rpc.RevertChangeset(ctx, connect.NewRequest(&syncpb.RevertChangesetRequest{BoardId: boardID.String(), ChangesetJson: changeset, Origin: origin}))
	if err != nil {
		return 0, 0, toAppErr(err)
	}
	return int(response.Msg.Reverted), int(response.Msg.SkippedConflicts), nil
}

func (c *Client) SaveVersion(ctx context.Context, boardID uuid.UUID, name string, kind syncpb.VersionKind, createdBy *uuid.UUID) (uuid.UUID, error) {
	request := &syncpb.SaveVersionRequest{
		BoardId: boardID.String(),
		Name:    name,
		Kind:    kind,
	}
	if createdBy != nil {
		actor := createdBy.String()
		request.CreatedBy = &actor
	}
	response, err := c.rpc.SaveVersion(ctx, connect.NewRequest(request))
	if err != nil {
		return uuid.Nil, toAppErr(err)
	}
	id, err := uuid.Parse(response.Msg.VersionId)
	if err != nil {
		return uuid.Nil, internalError(err)
	}
	return id, nil
}

func (c *Client) RestoreVersion(ctx context.Context, boardID, versionID, actorID uuid.UUID) (uuid.UUID, error) {
	response, err := c.rpc.RestoreVersion(ctx, connect.NewRequest(&syncpb.RestoreVersionRequest{
		BoardId:     boardID.String(),
		VersionId:   versionID.String(),
		ActorUserId: actorID.String(),
	}))
	if err != nil {
		return uuid.Nil, toAppErr(err)
	}
	id, err := uuid.Parse(response.Msg.PreRestoreVersionId)
	if err != nil {
		return uuid.Nil, internalError(err)
	}
	return id, nil
}

func toAppErr(err error) error {
	if domain, ok := errors.AsType[*apperr.Error](err); ok {
		return domain
	}
	message := ""
	if connectErr, ok := errors.AsType[*connect.Error](err); ok {
		message = connectErr.Message()
	}
	switch connect.CodeOf(err) {
	case connect.CodeNotFound:
		switch message {
		case "version_not_found":
			return apperr.VersionNotFound()
		case "object_not_found":
			return apperr.ObjectNotFound()
		case "board_not_found":
			return apperr.BoardNotFound()
		default:
			return apperr.NotFound()
		}
	case connect.CodeFailedPrecondition:
		switch message {
		case "board_full":
			return apperr.BoardFull()
		case "version_restore_conflict":
			return apperr.VersionRestoreConflict()
		default:
			return internalError(err)
		}
	case connect.CodeInvalidArgument:
		domain := apperr.ValidationError()
		if connectErr, ok := errors.AsType[*connect.Error](err); ok && connectErr.Meta().Get("mirro-validation-field") == "locked" {
			domain.Fields = []apperr.FieldError{{Field: "locked", Code: "locked"}}
		}
		return domain
	case connect.CodeUnauthenticated:
		return apperr.Unauthenticated()
	case connect.CodePermissionDenied:
		return apperr.Forbidden()
	case connect.CodeUnavailable:
		return withCause(apperr.ServiceUnavailable(), err)
	case connect.CodeDeadlineExceeded:
		return withCause(apperr.RequestTimeout(), err)
	default:
		return internalError(err)
	}
}

func internalError(err error) *apperr.Error {
	return withCause(apperr.InternalError(), err)
}

func withCause(domain *apperr.Error, err error) *apperr.Error {
	domain.Cause = err
	return domain
}
