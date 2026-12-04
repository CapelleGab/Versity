package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
)

type User struct {
	ID          string `json:"id"`
	DisplayName string `json:"display_name"`
}

type Project struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	RepositoryURL string `json:"repository_url"`
}

type Lock struct {
	ID          string `json:"id"`
	ProjectID   string `json:"project_id"`
	Path        string `json:"path"`
	OwnerUserID string `json:"owner_user_id"`
	Status      string `json:"status"`
}

type Client struct {
	BaseURL    string
	Token      string
	UserID     string
	HTTPClient *http.Client
}

func NewClient(baseURL string) *Client {
	return &Client{
		BaseURL:    strings.TrimRight(baseURL, "/"),
		HTTPClient: http.DefaultClient,
	}
}

func (client *Client) Login(ctx context.Context, displayName string) (User, string, error) {
	var response struct {
		User  User   `json:"user"`
		Token string `json:"token"`
	}
	if err := client.request(ctx, http.MethodPost, "/api/v1/auth/login", map[string]string{
		"display_name": displayName,
	}, &response); err != nil {
		return User{}, "", err
	}
	client.Token = response.Token
	client.UserID = response.User.ID
	return response.User, response.Token, nil
}

func (client *Client) Logout(ctx context.Context) error {
	return client.request(ctx, http.MethodPost, "/api/v1/auth/logout", nil, nil)
}

func (client *Client) CreateProject(ctx context.Context, name, repositoryURL string) (Project, error) {
	var project Project
	err := client.request(ctx, http.MethodPost, "/api/v1/projects", map[string]string{
		"name":           name,
		"repository_url": repositoryURL,
	}, &project)
	return project, err
}

func (client *Client) ListProjects(ctx context.Context) ([]Project, error) {
	var projects []Project
	err := client.request(ctx, http.MethodGet, "/api/v1/projects", nil, &projects)
	return projects, err
}

func (client *Client) AcquireLock(ctx context.Context, projectID, path string) (Lock, error) {
	var lock Lock
	err := client.request(ctx, http.MethodPost, "/api/v1/projects/"+projectID+"/locks", map[string]string{
		"path": path,
	}, &lock)
	return lock, err
}

func (client *Client) ListLocks(ctx context.Context, projectID string) ([]Lock, error) {
	var locks []Lock
	err := client.request(ctx, http.MethodGet, "/api/v1/projects/"+projectID+"/locks", nil, &locks)
	return locks, err
}

func (client *Client) ReleaseLock(ctx context.Context, projectID, lockID string) error {
	return client.request(ctx, http.MethodDelete, "/api/v1/projects/"+projectID+"/locks/"+lockID, nil, nil)
}

func (client *Client) Health(ctx context.Context) error {
	return client.request(ctx, http.MethodGet, "/health", nil, nil)
}

func (client *Client) request(ctx context.Context, method, path string, body any, output any) error {
	var bodyReader *strings.Reader
	if body == nil {
		bodyReader = strings.NewReader("")
	} else {
		encoded, err := json.Marshal(body)
		if err != nil {
			return err
		}
		bodyReader = strings.NewReader(string(encoded))
	}

	request, err := http.NewRequestWithContext(ctx, method, client.BaseURL+path, bodyReader)
	if err != nil {
		return err
	}
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	if client.Token != "" {
		request.Header.Set("Authorization", "Bearer "+client.Token)
	}

	response, err := client.HTTPClient.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()

	if response.StatusCode < http.StatusOK || response.StatusCode >= http.StatusMultipleChoices {
		return fmt.Errorf("request %s %s returned status %d", method, path, response.StatusCode)
	}
	if output == nil {
		return nil
	}
	if err := json.NewDecoder(response.Body).Decode(output); err != nil {
		return err
	}
	return nil
}
