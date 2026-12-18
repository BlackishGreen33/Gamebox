package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"unicode/utf16"

	"gamebox/src/server/auth"
	"gamebox/src/server/conversation"
	"gamebox/src/server/httpjson"
	"gamebox/src/server/jstext"
	"gamebox/src/server/store"
)

func (a *App) workspace(w http.ResponseWriter, r *http.Request) {
	private(w)
	session := auth.Current(r)
	if session.UserID == "" {
		httpjson.Error(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	if session.OrgID == "" {
		httpjson.Write(w, http.StatusOK, store.Workspace{Games: []store.SidebarGame{}, Projects: []store.SidebarProject{}})
		return
	}
	if a.store == nil {
		failed(w, r, "Could not load workspace", errNoStore)
		return
	}
	work, err := a.store.Workspace(r.Context(), session.OrgID, session.UserID)
	if err != nil {
		failed(w, r, "Could not load workspace", err)
		return
	}
	httpjson.Write(w, http.StatusOK, work)
}

func (a *App) gamePage(w http.ResponseWriter, r *http.Request) {
	private(w)
	session, id := auth.Current(r), r.PathValue("id")
	if session.OrgID == "" || !httpjson.IsGUID(id) {
		httpjson.Error(w, http.StatusNotFound, "Game not found")
		return
	}
	if a.store == nil {
		failed(w, r, "Could not load game", errNoStore)
		return
	}
	game, err := a.store.GamePage(r.Context(), session.OrgID, id)
	if errors.Is(err, store.ErrGameNotFound) {
		httpjson.Error(w, http.StatusNotFound, "Game not found")
		return
	}
	if err != nil {
		failed(w, r, "Could not load game", err)
		return
	}
	game.Messages = conversation.Display(game.Messages)
	httpjson.Write(w, http.StatusOK, game)
}

func (a *App) renameGame(w http.ResponseWriter, r *http.Request) {
	session, ok := mutationSession(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if !httpjson.IsGUID(id) {
		httpjson.Error(w, http.StatusNotFound, "Not Found")
		return
	}
	var body struct {
		Title json.RawMessage `json:"title"`
	}
	if !httpjson.IsJSON(r) || httpjson.Decode(w, r, &body, 64<<10) != nil {
		httpjson.Error(w, http.StatusBadRequest, "Invalid title")
		return
	}
	if a.store == nil {
		failed(w, r, "Could not rename game", errNoStore)
		return
	}
	var title string
	json.Unmarshal(body.Title, &title)
	changed, err := a.store.RenameGame(r.Context(), session.OrgID, id, jstext.Title(title))
	if errors.Is(err, store.ErrGameNotFound) {
		httpjson.Error(w, http.StatusNotFound, "Not Found")
		return
	}
	if err != nil {
		failed(w, r, "Could not rename game", err)
		return
	}
	httpjson.Write(w, http.StatusOK, map[string]bool{"changed": changed})
}

func (a *App) organizeProject(w http.ResponseWriter, r *http.Request) {
	session, ok := mutationSession(w, r)
	if !ok {
		return
	}
	var body struct {
		Kind  string `json:"kind"`
		ID    string `json:"id"`
		Title string `json:"title"`
	}
	if !httpjson.IsJSON(r) || httpjson.Decode(w, r, &body, 64<<10) != nil {
		httpjson.Error(w, http.StatusBadRequest, "Invalid project change")
		return
	}
	title := jstext.Trim(body.Title)
	if !validProjectChange(body.Kind, body.ID, title) {
		httpjson.Error(w, http.StatusBadRequest, "Invalid project change")
		return
	}
	if a.store == nil {
		failed(w, r, "Could not save project", errNoStore)
		return
	}
	err := a.store.OrganizeProject(r.Context(), session.OrgID, body.ID, body.Kind, title)
	if errors.Is(err, store.ErrProjectNotFound) {
		httpjson.Error(w, http.StatusNotFound, err.Error())
		return
	}
	if err != nil {
		failed(w, r, "Could not save project", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func validProjectChange(kind, id, title string) bool {
	switch kind {
	case "create", "rename":
		return (kind == "create" || httpjson.IsGUID(id)) && title != "" && len(utf16.Encode([]rune(title))) <= jstext.TitleLimit
	case "remove":
		return httpjson.IsGUID(id)
	default:
		return false
	}
}
