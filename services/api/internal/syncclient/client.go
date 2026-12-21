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

func toAppErr(err error) error {
	var connectErr *connect.Error
	if !errors.As(err, &connectErr) {
		return &apperr.Error{Code: "internal_error", Cause: err}
	}
	switch connectErr.Message() {
	case "board_not_found":
		return apperr.BoardNotFound()
	case "object_not_found":
		return apperr.ObjectNotFound()
	case "board_full":
		return apperr.BoardFull()
	case "validation_error":
		return apperr.ValidationError()
	}
	switch connectErr.Code() {
	case connect.CodeUnavailable:
		return apperr.ServiceUnavailable()
	case connect.CodeDeadlineExceeded:
		return apperr.RequestTimeout()
	case connect.CodeNotFound:
		return apperr.BoardNotFound()
	default:
		return &apperr.Error{Code: "internal_error", Cause: err}
	}
}
