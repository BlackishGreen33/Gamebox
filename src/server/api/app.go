package api

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"

	"gamebox/src/server/auth"
	"gamebox/src/server/billing"
	"gamebox/src/server/daytona"
	"gamebox/src/server/httpjson"
	"gamebox/src/server/jobs"
	"gamebox/src/server/store"
)

var (
	crossOrigin = http.NewCrossOriginProtection()
	errNoStore  = errors.New("database unavailable")
)

type App struct {
	store   *store.Store
	verify  auth.Verifier
	billing billing.Credits
	trigger jobs.Trigger
	daytona daytona.Client
}

func Handler() http.Handler {
	data, _ := store.Open(os.Getenv("DATABASE_URL"))
	return (&App{
		store: data, verify: auth.FromEnv(), billing: billing.New(data), trigger: jobs.FromEnv(), daytona: daytona.FromEnv(),
	}).handler()
}

func (a *App) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		httpjson.Write(w, http.StatusOK, map[string]string{"service": "gamebox", "backend": "go"})
	})
	mux.Handle("PATCH /api/sidebar", a.verify.Wrap(a.sidebar))
	mux.Handle("GET /api/workspace", a.verify.Wrap(a.workspace))
	mux.Handle("GET /api/games/{id}", a.verify.Wrap(a.gamePage))
	mux.Handle("PATCH /api/games/{id}", a.verify.Wrap(a.renameGame))
	mux.Handle("POST /api/projects", a.verify.Wrap(a.organizeProject))
	mux.Handle("POST /api/conversations", a.verify.Wrap(a.conversation))
	mux.HandleFunc("GET /api/conversation-shares/{id}", a.sharedConversation)
	mux.Handle("GET /api/credits", a.verify.Wrap(a.credits))
	mux.Handle("POST /api/credits", a.verify.Wrap(a.credits))
	mux.Handle("POST /api/games/{id}/session-access", a.verify.Wrap(a.chatSessionAccess))
	mux.Handle("GET /api/games/{id}/chat", a.verify.Wrap(a.recoverChat))
	mux.Handle("POST /api/games", a.verify.Wrap(a.createGame))
	mux.Handle("POST /api/games/{id}/assets", a.verify.Wrap(a.uploadAsset))
	mux.Handle("DELETE /api/games/{id}", a.verify.Wrap(a.deleteGame))
	mux.Handle("GET /api/games/{id}/preview", a.verify.Wrap(a.preview))
	mux.Handle("POST /api/games/{id}/versions", a.verify.Wrap(a.changeVersion))
	mux.HandleFunc("GET /api/public-games/{gameId}/{shareId}", a.publicGame)
	return mux
}

func private(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "private, no-store")
}

func mutationSession(w http.ResponseWriter, r *http.Request) (auth.Session, bool) {
	private(w)
	if crossOrigin.Check(r) != nil {
		httpjson.Error(w, http.StatusForbidden, "Forbidden")
		return auth.Session{}, false
	}
	session := auth.Current(r)
	if session.OrgID == "" {
		httpjson.Error(w, http.StatusUnauthorized, "Unauthorized")
		return auth.Session{}, false
	}
	return session, true
}

func failed(w http.ResponseWriter, r *http.Request, message string, err error) {
	if r.Context().Err() == nil {
		slog.ErrorContext(r.Context(), message, "errorType", fmt.Sprintf("%T", err))
	}
	httpjson.Error(w, http.StatusInternalServerError, message)
}
