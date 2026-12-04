package cli_test

import (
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
