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
	return NewHandlerWithProjectStore(NewMemoryProjectStore())
}

func NewHandlerWithProjectStore(projects ProjectStore) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", healthHandler)
	mux.HandleFunc("GET /api/v1/projects", listProjectsHandler(projects))
	mux.HandleFunc("POST /api/v1/projects", createProjectHandler(projects))
	mux.HandleFunc("GET /api/v1/projects/{id}", getProjectHandler(projects))
	return mux
}

func healthHandler(writer http.ResponseWriter, _ *http.Request) {
	writer.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(writer).Encode(healthResponse{Status: "ok"})
}
