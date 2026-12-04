# Versity

Collaboration layer for Git, Git LFS and Unreal Engine projects.

## Local server

Requirements: Node.js 24, pnpm or Docker.

```bash
pnpm --dir api install
pnpm --dir api dev
curl http://localhost:8080/health
```

## Docker

```bash
docker compose -f deploy/compose.yaml up --build
```

The first development increment only provides the health endpoint. Authentication,
projects and locking will be added in subsequent increments.
