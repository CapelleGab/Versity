package cli

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

var ErrLockedByOtherUser = errors.New("one or more files are locked by another user")

func (client *Client) CheckFiles(ctx context.Context, projectID string, files []string) error {
	if client.UserID == "" {
		return ErrConfigNotFound
	}
	locks, err := client.ListLocks(ctx, projectID)
	if err != nil {
		return err
	}
	owners := make(map[string]string, len(locks))
	for _, lock := range locks {
		owners[normalizePath(lock.Path)] = lock.OwnerUserID
	}
	for _, file := range files {
		if owner, ok := owners[normalizePath(file)]; ok && owner != client.UserID {
			return fmt.Errorf("%w: %s", ErrLockedByOtherUser, file)
		}
	}
	return nil
}

func InstallHooks(repoRoot, projectID, binaryPath string) error {
	if projectID == "" {
		return errors.New("project ID is required")
	}
	gitHooks := filepath.Join(repoRoot, ".git", "hooks")
	if err := os.MkdirAll(gitHooks, 0o755); err != nil {
		return err
	}
	metadataDirectory := filepath.Join(repoRoot, ".versity")
	if err := os.MkdirAll(metadataDirectory, 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(metadataDirectory, "project"), []byte(projectID+"\n"), 0o644); err != nil {
		return err
	}

	hooks := map[string]string{
		"pre-commit": hookScript(binaryPath, "git diff --cached --name-only"),
		"pre-push":   hookScript(binaryPath, "git diff --name-only HEAD~1 HEAD"),
	}
	for name, content := range hooks {
		if err := os.WriteFile(filepath.Join(gitHooks, name), []byte(content), 0o755); err != nil {
			return err
		}
	}
	return nil
}

func hookScript(binaryPath, changedFilesCommand string) string {
	return fmt.Sprintf(`#!/bin/sh
set -eu

project_file=".versity/project"
if [ ! -f "$project_file" ]; then
  exit 0
fi
project=$(tr -d '\n' < "$project_file")
files=$(%s)
if [ -z "$files" ]; then
  exit 0
fi
set -- $files
%s git check --project "$project" --files "$@"
`, changedFilesCommand, binaryPath)
}

func normalizePath(path string) string {
	return strings.TrimPrefix(strings.ReplaceAll(path, "\\", "/"), "./")
}
