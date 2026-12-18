package jobs

import (
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
)

func TestEndSessionCancelsBeforeClosing(t *testing.T) {
	var requests []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests = append(requests, r.Method+" "+r.URL.Path)
		if r.Header.Get("x-trigger-branch") != "gamebox-vercel" {
			t.Errorf("request used the wrong Trigger branch")
		}
		switch r.URL.Path {
		case "/api/v1/sessions/game":
			io.WriteString(w, `{"currentRunId":"run_1","closedAt":null}`)
		case "/api/v2/runs/run_1/cancel":
			w.WriteHeader(http.StatusConflict)
		case "/api/v1/sessions/game/close":
			w.WriteHeader(http.StatusNoContent)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	t.Setenv("TRIGGER_API_URL", server.URL)
	t.Setenv("TRIGGER_SECRET_KEY", "demo")
	t.Setenv("TRIGGER_PREVIEW_BRANCH", "gamebox-vercel")
	t.Setenv("VERCEL_GIT_COMMIT_REF", "main")
	FromEnv().EndSession(t.Context(), "game")
	want := []string{"GET /api/v1/sessions/game", "POST /api/v2/runs/run_1/cancel", "POST /api/v1/sessions/game/close"}
	if !reflect.DeepEqual(requests, want) {
		t.Fatalf("request order is %v, want %v", requests, want)
	}
}
