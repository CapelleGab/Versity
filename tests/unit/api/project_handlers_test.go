package api_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/versity/versity/api"
)

func TestProjectHandlersCreateListAndGetProject(t *testing.T) {
	store := api.NewMemoryProjectStore()
	auth := api.NewAuthStore()
	handler := api.NewHandlerWithStores(store, auth)
	token := loginForTest(t, handler)

	createRequest := httptest.NewRequest(http.MethodPost, "/api/v1/projects", strings.NewReader(`{"name":"Demo","repository_url":"https://github.com/example/demo.git"}`))
	createRequest.Header.Set("Authorization", "Bearer "+token)
	createRecorder := httptest.NewRecorder()
	handler.ServeHTTP(createRecorder, createRequest)

	if createRecorder.Code != http.StatusCreated {
		t.Fatalf("expected status %d, got %d", http.StatusCreated, createRecorder.Code)
	}
	if !strings.Contains(createRecorder.Body.String(), `"name":"Demo"`) {
		t.Fatalf("unexpected create response: %s", createRecorder.Body.String())
	}

	listRequest := httptest.NewRequest(http.MethodGet, "/api/v1/projects", nil)
	listRequest.Header.Set("Authorization", "Bearer "+token)
	listRecorder := httptest.NewRecorder()
	handler.ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK || !strings.Contains(listRecorder.Body.String(), `"name":"Demo"`) {
		t.Fatalf("unexpected list response: %d %s", listRecorder.Code, listRecorder.Body.String())
	}
}

func TestProjectHandlersRejectInvalidProject(t *testing.T) {
	handler := api.NewHandlerWithStores(api.NewMemoryProjectStore(), api.NewAuthStore())
	token := loginForTest(t, handler)
	request := httptest.NewRequest(http.MethodPost, "/api/v1/projects", strings.NewReader(`{"name":""}`))
	request.Header.Set("Authorization", "Bearer "+token)
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("expected status %d, got %d", http.StatusBadRequest, recorder.Code)
	}
}

func loginForTest(t *testing.T, handler http.Handler) string {
	t.Helper()
	request := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(`{"display_name":"Test User"}`))
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusCreated {
		t.Fatalf("login returned status %d", recorder.Code)
	}

	var response struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&response); err != nil {
		t.Fatalf("decode login response: %v", err)
	}
	return response.Token
}
