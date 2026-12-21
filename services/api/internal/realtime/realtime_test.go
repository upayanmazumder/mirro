package realtime_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/testkit"
	"github.com/upayanmazumder/mirro/services/api/internal/realtime"
)

const testSecret = "01234567890123456789012345678901"

var suite *testkit.Suite

func TestMain(m *testing.M) {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	var err error
	suite, err = testkit.Start(ctx)
	cancel()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	code := m.Run()
	ctx, cancel = context.WithTimeout(context.Background(), 20*time.Second)
	if err = suite.Close(ctx); err != nil {
		fmt.Fprintln(os.Stderr, err)
		code = 1
	}
	cancel()
	os.Exit(code)
}

type fixture struct {
	t      *testing.T
	pool   *pgxpool.Pool
	client *realtime.Handler
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	pool, err := postgres.Open(t.Context(), suite.Database(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return &fixture{t: t, pool: pool, client: realtime.NewHandler(pool, authz.New(pool), testSecret)}
}

func (f *fixture) user(label string) uuid.UUID {
	f.t.Helper()
	var id pgtype.UUID
	email := fmt.Sprintf("%s-%s@example.com", label, uuid.NewString())
	if err := f.pool.QueryRow(f.t.Context(), "INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id", email, label).Scan(&id); err != nil {
		f.t.Fatal(err)
	}
	return uuid.UUID(id.Bytes)
}

func (f *fixture) board(owner uuid.UUID, members map[uuid.UUID]string) uuid.UUID {
	f.t.Helper()
	var workspaceID, boardID pgtype.UUID
	if err := f.pool.QueryRow(f.t.Context(), "INSERT INTO workspaces (name, created_by) VALUES ('Tickets', $1) RETURNING id", pgUUID(owner)).Scan(&workspaceID); err != nil {
		f.t.Fatal(err)
	}
	if _, err := f.pool.Exec(f.t.Context(), "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')", workspaceID, pgUUID(owner)); err != nil {
		f.t.Fatal(err)
	}
	if err := f.pool.QueryRow(f.t.Context(), "INSERT INTO boards (workspace_id, name, created_by) VALUES ($1, 'Tickets', $2) RETURNING id", workspaceID, pgUUID(owner)).Scan(&boardID); err != nil {
		f.t.Fatal(err)
	}
	if _, err := f.pool.Exec(f.t.Context(), "INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'owner')", boardID, pgUUID(owner)); err != nil {
		f.t.Fatal(err)
	}
	for member, role := range members {
		if _, err := f.pool.Exec(f.t.Context(), "INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", boardID, pgUUID(member), role); err != nil {
			f.t.Fatal(err)
		}
	}
	return uuid.UUID(boardID.Bytes)
}

func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }

func identityCtx(t *testing.T, userID, sessionID uuid.UUID) context.Context {
	t.Helper()
	return auth.WithIdentity(t.Context(), auth.Identity{UserID: userID, SessionID: sessionID})
}

func decodeTicket(t *testing.T, token string) map[string]any {
	t.Helper()
	claims := jwt.MapClaims{}
	parsed, err := jwt.ParseWithClaims(token, claims, func(*jwt.Token) (any, error) {
		return []byte(testSecret), nil
	}, jwt.WithValidMethods([]string{"HS256"}))
	if err != nil || !parsed.Valid {
		t.Fatalf("ticket invalid: %v", err)
	}
	return claims
}

func TestTicketClaimsRoundTrip(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	editor := f.user("editor")
	sessionID := uuid.New()
	boardID := f.board(owner, map[uuid.UUID]string{editor: "editor"})
	response, err := f.client.CreateBoardRealtimeTicket(identityCtx(t, editor, sessionID), apigen.CreateBoardRealtimeTicketRequestObject{BoardId: boardID})
	if err != nil {
		t.Fatal(err)
	}
	ticket := apigen.RealtimeTicket(response.(apigen.CreateBoardRealtimeTicket200JSONResponse))
	now := time.Now().UTC()
	if ticket.ExpiresAt.Before(now.Add(55*time.Second)) || ticket.ExpiresAt.After(now.Add(65*time.Second)) {
		t.Fatalf("expires_at=%v", ticket.ExpiresAt)
	}
	claims := decodeTicket(t, ticket.Ticket)
	expectedKeys := []string{"sub", "sid", "bid", "caps", "name", "color", "scope", "exp", "jti"}
	keys := make([]string, 0, len(claims))
	for key := range claims {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	slices.Sort(expectedKeys)
	if !slices.Equal(keys, expectedKeys) {
		t.Fatalf("claim keys=%v", keys)
	}
	if claims["sub"] != editor.String() || claims["sid"] != sessionID.String() || claims["bid"] != boardID.String() {
		t.Fatalf("claims=%v", claims)
	}
	if claims["scope"] != "board" || claims["name"] != "editor" || claims["color"] == "" {
		t.Fatalf("claims=%v", claims)
	}
	if exp, ok := claims["exp"].(float64); !ok || exp != float64(ticket.ExpiresAt.Unix()) {
		t.Fatalf("exp=%v expires_at=%v", claims["exp"], ticket.ExpiresAt)
	}
	if _, err = uuid.Parse(fmt.Sprint(claims["jti"])); err != nil {
		t.Fatalf("jti=%v", claims["jti"])
	}
	caps, ok := claims["caps"].([]any)
	if !ok {
		t.Fatalf("caps=%v", claims["caps"])
	}
	var names []string
	for _, capability := range authz.Capabilities(authz.RoleEditor) {
		names = append(names, string(capability))
	}
	got := make([]string, len(caps))
	for i, cap := range caps {
		got[i] = fmt.Sprint(cap)
	}
	if !slices.Equal(got, names) {
		t.Fatalf("caps=%v want=%v", got, names)
	}
	other := jwt.MapClaims{}
	if _, err = jwt.ParseWithClaims(ticket.Ticket, other, func(*jwt.Token) (any, error) {
		return []byte("different-secret-different-secret"), nil
	}, jwt.WithValidMethods([]string{"HS256"})); err == nil {
		t.Fatal("ticket verified with the wrong secret")
	}
}

func TestBoardTicketRequiresMembership(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	outsider := f.user("outsider")
	boardID := f.board(owner, nil)
	_, err := f.client.CreateBoardRealtimeTicket(identityCtx(t, outsider, uuid.New()), apigen.CreateBoardRealtimeTicketRequestObject{BoardId: boardID})
	var domain *apperr.Error
	if !errors.As(err, &domain) || domain.Code != "board_not_found" {
		t.Fatalf("err=%v", err)
	}
}

func TestNotificationTicketClaims(t *testing.T) {
	f := newFixture(t)
	user := f.user("owner")
	sessionID := uuid.New()
	response, err := f.client.CreateNotificationRealtimeTicket(identityCtx(t, user, sessionID), apigen.CreateNotificationRealtimeTicketRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	ticket := apigen.RealtimeTicket(response.(apigen.CreateNotificationRealtimeTicket200JSONResponse))
	claims := decodeTicket(t, ticket.Ticket)
	if claims["scope"] != "notifications" || claims["sub"] != user.String() || claims["sid"] != sessionID.String() {
		t.Fatalf("claims=%v", claims)
	}
	bid, present := claims["bid"]
	if !present || bid != nil {
		t.Fatalf("bid=%v present=%v", bid, present)
	}
	caps, ok := claims["caps"].([]any)
	if !ok || len(caps) != 0 {
		t.Fatalf("caps=%v", claims["caps"])
	}
}
