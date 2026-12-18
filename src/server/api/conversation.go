package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"gamebox/src/server/conversation"
	"gamebox/src/server/httpjson"
	"gamebox/src/server/jstext"
	"gamebox/src/server/store"
)

type referenceInput struct {
	GameID    string          `json:"gameId"`
	MessageID json.RawMessage `json:"messageId"`
}

func (input referenceInput) parse() (conversation.Reference, bool) {
	var cutoff string
	if !httpjson.IsGUID(input.GameID) ||
		(len(input.MessageID) > 0 && (json.Unmarshal(input.MessageID, &cutoff) != nil || !conversation.ValidMessageID(cutoff))) {
		return conversation.Reference{}, false
	}
	return conversation.Reference{GameID: strings.ToLower(input.GameID), MessageID: cutoff}, true
}

func parseReferences(input []referenceInput) ([]conversation.Reference, bool) {
	if len(input) > conversation.MaxReferences {
		return nil, false
	}
	references := make([]conversation.Reference, 0, len(input))
	for _, value := range input {
		ref, valid := value.parse()
		if !valid {
			return nil, false
		}
		references = append(references, ref)
	}
	return references, true
}

func (a *App) conversation(w http.ResponseWriter, r *http.Request) {
	session, ok := mutationSession(w, r)
	if !ok {
		return
	}
	var input struct {
		Action     string           `json:"action"`
		GameID     string           `json:"gameId"`
		Reference  referenceInput   `json:"reference"`
		References []referenceInput `json:"references"`
		Title      string           `json:"title"`
	}
	if !httpjson.IsJSON(r) || httpjson.Decode(w, r, &input, 17<<18) != nil {
		httpjson.Error(w, http.StatusBadRequest, "Invalid conversation request")
		return
	}
	if a.store == nil {
		failed(w, r, "Could not process conversation", errNoStore)
		return
	}

	ctx, orgID := r.Context(), session.OrgID
	var result any
	var err error
	switch input.Action {
	case "resolve", "fork":
		ref, valid := input.Reference.parse()
		title := jstext.Title(input.Title)
		if !valid || (input.Action == "fork" && title == "") {
			httpjson.Error(w, http.StatusBadRequest, "Invalid conversation reference")
			return
		}
		if input.Action == "resolve" {
			var label string
			label, err = a.store.ResolveReference(ctx, orgID, ref)
			result = map[string]string{"title": label}
		} else {
			var id string
			id, err = a.store.Fork(ctx, orgID, title, ref)
			result = map[string]string{"id": id}
		}
	case "context":
		if input.GameID != "" && !httpjson.IsGUID(input.GameID) {
			httpjson.Error(w, http.StatusNotFound, "Not Found")
			return
		}
		if input.References == nil || len(input.References) > conversation.MaxReferences {
			httpjson.Error(w, http.StatusBadRequest, "Invalid conversation references")
			return
		}
		references, valid := parseReferences(input.References)
		if !valid {
			httpjson.Error(w, http.StatusBadRequest, "Invalid conversation reference")
			return
		}
		var contextText *string
		contextText, err = a.store.ReferenceContext(ctx, orgID, input.GameID, references)
		result = map[string]*string{"context": contextText}
	case "getShare", "share", "revokeShare":
		if !httpjson.IsGUID(input.GameID) {
			httpjson.Error(w, http.StatusNotFound, "Not Found")
			return
		}
		var id *string
		switch input.Action {
		case "getShare":
			id, err = a.store.ConversationShare(ctx, orgID, input.GameID)
		case "share":
			var created string
			created, err = a.store.ShareConversation(ctx, orgID, input.GameID)
			id = &created
		case "revokeShare":
			err = a.store.RevokeConversationShare(ctx, orgID, input.GameID)
		}
		result = map[string]*string{"id": id}
	default:
		httpjson.Error(w, http.StatusBadRequest, "Invalid conversation request")
		return
	}

	switch {
	case err == nil:
		httpjson.Write(w, http.StatusOK, result)
	case errors.Is(err, store.ErrGameNotFound):
		httpjson.Error(w, http.StatusNotFound, "Not Found")
	case errors.Is(err, conversation.ErrMessageNotFound), errors.Is(err, conversation.ErrReference):
		httpjson.Error(w, http.StatusNotFound, err.Error())
	case errors.Is(err, conversation.ErrEmpty):
		httpjson.Error(w, http.StatusConflict, err.Error())
	default:
		failed(w, r, "Could not process conversation", err)
	}
}

func (a *App) sharedConversation(w http.ResponseWriter, r *http.Request) {
	private(w)
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	w.Header().Set("Referrer-Policy", "no-referrer")
	id := r.PathValue("id")
	if !httpjson.IsGUID(id) {
		httpjson.Error(w, http.StatusNotFound, "Share not found")
		return
	}
	if a.store == nil {
		failed(w, r, "Could not read share", errNoStore)
		return
	}
	share, err := a.store.SharedConversation(r.Context(), id)
	if errors.Is(err, store.ErrShareNotFound) {
		httpjson.Error(w, http.StatusNotFound, err.Error())
		return
	}
	if err != nil {
		failed(w, r, "Could not read share", err)
		return
	}
	httpjson.Write(w, http.StatusOK, share)
}
