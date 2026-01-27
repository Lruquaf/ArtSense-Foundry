# Docker Infrastructure Setup

## Environment Variables

Before building Docker containers, you need to create `infra/.env` file from `apps/dashboard/.env.local`:

```bash
# Copy environment variables for Docker build
cat ../apps/dashboard/.env.local | grep -E "^NEXT_PUBLIC_" > infra/.env
```

This file is used by `docker-compose.yaml` to pass build arguments to the Docker build process.

## Running

```bash
# Build and start containers
docker compose -f infra/docker-compose.yaml up --build

# Start containers (without rebuild)
docker compose -f infra/docker-compose.yaml up

# Stop containers
docker compose -f infra/docker-compose.yaml down
```

## Ports

- Dashboard (Frontend): http://localhost:5173
- Worker: Port 3000 (reserved for future HTTP API)
