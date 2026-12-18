package api

import (
	"errors"
	"net/http"
	"strings"
	"unicode/utf16"

	"gamebox/src/server/auth"
	"gamebox/src/server/httpjson"
	"gamebox/src/server/store"
)

func (a *App) recoverChat(w http.ResponseWriter, r *http.Request) {
	private(w)
	var pending string
	if values, ok := r.URL.Query()["pendingDelivery"]; ok {
		if len(values) != 1 || values[0] == "" || len(utf16.Encode([]rune(values[0]))) > 1024 {
			httpjson.Error(w, http.StatusBadRequest, "Invalid delivery ID")
			return
		}
		pending = values[0]
	}
	id := strings.ToLower(r.PathValue("id"))
	session := auth.Current(r)
	if session.OrgID == "" || !httpjson.IsGUID(id) {
		httpjson.Error(w, http.StatusNotFound, "Game not found")
		return
	}
	if a.store == nil {
		failed(w, r, "Chat is unavailable", errNoStore)
		return
	}
	chat, err := a.store.Chat(r.Context(), session.OrgID, id)
	if errors.Is(err, store.ErrGameNotFound) {
		httpjson.Error(w, http.StatusNotFound, "Game not found")
		return
	}
	if err != nil {
		failed(w, r, "Chat is unavailable", err)
		return
	}
	snapshot, err := a.trigger.Recover(r.Context(), id, pending, chat)
	if err != nil {
		failed(w, r, "Chat is unavailable", err)
		return
	}
	httpjson.Write(w, http.StatusOK, snapshot)
}
