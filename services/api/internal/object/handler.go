package object

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/rawbody"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
)

type Authorizer interface {
	Authorize(ctx context.Context, userID, boardID uuid.UUID, capability authz.Capability) (authz.Role, error)
}

type Sync interface {
	ApplyMutations(ctx context.Context, boardID, actorID uuid.UUID, origin string, mutations []*syncpb.Mutation) ([]string, string, error)
	GetObjects(ctx context.Context, boardID uuid.UUID) ([]*syncpb.BoardObject, error)
}

type Handler struct {
	authorizer Authorizer
	sync       Sync
}

func NewHandler(authorizer Authorizer, sync Sync) *Handler {
	return &Handler{authorizer: authorizer, sync: sync}
}

func (h *Handler) ListBoardObjects(ctx context.Context, request apigen.ListBoardObjectsRequestObject) (apigen.ListBoardObjectsResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authorizer.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardRead); err != nil {
		return nil, err
	}
	objects, err := h.sync.GetObjects(ctx, request.BoardId)
	if err != nil {
		return nil, err
	}
	items := make([]apigen.BoardObject, len(objects))
	for i, object := range objects {
		items[i], err = boardObjectFromProto(object)
		if err != nil {
			return nil, err
		}
	}
	return apigen.ListBoardObjects200JSONResponse(apigen.Objects{Objects: items}), nil
}

func (h *Handler) CreateBoardObject(ctx context.Context, request apigen.CreateBoardObjectRequestObject) (apigen.CreateBoardObjectResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	if _, err = h.authorizer.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardEdit); err != nil {
		return nil, err
	}
	mutation, err := createMutation(*request.Body)
	if err != nil {
		return nil, err
	}
	ids, _, err := h.sync.ApplyMutations(ctx, request.BoardId, identity.UserID, origin(identity.UserID), []*syncpb.Mutation{mutation})
	if err != nil {
		return nil, err
	}
	if len(ids) != 1 {
		return nil, apperr.InternalError()
	}
	location := fmt.Sprintf("/api/boards/%s/objects/%s", request.BoardId, ids[0])
	return apigen.CreateBoardObject201JSONResponse{
		Body:    apigen.ObjectID{Id: ids[0]},
		Headers: apigen.CreateBoardObject201ResponseHeaders{Location: &location},
	}, nil
}

func (h *Handler) UpdateBoardObject(ctx context.Context, request apigen.UpdateBoardObjectRequestObject) (apigen.UpdateBoardObjectResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	if _, err = h.authorizer.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardEdit); err != nil {
		return nil, err
	}
	raw, _ := rawbody.From(ctx)
	mutation, err := updateMutation(request.Id, *request.Body, raw)
	if err != nil {
		return nil, err
	}
	if _, _, err = h.sync.ApplyMutations(ctx, request.BoardId, identity.UserID, origin(identity.UserID), []*syncpb.Mutation{mutation}); err != nil {
		return nil, err
	}
	objects, err := h.sync.GetObjects(ctx, request.BoardId)
	if err != nil {
		return nil, err
	}
	for _, object := range objects {
		if object.Id == request.Id {
			updated, err := boardObjectFromProto(object)
			if err != nil {
				return nil, err
			}
			return apigen.UpdateBoardObject200JSONResponse(updated), nil
		}
	}
	return nil, apperr.ObjectNotFound()
}

func (h *Handler) DeleteBoardObject(ctx context.Context, request apigen.DeleteBoardObjectRequestObject) (apigen.DeleteBoardObjectResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authorizer.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardEdit); err != nil {
		return nil, err
	}
	if _, _, err = h.sync.ApplyMutations(ctx, request.BoardId, identity.UserID, origin(identity.UserID), []*syncpb.Mutation{deleteMutation(request.Id)}); err != nil {
		return nil, err
	}
	return apigen.DeleteBoardObject204Response{}, nil
}

func origin(userID uuid.UUID) string {
	return "api:" + userID.String()
}
