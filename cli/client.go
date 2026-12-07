package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
)

type User struct {
	ID          string `json:"id"`
	DisplayName string `json:"display_name"`
	IsAdmin     bool   `json:"is_admin"`
}

type Invitation struct {
	Code      string `json:"code"`
	ExpiresAt string `json:"expires_at"`
}

// APIError is returned when the Versity API answers with a non-2xx status.
type APIError struct {
	Method     string
	Path       string
	StatusCode int
	Message    string
}

func (err *APIError) Error() string {
	if err.Message == "" {
		return fmt.Sprintf("%s %s failed with status %d", err.Method, err.Path, err.StatusCode)
	}
	return fmt.Sprintf("%s (status %d)", err.Message, err.StatusCode)
}

type authResponse struct {
	User  User   `json:"user"`
	Token string `json:"token"`
}

type Project struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	RepositoryURL string `json:"repository_url"`
}

type Lock struct {
	ID               string `json:"id"`
	ProjectID        string `json:"project_id"`
	Path             string `json:"path"`
	OwnerUserID      string `json:"owner_user_id"`
	OwnerDisplayName string `json:"owner_display_name"`
	Status           string `json:"status"`
	Stale            bool   `json:"stale"`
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

func (client *Client) Bootstrap(ctx context.Context, bootstrapSecret, displayName string) (User, string, error) {
	return client.authenticate(ctx, "/api/v1/auth/bootstrap", map[string]string{
		"bootstrap_secret": bootstrapSecret,
		"display_name":     displayName,
	})
}

func (client *Client) Register(ctx context.Context, invitationCode, displayName string) (User, string, error) {
	return client.authenticate(ctx, "/api/v1/auth/register", map[string]string{
		"invitation_code": invitationCode,
		"display_name":    displayName,
	})
}

func (client *Client) authenticate(ctx context.Context, path string, body map[string]string) (User, string, error) {
	var response authResponse
	if err := client.request(ctx, http.MethodPost, path, body, &response); err != nil {
		return User{}, "", err
	}
	client.Token = response.Token
	client.UserID = response.User.ID
	return response.User, response.Token, nil
}

func (client *Client) Me(ctx context.Context) (User, error) {
	var user User
	err := client.request(ctx, http.MethodGet, "/api/v1/auth/me", nil, &user)
	return user, err
}

func (client *Client) CreateToken(ctx context.Context) (string, error) {
	var response struct {
		Token string `json:"token"`
	}
	err := client.request(ctx, http.MethodPost, "/api/v1/auth/tokens", nil, &response)
	return response.Token, err
}

func (client *Client) CreateInvitation(ctx context.Context, expiresInHours int) (Invitation, error) {
	var invitation Invitation
	err := client.request(ctx, http.MethodPost, "/api/v1/invitations", map[string]int{
		"expires_in_hours": expiresInHours,
	}, &invitation)
	return invitation, err
}

func (client *Client) LogoutAll(ctx context.Context) (int, error) {
	var response struct {
		Revoked int `json:"revoked"`
	}
	err := client.request(ctx, http.MethodPost, "/api/v1/auth/logout-all", nil, &response)
	return response.Revoked, err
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
		return newAPIError(method, path, response)
	}
	if output == nil {
		return nil
	}
	if err := json.NewDecoder(response.Body).Decode(output); err != nil {
		return err
	}
	return nil
}

func newAPIError(method, path string, response *http.Response) error {
	apiError := &APIError{Method: method, Path: path, StatusCode: response.StatusCode}
	var payload struct {
		Error   string `json:"error"`
		Message string `json:"message"`
	}
	body, _ := io.ReadAll(io.LimitReader(response.Body, 64*1024))
	if json.Unmarshal(body, &payload) == nil {
		apiError.Message = firstNonEmptyString(payload.Error, payload.Message)
	}
	return apiError
}

func firstNonEmptyString(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}
