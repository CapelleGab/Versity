package main

import (
	"context"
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
	default:
		fmt.Fprintf(os.Stderr, "unknown command %q\n", os.Args[1])
		os.Exit(2)
	}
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
