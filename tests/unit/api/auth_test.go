package api_test

import (
	"testing"

	"github.com/versity/versity/api"
)

func TestAuthStoreLoginAndAuthenticate(t *testing.T) {
	store := api.NewAuthStore()

	user, token, err := store.Login("  Alice  ")
	if err != nil {
		t.Fatalf("login: %v", err)
	}
	if user.DisplayName != "Alice" || token == "" {
		t.Fatalf("unexpected login result: %+v, %q", user, token)
	}

	authenticated, ok := store.Authenticate(token)
	if !ok || authenticated.ID != user.ID {
		t.Fatalf("unexpected authenticated user: %+v, %v", authenticated, ok)
	}
	if _, ok := store.Authenticate("invalid"); ok {
		t.Fatal("expected invalid token to be rejected")
	}
}

func TestAuthStoreRequiresDisplayName(t *testing.T) {
	_, _, err := api.NewAuthStore().Login(" ")
	if err != api.ErrDisplayNameRequired {
		t.Fatalf("expected display name validation error, got %v", err)
	}
}
