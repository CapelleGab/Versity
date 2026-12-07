package cli_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/versity/versity/cli"
)

func TestInstallHooks(t *testing.T) {
	root := t.TempDir()
	if err := os.Mkdir(filepath.Join(root, ".git"), 0o755); err != nil {
		t.Fatalf("create git directory: %v", err)
	}

	if err := cli.InstallHooks(root, "project-1", "/usr/local/bin/versity"); err != nil {
		t.Fatalf("install hooks: %v", err)
	}

	project, err := os.ReadFile(filepath.Join(root, ".versity", "project"))
	if err != nil || string(project) != "project-1\n" {
		t.Fatalf("unexpected project metadata: %q, %v", project, err)
	}
	hook, err := os.ReadFile(filepath.Join(root, ".git", "hooks", "pre-commit"))
	if err != nil || !strings.Contains(string(hook), "git check") {
		t.Fatalf("unexpected hook: %s, %v", hook, err)
	}
}

func TestCheckFilesComparesPathsLikeTheServer(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		switch request.URL.Path {
		case "/api/v1/auth/me":
			_, _ = writer.Write([]byte(`{"id":"me","display_name":"Me"}`))
		case "/api/v1/projects/project-1/locks":
			_, _ = writer.Write([]byte(`[
				{"id":"1","path":"Content/Hero.uasset","owner_user_id":"other","status":"active"},
				{"id":"2","path":"Content/Mine.uasset","owner_user_id":"me","status":"active"}
			]`))
		default:
			t.Fatalf("unexpected path %s", request.URL.Path)
		}
	}))
	defer server.Close()

	client := cli.NewClient(server.URL)
	client.Token = "vst_token"
	ctx := context.Background()

	if err := client.CheckFiles(ctx, "project-1", []string{"Content/Mine.uasset", "Content/Free.uasset"}); err != nil {
		t.Fatalf("own and free files must pass: %v", err)
	}
	err := client.CheckFiles(ctx, "project-1", []string{"./content\\HERO.uasset"})
	if !errors.Is(err, cli.ErrLockedByOtherUser) {
		t.Fatalf("expected ErrLockedByOtherUser, got %v", err)
	}
}
