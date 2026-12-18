package api

import (
	"net/http"

	"gamebox/src/server/auth"
	"gamebox/src/server/billing"
	"gamebox/src/server/httpjson"
)

const outOfCredits = "This organization is out of credits. Add more from the billing page to keep building."

func (a *App) credits(w http.ResponseWriter, r *http.Request) {
	private(w)
	if crossOrigin.Check(r) != nil {
		httpjson.Error(w, http.StatusForbidden, "Forbidden")
		return
	}
	session := auth.Current(r)
	if session.UserID == "" {
		httpjson.Error(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	enabled, err := billing.Metered()
	if err != nil {
		failed(w, r, "Could not read credits", err)
		return
	}
	var amount *string
	if enabled {
		balance, err := a.billing.Balance(r.Context(), session.OrgID, r.Method == http.MethodPost)
		if err != nil {
			failed(w, r, "Could not read credits", err)
			return
		}
		value := balance.String()
		amount = &value
	}
	httpjson.Write(w, http.StatusOK, map[string]*string{"credits": amount})
}

func (a *App) chatSessionAccess(w http.ResponseWriter, r *http.Request) {
	session, ok := mutationSession(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if !httpjson.IsGUID(id) {
		httpjson.Error(w, http.StatusNotFound, "Not Found")
		return
	}
	var input struct {
		Start *bool `json:"start"`
	}
	if !httpjson.IsJSON(r) || httpjson.Decode(w, r, &input, 4096) != nil || input.Start == nil {
		httpjson.Error(w, http.StatusBadRequest, "Invalid session request")
		return
	}
	if a.store == nil {
		failed(w, r, "Could not authorize session", errNoStore)
		return
	}
	exists, err := a.store.GameExists(r.Context(), session.OrgID, id)
	if err != nil {
		failed(w, r, "Could not authorize session", err)
		return
	}
	if !exists {
		httpjson.Error(w, http.StatusNotFound, "Not Found")
		return
	}
	if *input.Start {
		allowed, err := a.billing.CanStart(r.Context(), session.OrgID)
		if err != nil {
			failed(w, r, "Could not authorize session", err)
			return
		}
		if !allowed {
			httpjson.Error(w, http.StatusPaymentRequired, outOfCredits)
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}
