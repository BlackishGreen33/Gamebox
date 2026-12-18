package api

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"

	"gamebox/src/server/auth"
	"gamebox/src/server/httpjson"
	"gamebox/src/server/store"
)

var (
	crossOrigin = http.NewCrossOriginProtection()
	errNoStore  = errors.New("database unavailable")
)

type App struct {
	store  *store.Store
	verify auth.Verifier
}

func Handler() http.Handler {
	data, _ := store.Open(os.Getenv("DATABASE_URL"))
	return (&App{store: data, verify: auth.FromEnv()}).handler()
}

func (a *App) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		httpjson.Write(w, http.StatusOK, map[string]string{"service": "gamebox", "backend": "go"})
	})
	mux.Handle("PATCH /api/sidebar", a.verify.Wrap(a.sidebar))
	return mux
}

func failed(w http.ResponseWriter, r *http.Request, message string, err error) {
	if r.Context().Err() == nil {
		slog.ErrorContext(r.Context(), message, "errorType", fmt.Sprintf("%T", err))
	}
	httpjson.Error(w, http.StatusInternalServerError, message)
}
