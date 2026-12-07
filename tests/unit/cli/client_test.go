package cli_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/versity/versity/cli"
)

func TestClientHealth(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/health" {
			t.Fatalf("unexpected path %s", request.URL.Path)
		}
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"status":"ok"}`))
	}))
	defer server.Close()

	if err := cli.NewClient(server.URL + "/").Health(context.Background()); err != nil {
		t.Fatalf("health check: %v", err)
	}
}

func TestClientRegisterStoresIdentity(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodPost || request.URL.Path != "/api/v1/auth/register" {
			t.Fatalf("unexpected request %s %s", request.Method, request.URL.Path)
		}
		var body map[string]string
		if err := json.NewDecoder(request.Body).Decode(&body); err != nil {
			t.Fatalf("decode body: %v", err)
		}
		if body["invitation_code"] != "vsi_code" || body["display_name"] != "Alice" {
			t.Fatalf("unexpected body %v", body)
		}
		writer.WriteHeader(http.StatusCreated)
		_, _ = writer.Write([]byte(`{"user":{"id":"user-1","display_name":"Alice","is_admin":false},"token":"vst_token"}`))
	}))
	defer server.Close()

	client := cli.NewClient(server.URL)
	user, token, err := client.Register(context.Background(), "vsi_code", "Alice")
	if err != nil {
		t.Fatalf("register: %v", err)
	}
	if user.DisplayName != "Alice" || token != "vst_token" || client.UserID != "user-1" {
		t.Fatalf("unexpected result %+v %q %q", user, token, client.UserID)
	}
}

func TestClientReturnsServerErrorMessage(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusForbidden)
		_, _ = writer.Write([]byte(`{"error":"invitation code is invalid, expired or already used"}`))
	}))
	defer server.Close()

	_, _, err := cli.NewClient(server.URL).Register(context.Background(), "vsi_code", "Alice")
	var apiError *cli.APIError
	if !errors.As(err, &apiError) {
		t.Fatalf("expected APIError, got %v", err)
	}
	if apiError.StatusCode != http.StatusForbidden || !strings.Contains(err.Error(), "already used") {
		t.Fatalf("unexpected error %v", err)
	}
}

func TestClientMeSendsBearerToken(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.Header.Get("Authorization") != "Bearer vst_token" {
			writer.WriteHeader(http.StatusUnauthorized)
			return
		}
		_, _ = writer.Write([]byte(`{"id":"user-1","display_name":"Alice","is_admin":true}`))
	}))
	defer server.Close()

	client := cli.NewClient(server.URL)
	client.Token = "vst_token"
	user, err := client.Me(context.Background())
	if err != nil || !user.IsAdmin {
		t.Fatalf("unexpected result %+v %v", user, err)
	}
}
