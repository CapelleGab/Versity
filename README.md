# Versity

Collaboration layer for Git, Git LFS and Unreal Engine projects.

## Local server

Requirements: Go 1.24 or Docker.

```bash
go run ./cmd/versity-server
curl http://localhost:8080/health
```

## Docker

```bash
docker compose -f deploy/compose.yaml up --build
```

The first development increment only provides the health endpoint. Authentication,
projects and locking will be added in subsequent increments.
