package api_test

import (
	"testing"

	"github.com/versity/versity/api"
)

func TestMemoryProjectStoreCreatesAndListsProjects(t *testing.T) {
	store := api.NewMemoryProjectStore()

	project, err := store.CreateProject("  Demo  ", "https://github.com/example/demo.git")
	if err != nil {
		t.Fatalf("create project: %v", err)
	}
	if project.Name != "Demo" {
		t.Fatalf("expected trimmed name, got %q", project.Name)
	}

	projects := store.ListProjects()
	if len(projects) != 1 || projects[0].ID != project.ID {
		t.Fatalf("unexpected projects: %+v", projects)
	}

	loaded, err := store.GetProject(project.ID)
	if err != nil {
		t.Fatalf("get project: %v", err)
	}
	if loaded.ID != project.ID {
		t.Fatalf("expected project %q, got %q", project.ID, loaded.ID)
	}
}

func TestMemoryProjectStoreValidatesRequiredFields(t *testing.T) {
	store := api.NewMemoryProjectStore()

	if _, err := store.CreateProject("", "https://example.com/repo.git"); err != api.ErrProjectNameRequired {
		t.Fatalf("expected name validation error, got %v", err)
	}
	if _, err := store.CreateProject("Demo", ""); err != api.ErrRepositoryURLRequired {
		t.Fatalf("expected repository validation error, got %v", err)
	}
}
