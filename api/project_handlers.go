package api

import (
	"encoding/json"
	"errors"
	"net/http"
)

type createProjectRequest struct {
	Name          string `json:"name"`
	RepositoryURL string `json:"repository_url"`
}

func listProjectsHandler(store ProjectStore) http.HandlerFunc {
	return func(writer http.ResponseWriter, _ *http.Request) {
		writeJSON(writer, http.StatusOK, store.ListProjects())
	}
}

func createProjectHandler(store ProjectStore) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		var payload createProjectRequest
		if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
			writeJSON(writer, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}

		project, err := store.CreateProject(payload.Name, payload.RepositoryURL)
		if err != nil {
			writeProjectError(writer, err)
			return
		}
		writeJSON(writer, http.StatusCreated, project)
	}
}

func getProjectHandler(store ProjectStore) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		project, err := store.GetProject(request.PathValue("id"))
		if err != nil {
			writeProjectError(writer, err)
			return
		}
		writeJSON(writer, http.StatusOK, project)
	}
}

func writeProjectError(writer http.ResponseWriter, err error) {
	status := http.StatusBadRequest
	if errors.Is(err, ErrProjectNotFound) {
		status = http.StatusNotFound
	}
	writeJSON(writer, status, map[string]string{"error": err.Error()})
}

func writeJSON(writer http.ResponseWriter, status int, value any) {
	writer.Header().Set("Content-Type", "application/json")
	writer.WriteHeader(status)
	_ = json.NewEncoder(writer).Encode(value)
}
