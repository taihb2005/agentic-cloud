# Agentic Cloud Frontend

This directory contains the web interface for Agentic Cloud. It is a React and TypeScript application built on `@harryy/react-file-browser`, providing file management, object previews, resumable uploads, and an integrated AI assistant experience.

## Prerequisites

- [Bun](https://bun.sh/) 1.1 or later for local development
- Running [API Gateway](../backend/api-gateway/README.md) instance

## Environment Variables

Copy `.env.example` to `.env` before starting the frontend:

```bash
cp .env.example .env
```

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `VITE_API_GATEWAY_URL` | Yes | `http://localhost:8089` | Base URL of the API Gateway used by the frontend client. Optional aliases are `VITE_API_URL` and `VITE_BACKEND_URL`. |
| `VITE_MINIO_ENDPOINT` | No | `http://localhost:9000` | MinIO object storage endpoint for direct presigned URLs or media previews. |
| `PORT` | No | `3000` | Port used by the production Bun static server in `server.ts` and Docker. |

Note that `VITE_API_GATEWAY_URL` and `VITE_MINIO_ENDPOINT` are injected at build time when building the Docker image or production bundle. If you change them, rebuild the frontend image or bundle.

## Running Locally

Install dependencies and start the development server:

```bash
bun install
bun run dev
```

To build and serve the production bundle locally with Bun:

```bash
bun run build:demo
bun run start
```

## Running with Docker

From the repository root, start the frontend container:

```bash
docker compose -f docker-compose.frontend.yml up -d --build
```

The application is served at `http://localhost:3000`.
