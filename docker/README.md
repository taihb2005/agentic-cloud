# Shared Docker Configuration

This directory contains the shared Docker network definitions and deployment configuration used across the entire Agentic Cloud stack.

## Files

- `docker-compose.network.yml` defines the isolated bridge networks used by the frontend, API Gateway, microservices, and databases.
- `deploy.yaml` defines the `cloudflared` container for exposing the platform through a Cloudflare Tunnel when running `docker-compose.deploy.yml`.
- `.env.example` provides the template for deployment-level environment variables.

## Shared Docker Networks

| Network Name | Subnet | Purpose |
| :--- | :--- | :--- |
| `microservice-net` | `172.30.0.0/24` | Connects `api-gateway`, microservices, Kafka, MinIO, Redis, pgAdmin, ELK, and `cloudflared`. |
| `user-db-net` | `172.30.10.0/24` | Isolates `user-service` and its PostgreSQL database. |
| `storage-db-net` | `172.30.30.0/24` | Isolates `storage-service` and its PostgreSQL database. |
| `agent-db-net` | `172.30.40.0/24` | Isolates `agent-service`, its `pgvector` database, and Redis. |
| `frontend-net` | `172.30.60.0/24` | Connects the frontend container and `cloudflared`. |

## Environment Variables

Copy `.env.example` to `.env` if you plan to deploy with Cloudflare Tunnel:

```bash
cp .env.example .env
```

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `TUNNEL_TOKEN` | Yes for `docker-compose.deploy.yml` | `change_me` | Cloudflare Tunnel token used by the `cloudflared` service in `deploy.yaml`. Not required for local development without a tunnel. |

Note that `backend/docker/` also contains an `.env.example` for `TUNNEL_TOKEN` along with `infra.yml` for Kafka and pgAdmin and `visualization.yml` for Elasticsearch, Kibana, APM Server, and Filebeat.

## Usage

Run the full platform without Cloudflare Tunnel from the repository root:

```bash
docker compose up -d --build
```

Run the full platform with Cloudflare Tunnel from the repository root:

```bash
docker compose -f docker-compose.deploy.yml up -d --build
```
