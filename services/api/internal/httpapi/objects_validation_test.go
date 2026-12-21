package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
)

type stubObject struct{}

func (stubObject) ListBoardObjects(context.Context, apigen.ListBoardObjectsRequestObject) (apigen.ListBoardObjectsResponseObject, error) {
	return apigen.ListBoardObjects200JSONResponse(apigen.Objects{Objects: []apigen.BoardObject{}}), nil
}

func (stubObject) CreateBoardObject(context.Context, apigen.CreateBoardObjectRequestObject) (apigen.CreateBoardObjectResponseObject, error) {
	location := "/api/boards/board/objects/obj-1"
	return apigen.CreateBoardObject201JSONResponse{Body: apigen.ObjectID{Id: "obj-1"}, Headers: apigen.CreateBoardObject201ResponseHeaders{Location: &location}}, nil
}

func (stubObject) UpdateBoardObject(_ context.Context, request apigen.UpdateBoardObjectRequestObject) (apigen.UpdateBoardObjectResponseObject, error) {
	return apigen.UpdateBoardObject200JSONResponse(apigen.BoardObject{Id: request.Id, Type: apigen.BoardObjectTypeSticky, W: 10, H: 10}), nil
}

func (stubObject) DeleteBoardObject(context.Context, apigen.DeleteBoardObjectRequestObject) (apigen.DeleteBoardObjectResponseObject, error) {
	return apigen.DeleteBoardObject204Response{}, nil
}

func objectTestHandler(t *testing.T, authenticated bool) http.Handler {
	t.Helper()
	var resolver stubAuth
	if authenticated {
		resolver.resolve = func(context.Context, string) (auth.Identity, error) {
			return auth.Identity{UserID: uuid.New()}, nil
		}
	}
	handler, err := New(config.Config{AllowedOrigins: []string{"https://mirro.example"}}, Dependencies{Auth: resolver, Object: stubObject{}}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	return handler
}

func objectRequest(t *testing.T, handler http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	var request *http.Request
	if body == "" {
		request = httptest.NewRequest(method, path, nil)
	} else {
		request = httptest.NewRequest(method, path, strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
	}
	request.Header.Set("Authorization", "Bearer good")
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	return response
}

func TestObjectRequestValidation(t *testing.T) {
	handler := objectTestHandler(t, true)
	boardPath := "/api/boards/" + uuid.NewString()
	valid := `{"type":"sticky","x":0,"y":0,"w":100,"h":80,"text":"note"}`
	for _, tc := range []struct {
		name, method, path, body string
	}{
		{"bad type", http.MethodPost, boardPath + "/objects", `{"type":"bogus","x":0,"y":0,"w":10,"h":10,"text":"a"}`},
		{"missing text", http.MethodPost, boardPath + "/objects", `{"type":"sticky","x":0,"y":0,"w":10,"h":10}`},
		{"x out of range", http.MethodPost, boardPath + "/objects", `{"type":"sticky","x":10000001,"y":0,"w":10,"h":10,"text":"a"}`},
		{"negative width", http.MethodPost, boardPath + "/objects", `{"type":"sticky","x":0,"y":0,"w":-1,"h":10,"text":"a"}`},
		{"text too long", http.MethodPost, boardPath + "/objects", `{"type":"sticky","x":0,"y":0,"w":10,"h":10,"text":"` + strings.Repeat("x", 10001) + `"}`},
		{"bad patch width", http.MethodPatch, boardPath + "/objects/obj-1", `{"w":10000001}`},
		{"bad endpoint anchor", http.MethodPatch, boardPath + "/objects/obj-1", `{"from":{"objectId":null,"anchor":"sideways","x":0,"y":0}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			response := objectRequest(t, handler, tc.method, tc.path, tc.body)
			if response.Code != http.StatusUnprocessableEntity || !strings.Contains(response.Body.String(), `"code":"validation_error"`) {
				t.Fatalf("status=%d body=%s", response.Code, response.Body)
			}
		})
	}
	created := objectRequest(t, handler, http.MethodPost, boardPath+"/objects", valid)
	if created.Code != http.StatusCreated || !strings.Contains(created.Body.String(), `"id":"obj-1"`) {
		t.Fatalf("create status=%d body=%s", created.Code, created.Body)
	}
	extra := objectRequest(t, handler, http.MethodPost, boardPath+"/objects", `{"type":"sticky","x":0,"y":0,"w":10,"h":10,"text":"a","unknown":true}`)
	if extra.Code != http.StatusCreated {
		t.Fatalf("unknown field status=%d body=%s", extra.Code, extra.Body)
	}
	empty := objectRequest(t, handler, http.MethodPatch, boardPath+"/objects/obj-1", `{}`)
	if empty.Code != http.StatusOK {
		t.Fatalf("empty patch status=%d body=%s", empty.Code, empty.Body)
	}
}

func TestObjectRoutesRequireAuthentication(t *testing.T) {
	handler := objectTestHandler(t, false)
	boardPath := "/api/boards/" + uuid.NewString()
	for _, tc := range []struct{ method, path, body string }{
		{http.MethodGet, boardPath + "/objects", ""},
		{http.MethodPost, boardPath + "/objects", `{"type":"sticky","x":0,"y":0,"w":10,"h":10,"text":"a"}`},
	} {
		response := objectRequest(t, handler, tc.method, tc.path, tc.body)
		if response.Code != http.StatusUnauthorized || !strings.Contains(response.Body.String(), `"code":"unauthenticated"`) {
			t.Fatalf("%s %s status=%d body=%s", tc.method, tc.path, response.Code, response.Body)
		}
	}
}
