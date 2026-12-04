# Versity

Collaboration layer for Git, Git LFS and Unreal Engine projects.

## Local server

Requirements: Node.js 24, pnpm or Docker.

```bash
pnpm --dir api install
DATABASE_URL=postgresql://versity:versity@localhost:5432/versity pnpm --dir api dev
curl http://localhost:8080/health
```

## Docker

```bash
docker compose -f deploy/compose.yaml up --build
```

The Compose setup starts the API and PostgreSQL together. Database migrations will
be applied as part of the next API increment.

## CLI

```bash
go build -o versity .
./versity login --server http://localhost:8080 --name Alice
./versity project list
./versity locks --project PROJECT_ID
./versity logout
```

The CLI stores its configuration in the platform-specific user configuration
directory with private file permissions. `VERSITY_SERVER` and `VERSITY_TOKEN`
can override the saved values.
