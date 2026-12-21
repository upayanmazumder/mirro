package syncclient

import (
	"context"
	"net/http"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb/syncpbconnect"
)

type Client struct {
	rpc syncpbconnect.BoardSyncClient
}

func New(addr string) *Client {
	protocols := new(http.Protocols)
	protocols.SetHTTP1(true)
	protocols.SetHTTP2(true)
	protocols.SetUnencryptedHTTP2(true)
	httpClient := &http.Client{Transport: &http.Transport{Protocols: protocols}, Timeout: 15 * time.Second}
	baseURL := addr
	if !strings.Contains(baseURL, "://") {
		baseURL = "http://" + baseURL
	}
	return &Client{rpc: syncpbconnect.NewBoardSyncClient(httpClient, baseURL, connect.WithGRPC())}
}

func (c *Client) ApplyMutations(ctx context.Context, boardID, actorID uuid.UUID, origin string, mutations []*syncpb.Mutation) ([]string, string, error) {
	response, err := c.rpc.ApplyMutations(ctx, connect.NewRequest(&syncpb.ApplyMutationsRequest{
		BoardId:     boardID.String(),
		ActorUserId: actorID.String(),
		Origin:      origin,
		Mutations:   mutations,
	}))
	if err != nil {
		return nil, "", err
	}
	return response.Msg.ObjectIds, response.Msg.ChangesetJson, nil
}
