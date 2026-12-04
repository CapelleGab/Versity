package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"

	"github.com/versity/versity/cli"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: versity health|login|logout|config|doctor|project|lock|locks|unlock|git")
		os.Exit(2)
	}

	switch os.Args[1] {
	case "health":
		if err := runHealth(os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	case "login":
		if err := runLogin(os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	case "logout":
		if err := runLogout(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	case "config":
		if err := runConfig(os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	case "doctor":
		if err := runDoctor(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	case "git":
		if err := runGit(os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	case "project":
		if err := runProject(os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	case "lock":
		if err := runLock(os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	case "locks":
		if err := runLocks(os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	case "unlock":
		if err := runUnlock(os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	default:
		fmt.Fprintf(os.Stderr, "unknown command %q\n", os.Args[1])
		os.Exit(2)
	}
}

func runLogin(args []string) error {
	flags := flag.NewFlagSet("login", flag.ContinueOnError)
	server := flags.String("server", "", "Versity API URL")
	name := flags.String("name", "", "display name")
	if err := flags.Parse(args); err != nil {
		return err
	}
	store, config, err := loadConfig()
	if err != nil {
		return err
	}
	resolvedServer := resolveServer(*server, config.Server)
	user, token, err := cli.NewClient(resolvedServer).Login(context.Background(), *name)
	if err != nil {
		return err
	}
	if err := store.Save(cli.Config{Server: resolvedServer, Token: token, User: user}); err != nil {
		return fmt.Errorf("save CLI configuration: %w", err)
	}
	fmt.Printf("Logged in as %s (%s)\nConfiguration saved to %s\n", user.DisplayName, user.ID, store.Path)
	return nil
}

func runLogout() error {
	store, config, err := loadConfig()
	if err != nil {
		return err
	}
	if config.Token != "" {
		client := cli.NewClient(config.Server)
		client.Token = config.Token
		if err := client.Logout(context.Background()); err != nil {
			fmt.Fprintf(os.Stderr, "warning: server logout failed: %v\n", err)
		}
	}
	if err := store.Clear(); err != nil {
		return fmt.Errorf("clear CLI configuration: %w", err)
	}
	fmt.Println("Logged out")
	return nil
}

func runConfig(args []string) error {
	if len(args) != 1 || args[0] != "path" {
		return fmt.Errorf("usage: versity config path")
	}
	store, err := cli.DefaultConfigStore()
	if err != nil {
		return err
	}
	fmt.Println(store.Path)
	return nil
}

func runDoctor() error {
	store, config, err := loadConfig()
	if err != nil {
		return err
	}
	checks := []cli.DoctorCheck{
		cli.CheckTool("git"),
		cli.CheckTool("git-lfs"),
		cli.CheckConfiguration(store),
	}
	client := cli.NewClient(resolveServer("", config.Server))
	client.Token = config.Token
	checks = append(checks, cli.CheckAPI(context.Background(), client))

	failed := false
	for _, check := range checks {
		status := "ok"
		if !check.OK {
			status = "fail"
			failed = true
		}
		fmt.Printf("[%s] %s: %s\n", status, check.Name, check.Detail)
	}
	if failed {
		return fmt.Errorf("doctor found one or more issues")
	}
	return nil
}

func runGit(args []string) error {
	if len(args) == 0 {
		return fmt.Errorf("usage: versity git install-hooks|check")
	}
	switch args[0] {
	case "install-hooks":
		flags := flag.NewFlagSet("git install-hooks", flag.ContinueOnError)
		project := flags.String("project", "", "project ID")
		if err := flags.Parse(args[1:]); err != nil {
			return err
		}
		root, err := os.Getwd()
		if err != nil {
			return err
		}
		return cli.InstallHooks(root, *project, "versity")
	case "check":
		flags := flag.NewFlagSet("git check", flag.ContinueOnError)
		project := flags.String("project", "", "project ID")
		files := flags.String("files", "", "space-separated files")
		if err := flags.Parse(args[1:]); err != nil {
			return err
		}
		client, err := configuredClient("", "", true)
		if err != nil {
			return err
		}
		fileList := append([]string{}, flags.Args()...)
		if *files != "" {
			fileList = append(fileList, strings.Fields(*files)...)
		}
		return client.CheckFiles(context.Background(), *project, fileList)
	default:
		return fmt.Errorf("unknown git command %q", args[0])
	}
}

func runProject(args []string) error {
	if len(args) == 0 {
		return fmt.Errorf("usage: versity project create|list")
	}
	switch args[0] {
	case "create":
		flags := flag.NewFlagSet("project create", flag.ContinueOnError)
		server := flags.String("server", "", "Versity API URL")
		token := flags.String("token", "", "Bearer token")
		name := flags.String("name", "", "project name")
		repository := flags.String("repository", "", "Git repository URL")
		if err := flags.Parse(args[1:]); err != nil {
			return err
		}
		client, err := configuredClient(*server, *token, true)
		if err != nil {
			return err
		}
		project, err := client.CreateProject(context.Background(), *name, *repository)
		if err != nil {
			return err
		}
		return printJSON(project)
	case "list":
		flags := flag.NewFlagSet("project list", flag.ContinueOnError)
		server := flags.String("server", "", "Versity API URL")
		token := flags.String("token", "", "Bearer token")
		if err := flags.Parse(args[1:]); err != nil {
			return err
		}
		client, err := configuredClient(*server, *token, true)
		if err != nil {
			return err
		}
		projects, err := client.ListProjects(context.Background())
		if err != nil {
			return err
		}
		return printJSON(projects)
	default:
		return fmt.Errorf("unknown project command %q", args[0])
	}
}

func runLock(args []string) error {
	flags := flag.NewFlagSet("lock", flag.ContinueOnError)
	server := flags.String("server", "", "Versity API URL")
	token := flags.String("token", "", "Bearer token")
	project := flags.String("project", "", "project ID")
	path := flags.String("path", "", "asset path")
	if err := flags.Parse(args); err != nil {
		return err
	}
	client, err := configuredClient(*server, *token, true)
	if err != nil {
		return err
	}
	lock, err := client.AcquireLock(context.Background(), *project, *path)
	if err != nil {
		return err
	}
	return printJSON(lock)
}

func runLocks(args []string) error {
	flags := flag.NewFlagSet("locks", flag.ContinueOnError)
	server := flags.String("server", "", "Versity API URL")
	token := flags.String("token", "", "Bearer token")
	project := flags.String("project", "", "project ID")
	if err := flags.Parse(args); err != nil {
		return err
	}
	client, err := configuredClient(*server, *token, true)
	if err != nil {
		return err
	}
	locks, err := client.ListLocks(context.Background(), *project)
	if err != nil {
		return err
	}
	return printJSON(locks)
}

func runUnlock(args []string) error {
	flags := flag.NewFlagSet("unlock", flag.ContinueOnError)
	server := flags.String("server", "", "Versity API URL")
	token := flags.String("token", "", "Bearer token")
	project := flags.String("project", "", "project ID")
	lock := flags.String("lock", "", "lock ID")
	if err := flags.Parse(args); err != nil {
		return err
	}
	client, err := configuredClient(*server, *token, true)
	if err != nil {
		return err
	}
	if err := client.ReleaseLock(context.Background(), *project, *lock); err != nil {
		return err
	}
	fmt.Println("Lock released")
	return nil
}

func printJSON(value any) error {
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	return encoder.Encode(value)
}

func runHealth(args []string) error {
	flags := flag.NewFlagSet("health", flag.ContinueOnError)
	server := flags.String("server", "", "Versity API URL")
	if err := flags.Parse(args); err != nil {
		return err
	}
	client, err := configuredClient(*server, "", false)
	if err != nil {
		return err
	}
	if err := client.Health(context.Background()); err != nil {
		return err
	}
	fmt.Println("Versity API is healthy")
	return nil
}

func configuredClient(serverOverride, tokenOverride string, requireToken bool) (*cli.Client, error) {
	_, config, err := loadConfig()
	if err != nil {
		return nil, err
	}
	server := resolveServer(serverOverride, config.Server)
	token := firstNonEmpty(tokenOverride, os.Getenv("VERSITY_TOKEN"), config.Token)
	if requireToken && token == "" {
		return nil, cli.ErrConfigNotFound
	}
	client := cli.NewClient(server)
	client.Token = token
	client.UserID = config.User.ID
	return client, nil
}

func loadConfig() (*cli.ConfigStore, cli.Config, error) {
	store, err := cli.DefaultConfigStore()
	if err != nil {
		return nil, cli.Config{}, err
	}
	config, err := store.Load()
	if errors.Is(err, cli.ErrConfigNotFound) {
		return store, cli.Config{}, nil
	}
	return store, config, err
}

func resolveServer(override, configured string) string {
	return firstNonEmpty(override, os.Getenv("VERSITY_SERVER"), configured, "http://localhost:8080")
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}
