package cli_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/versity/versity/cli"
)

func TestConfigStoreSaveLoadAndClear(t *testing.T) {
	path := filepath.Join(t.TempDir(), "versity", "config.json")
	store := cli.NewConfigStore(path)
	want := cli.Config{
		Server: "https://versity.example.com",
		Token:  "secret-token",
		User:   cli.User{ID: "user-1", DisplayName: "Alice"},
	}

	if err := store.Save(want); err != nil {
		t.Fatalf("save config: %v", err)
	}
	got, err := store.Load()
	if err != nil {
		t.Fatalf("load config: %v", err)
	}
	if got != want {
		t.Fatalf("expected %+v, got %+v", want, got)
	}

	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat config: %v", err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("expected private config permissions, got %o", info.Mode().Perm())
	}

	if err := store.Clear(); err != nil {
		t.Fatalf("clear config: %v", err)
	}
	if _, err := store.Load(); err != cli.ErrConfigNotFound {
		t.Fatalf("expected missing config error, got %v", err)
	}
}
