package api

import (
	"encoding/json"
	"net/http"
	"strings"
)

type loginRequest struct {
	DisplayName string `json:"display_name"`
}

type loginResponse struct {
	User  User   `json:"user"`
	Token string `json:"token"`
}

func loginHandler(store *AuthStore) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		var payload loginRequest
		if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
			writeJSON(writer, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
			return
		}

		user, token, err := store.Login(payload.DisplayName)
		if err != nil {
			writeJSON(writer, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(writer, http.StatusCreated, loginResponse{User: user, Token: token})
	}
}

func requireAuth(store *AuthStore, next http.Handler) http.Handler {
	return http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		const prefix = "Bearer "
		header := request.Header.Get("Authorization")
		if !strings.HasPrefix(header, prefix) {
			writeJSON(writer, http.StatusUnauthorized, map[string]string{"error": "missing bearer token"})
			return
		}
		if _, ok := store.Authenticate(strings.TrimSpace(strings.TrimPrefix(header, prefix))); !ok {
			writeJSON(writer, http.StatusUnauthorized, map[string]string{"error": "invalid bearer token"})
			return
		}
		next.ServeHTTP(writer, request)
	})
}
