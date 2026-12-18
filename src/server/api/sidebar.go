package api

import (
	"encoding/json"
	"errors"
	"net/http"

	"gamebox/src/server/auth"
	"gamebox/src/server/httpjson"
	"gamebox/src/server/store"
)

type sidebarAction struct {
	GameID string `json:"gameId"`
	Change struct {
		Kind  string          `json:"kind"`
		Value json.RawMessage `json:"value"`
	} `json:"change"`
	ID    string          `json:"id"`
	Kind  string          `json:"kind"`
	Value json.RawMessage `json:"value"`
}

func (a *App) sidebar(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	var body sidebarAction
	if !httpjson.IsJSON(r) || httpjson.Decode(w, r, &body, 64<<10) != nil {
		httpjson.Error(w, http.StatusBadRequest, "Invalid sidebar change")
		return
	}
	gameID, projectID, kind, value, valid := body.values()
	if !valid {
		httpjson.Error(w, http.StatusBadRequest, "Invalid sidebar change")
		return
	}
	if crossOrigin.Check(r) != nil {
		httpjson.Error(w, http.StatusForbidden, "Forbidden")
		return
	}
	session := auth.Current(r)
	if session.OrgID == "" {
		httpjson.Error(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	if a.store == nil {
		failed(w, r, "Could not save sidebar change", errNoStore)
		return
	}

	var err error
	if gameID != "" {
		err = a.store.ChangeGameSidebar(r.Context(), session.OrgID, session.UserID, gameID, kind, value, projectID)
	} else {
		err = a.store.ChangeProjectSidebar(r.Context(), session.OrgID, session.UserID, *projectID, kind, value)
	}
	switch {
	case err == nil:
		w.WriteHeader(http.StatusNoContent)
	case errors.Is(err, store.ErrGameNotFound), errors.Is(err, store.ErrProjectNotFound):
		httpjson.Error(w, http.StatusNotFound, err.Error())
	default:
		failed(w, r, "Could not save sidebar change", err)
	}
}

func (body sidebarAction) values() (gameID string, projectID *string, kind string, value, valid bool) {
	if httpjson.IsGUID(body.GameID) {
		switch body.Change.Kind {
		case "pin", "unread", "archive":
			var flag *bool
			if json.Unmarshal(body.Change.Value, &flag) == nil && flag != nil {
				return body.GameID, nil, body.Change.Kind, *flag, true
			}
		case "project":
			var id *string
			if json.Unmarshal(body.Change.Value, &id) == nil && (id == nil || httpjson.IsGUID(*id)) {
				return body.GameID, id, body.Change.Kind, false, true
			}
		}
	}
	if httpjson.IsGUID(body.ID) {
		switch body.Kind {
		case "pin":
			var flag *bool
			if json.Unmarshal(body.Value, &flag) == nil && flag != nil {
				return "", &body.ID, body.Kind, *flag, true
			}
		case "archive":
			return "", &body.ID, body.Kind, false, true
		}
	}
	return "", nil, "", false, false
}
