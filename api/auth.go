package api

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strings"
	"sync"
)

var ErrDisplayNameRequired = errors.New("display name is required")

type User struct {
	ID          string `json:"id"`
	DisplayName string `json:"display_name"`
}

type AuthStore struct {
	mu     sync.RWMutex
	users  map[string]User
	tokens map[string]string
}

func NewAuthStore() *AuthStore {
	return &AuthStore{
		users:  make(map[string]User),
		tokens: make(map[string]string),
	}
}

func (store *AuthStore) Login(displayName string) (User, string, error) {
	displayName = strings.TrimSpace(displayName)
	if displayName == "" {
		return User{}, "", ErrDisplayNameRequired
	}

	userID, err := randomID("user_")
	if err != nil {
		return User{}, "", err
	}
	token, err := randomID("token_")
	if err != nil {
		return User{}, "", err
	}
	user := User{ID: userID, DisplayName: displayName}

	store.mu.Lock()
	store.users[user.ID] = user
	store.tokens[token] = user.ID
	store.mu.Unlock()
	return user, token, nil
}

func (store *AuthStore) Authenticate(token string) (User, bool) {
	store.mu.RLock()
	userID, tokenFound := store.tokens[token]
	user, userFound := store.users[userID]
	store.mu.RUnlock()
	return user, tokenFound && userFound
}

func randomID(prefix string) (string, error) {
	bytes := make([]byte, 16)
	if _, err := rand.Read(bytes); err != nil {
		return "", err
	}
	return prefix + hex.EncodeToString(bytes), nil
}
