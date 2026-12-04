package cli

import (
	"context"
	"os/exec"
)

type DoctorCheck struct {
	Name   string
	OK     bool
	Detail string
}

func CheckTool(name string) DoctorCheck {
	if _, err := exec.LookPath(name); err != nil {
		return DoctorCheck{Name: name, Detail: "not found"}
	}
	return DoctorCheck{Name: name, OK: true, Detail: "available"}
}

func CheckConfiguration(store *ConfigStore) DoctorCheck {
	config, err := store.Load()
	if err != nil {
		return DoctorCheck{Name: "configuration", Detail: err.Error()}
	}
	if config.Server == "" || config.Token == "" {
		return DoctorCheck{Name: "configuration", Detail: "server or token is missing"}
	}
	return DoctorCheck{Name: "configuration", OK: true, Detail: config.Server}
}

func CheckAPI(ctx context.Context, client *Client) DoctorCheck {
	if err := client.Health(ctx); err != nil {
		return DoctorCheck{Name: "api", Detail: err.Error()}
	}
	return DoctorCheck{Name: "api", OK: true, Detail: "healthy"}
}
