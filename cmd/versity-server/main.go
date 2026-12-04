package main

import (
	"log"
	"net/http"
	"os"

	"github.com/versity/versity/api"
)

func main() {
	addr := os.Getenv("VERSITY_HTTP_ADDR")
	if addr == "" {
		addr = ":8080"
	}

	server := &http.Server{Addr: addr, Handler: api.NewHandler()}
	log.Printf("Versity API listening on %s", addr)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}
