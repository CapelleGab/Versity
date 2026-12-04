package api_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/versity/versity/api"
)

func TestLoginHandlerAndAuthenticationMiddleware(t *testing.T) {
	handler := api.NewHandler()

	loginRequest := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(`{"display_name":"Alice"}`))
	loginRecorder := httptest.NewRecorder()
	handler.ServeHTTP(loginRecorder, loginRequest)

	if loginRecorder.Code != http.StatusCreated || !strings.Contains(loginRecorder.Body.String(), `"token"`) {
		t.Fatalf("unexpected login response: %d %s", loginRecorder.Code, loginRecorder.Body.String())
	}

	projectsRequest := httptest.NewRequest(http.MethodGet, "/api/v1/projects", nil)
	projectsRecorder := httptest.NewRecorder()
	handler.ServeHTTP(projectsRecorder, projectsRequest)
	if projectsRecorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected unauthenticated request to return %d, got %d", http.StatusUnauthorized, projectsRecorder.Code)
	}
}
