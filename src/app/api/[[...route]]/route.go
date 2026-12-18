package route

import (
	"net/http"

	"gamebox/src/server/api"
)

var handler = api.Handler()

func GET(w http.ResponseWriter, r *http.Request) {
	handler.ServeHTTP(w, r)
}

func PATCH(w http.ResponseWriter, r *http.Request) {
	handler.ServeHTTP(w, r)
}

func POST(w http.ResponseWriter, r *http.Request) {
	handler.ServeHTTP(w, r)
}

func DELETE(w http.ResponseWriter, r *http.Request) {
	handler.ServeHTTP(w, r)
}
