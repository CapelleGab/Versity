package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"

	"github.com/versity/versity/cli"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: versity health [--server URL]")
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
	server := flags.String("server", "http://localhost:8080", "Versity API URL")
	name := flags.String("name", "", "display name")
	if err := flags.Parse(args); err != nil {
		return err
	}
	user, token, err := cli.NewClient(*server).Login(context.Background(), *name)
	if err != nil {
		return err
	}
	fmt.Printf("Logged in as %s (%s)\nToken: %s\n", user.DisplayName, user.ID, token)
	return nil
}

func runProject(args []string) error {
	if len(args) == 0 {
		return fmt.Errorf("usage: versity project create|list")
	}
	switch args[0] {
	case "create":
		flags := flag.NewFlagSet("project create", flag.ContinueOnError)
		server := flags.String("server", "http://localhost:8080", "Versity API URL")
		token := flags.String("token", "", "Bearer token")
		name := flags.String("name", "", "project name")
		repository := flags.String("repository", "", "Git repository URL")
		if err := flags.Parse(args[1:]); err != nil {
			return err
		}
		client := cli.NewClient(*server)
		client.Token = *token
		project, err := client.CreateProject(context.Background(), *name, *repository)
		if err != nil {
			return err
		}
		return printJSON(project)
	case "list":
		flags := flag.NewFlagSet("project list", flag.ContinueOnError)
		server := flags.String("server", "http://localhost:8080", "Versity API URL")
		token := flags.String("token", "", "Bearer token")
		if err := flags.Parse(args[1:]); err != nil {
			return err
		}
		client := cli.NewClient(*server)
		client.Token = *token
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
	server := flags.String("server", "http://localhost:8080", "Versity API URL")
	token := flags.String("token", "", "Bearer token")
	project := flags.String("project", "", "project ID")
	path := flags.String("path", "", "asset path")
	if err := flags.Parse(args); err != nil {
		return err
	}
	client := cli.NewClient(*server)
	client.Token = *token
	lock, err := client.AcquireLock(context.Background(), *project, *path)
	if err != nil {
		return err
	}
	return printJSON(lock)
}

func runLocks(args []string) error {
	flags := flag.NewFlagSet("locks", flag.ContinueOnError)
	server := flags.String("server", "http://localhost:8080", "Versity API URL")
	token := flags.String("token", "", "Bearer token")
	project := flags.String("project", "", "project ID")
	if err := flags.Parse(args); err != nil {
		return err
	}
	client := cli.NewClient(*server)
	client.Token = *token
	locks, err := client.ListLocks(context.Background(), *project)
	if err != nil {
		return err
	}
	return printJSON(locks)
}

func runUnlock(args []string) error {
	flags := flag.NewFlagSet("unlock", flag.ContinueOnError)
	server := flags.String("server", "http://localhost:8080", "Versity API URL")
	token := flags.String("token", "", "Bearer token")
	project := flags.String("project", "", "project ID")
	lock := flags.String("lock", "", "lock ID")
	if err := flags.Parse(args); err != nil {
		return err
	}
	client := cli.NewClient(*server)
	client.Token = *token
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
	server := flags.String("server", "http://localhost:8080", "Versity API URL")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if err := cli.NewClient(*server).Health(context.Background()); err != nil {
		return err
	}
	fmt.Println("Versity API is healthy")
	return nil
}
