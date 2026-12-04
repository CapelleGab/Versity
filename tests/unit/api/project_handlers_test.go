package api_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/versity/versity/api"
)

func TestProjectHandlersCreateListAndGetProject(t *testing.T) {
	store := api.NewMemoryProjectStore()
	handler := api.NewHandlerWithProjectStore(store)

	createRequest := httptest.NewRequest(http.MethodPost, "/api/v1/projects", strings.NewReader(`{"name":"Demo","repository_url":"https://github.com/example/demo.git"}`))
	createRecorder := httptest.NewRecorder()
	handler.ServeHTTP(createRecorder, createRequest)

	if createRecorder.Code != http.StatusCreated {
		t.Fatalf("expected status %d, got %d", http.StatusCreated, createRecorder.Code)
	}
	if !strings.Contains(createRecorder.Body.String(), `"name":"Demo"`) {
		t.Fatalf("unexpected create response: %s", createRecorder.Body.String())
	}

	listRequest := httptest.NewRequest(http.MethodGet, "/api/v1/projects", nil)
	listRecorder := httptest.NewRecorder()
	handler.ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK || !strings.Contains(listRecorder.Body.String(), `"name":"Demo"`) {
		t.Fatalf("unexpected list response: %d %s", listRecorder.Code, listRecorder.Body.String())
	}
}

func TestProjectHandlersRejectInvalidProject(t *testing.T) {
	handler := api.NewHandlerWithProjectStore(api.NewMemoryProjectStore())
	request := httptest.NewRequest(http.MethodPost, "/api/v1/projects", strings.NewReader(`{"name":""}`))
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("expected status %d, got %d", http.StatusBadRequest, recorder.Code)
	}
}
