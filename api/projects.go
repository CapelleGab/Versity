package api

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"sort"
	"strings"
	"sync"
	"time"
)

var (
	ErrProjectNameRequired   = errors.New("project name is required")
	ErrRepositoryURLRequired = errors.New("repository URL is required")
	ErrProjectNotFound       = errors.New("project not found")
)

type Project struct {
	ID            string    `json:"id"`
	Name          string    `json:"name"`
	RepositoryURL string    `json:"repository_url"`
	CreatedAt     time.Time `json:"created_at"`
}

type ProjectStore interface {
	CreateProject(name, repositoryURL string) (Project, error)
	ListProjects() []Project
	GetProject(id string) (Project, error)
}

type MemoryProjectStore struct {
	mu       sync.RWMutex
	projects map[string]Project
}

func NewMemoryProjectStore() *MemoryProjectStore {
	return &MemoryProjectStore{projects: make(map[string]Project)}
}

func (store *MemoryProjectStore) CreateProject(name, repositoryURL string) (Project, error) {
	name = strings.TrimSpace(name)
	repositoryURL = strings.TrimSpace(repositoryURL)
	if name == "" {
		return Project{}, ErrProjectNameRequired
	}
	if repositoryURL == "" {
		return Project{}, ErrRepositoryURLRequired
	}

	id, err := newProjectID()
	if err != nil {
		return Project{}, err
	}
	project := Project{
		ID:            id,
		Name:          name,
		RepositoryURL: repositoryURL,
		CreatedAt:     time.Now().UTC(),
	}

	store.mu.Lock()
	store.projects[project.ID] = project
	store.mu.Unlock()
	return project, nil
}

func (store *MemoryProjectStore) ListProjects() []Project {
	store.mu.RLock()
	projects := make([]Project, 0, len(store.projects))
	for _, project := range store.projects {
		projects = append(projects, project)
	}
	store.mu.RUnlock()

	sort.Slice(projects, func(i, j int) bool { return projects[i].CreatedAt.Before(projects[j].CreatedAt) })
	return projects
}

func (store *MemoryProjectStore) GetProject(id string) (Project, error) {
	store.mu.RLock()
	project, ok := store.projects[id]
	store.mu.RUnlock()
	if !ok {
		return Project{}, ErrProjectNotFound
	}
	return project, nil
}

func newProjectID() (string, error) {
	bytes := make([]byte, 12)
	if _, err := rand.Read(bytes); err != nil {
		return "", err
	}
	return "project_" + hex.EncodeToString(bytes), nil
}
