package api

import (
	"encoding/json"
	"net/http"
)

type healthResponse struct {
	Status string `json:"status"`
}

// NewHandler creates the HTTP handler for the Versity API.
func NewHandler() http.Handler {
	return NewHandlerWithStores(NewMemoryProjectStore(), NewAuthStore())
}

func NewHandlerWithProjectStore(projects ProjectStore) http.Handler {
	return NewHandlerWithStores(projects, NewAuthStore())
}

func NewHandlerWithStores(projects ProjectStore, auth *AuthStore) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", healthHandler)
	mux.HandleFunc("POST /api/v1/auth/login", loginHandler(auth))
	mux.Handle("GET /api/v1/projects", requireAuth(auth, listProjectsHandler(projects)))
	mux.Handle("POST /api/v1/projects", requireAuth(auth, createProjectHandler(projects)))
	mux.Handle("GET /api/v1/projects/{id}", requireAuth(auth, getProjectHandler(projects)))
	return mux
}

func healthHandler(writer http.ResponseWriter, _ *http.Request) {
	writer.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(writer).Encode(healthResponse{Status: "ok"})
}
