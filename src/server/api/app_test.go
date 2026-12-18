package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHandler(t *testing.T) {
	handler := Handler()
	health := httptest.NewRecorder()
	handler.ServeHTTP(health, httptest.NewRequest(http.MethodGet, "/api/health", nil))
	if health.Code != http.StatusOK {
		t.Fatalf("health returned %d", health.Code)
	}
	if health.Header().Get("Content-Type") != "application/json" || health.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("unexpected health headers: %v", health.Header())
	}
	var body map[string]string
	if err := json.Unmarshal(health.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if len(body) != 2 || body["service"] != "gamebox" || body["backend"] != "go" {
		t.Fatalf("unexpected health body: %v", body)
	}

	missing := httptest.NewRecorder()
	handler.ServeHTTP(missing, httptest.NewRequest(http.MethodGet, "/api/missing", nil))
	if missing.Code != http.StatusNotFound {
		t.Fatalf("unknown route returned %d", missing.Code)
	}
}
