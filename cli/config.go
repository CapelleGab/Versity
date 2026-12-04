package cli

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
)

var ErrConfigNotFound = errors.New("Versity CLI is not configured; run `versity login` first")

type Config struct {
	Server string `json:"server"`
	Token  string `json:"token"`
	User   User   `json:"user"`
}

type ConfigStore struct {
	Path string
}

func DefaultConfigStore() (*ConfigStore, error) {
	directory, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	return &ConfigStore{Path: filepath.Join(directory, "versity", "config.json")}, nil
}

func NewConfigStore(path string) *ConfigStore {
	return &ConfigStore{Path: path}
}

func (store *ConfigStore) Load() (Config, error) {
	data, err := os.ReadFile(store.Path)
	if errors.Is(err, os.ErrNotExist) {
		return Config{}, ErrConfigNotFound
	}
	if err != nil {
		return Config{}, err
	}

	var config Config
	if err := json.Unmarshal(data, &config); err != nil {
		return Config{}, err
	}
	return config, nil
}

func (store *ConfigStore) Save(config Config) error {
	data, err := json.MarshalIndent(config, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(store.Path), 0o700); err != nil {
		return err
	}

	temporary, err := os.CreateTemp(filepath.Dir(store.Path), "config-*.tmp")
	if err != nil {
		return err
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)

	if err := temporary.Chmod(0o600); err != nil {
		temporary.Close()
		return err
	}
	if _, err := temporary.Write(data); err != nil {
		temporary.Close()
		return err
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	if err := os.Rename(temporaryPath, store.Path); err == nil {
		return nil
	} else if err := os.Remove(store.Path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return os.Rename(temporaryPath, store.Path)
}

func (store *ConfigStore) Clear() error {
	err := os.Remove(store.Path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}
