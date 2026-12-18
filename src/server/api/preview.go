package api

import (
	"log/slog"
	"net/http"
	"strings"

	"gamebox/src/server/auth"
	"gamebox/src/server/daytona"
	"gamebox/src/server/httpjson"
)

func (a *App) preview(w http.ResponseWriter, r *http.Request) {
	private(w)
	const unavailable = "Preview is unavailable"
	id, ok := a.scopedSandbox(w, r, auth.Current(r).OrgID, r.PathValue("id"), unavailable)
	if !ok {
		return
	}
	if id == "" {
		httpjson.Error(w, http.StatusConflict, "Game has no sandbox yet")
		return
	}
	ctx := r.Context()
	sandbox, err := a.daytona.Running(ctx, id)
	if err != nil {
		failed(w, r, unavailable, err)
		return
	}
	result, err := a.daytona.Preview(ctx, sandbox)
	if err != nil {
		failed(w, r, unavailable, err)
		return
	}
	httpjson.Write(w, http.StatusOK, result)
}

func (a *App) changeVersion(w http.ResponseWriter, r *http.Request) {
	private(w)
	if crossOrigin.Check(r) != nil {
		httpjson.Error(w, http.StatusForbidden, "Invalid request")
		return
	}
	mediaType, _, _ := strings.Cut(r.Header.Get("Content-Type"), ";")
	if mediaType != "application/json" {
		httpjson.Error(w, http.StatusUnsupportedMediaType, "Invalid request")
		return
	}
	var action daytona.VersionAction
	if httpjson.Decode(w, r, &action, 16<<10) != nil || !action.Valid() {
		httpjson.Error(w, http.StatusBadRequest, "Invalid version action")
		return
	}
	const unavailable = "Game versions are unavailable"
	id, ok := a.scopedSandbox(w, r, auth.Current(r).OrgID, r.PathValue("id"), unavailable)
	if !ok {
		return
	}
	if id == "" {
		httpjson.Error(w, http.StatusConflict, "unavailable")
		return
	}
	ctx := r.Context()
	sandbox, err := a.daytona.Running(ctx, id)
	if err != nil {
		failed(w, r, unavailable, err)
		return
	}
	result, err := a.daytona.ChangeVersion(ctx, sandbox, action)
	if err != nil {
		failed(w, r, unavailable, err)
		return
	}
	if result.Status != "ok" {
		httpjson.Error(w, http.StatusConflict, result.Status)
		return
	}
	httpjson.Write(w, http.StatusOK, struct {
		Versions *daytona.Versions `json:"versions,omitempty"`
	}{result.Versions})
}

func (a *App) publicGame(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	gameID, shareID := r.PathValue("gameId"), r.PathValue("shareId")
	if a.store != nil && httpjson.IsGUID(gameID) && daytona.IsShareID(shareID) {
		id, err := a.store.PublishedGameSandbox(r.Context(), gameID)
		if err == nil && id != "" {
			result := a.daytona.PublishedPreview(r.Context(), id, shareID)
			if result.Status != "" {
				httpjson.Write(w, http.StatusOK, result)
				return
			}
		} else if err != nil {
			slog.DebugContext(r.Context(), "Could not look up the published game")
		}
	}
	httpjson.Error(w, http.StatusNotFound, "Game not found")
}
