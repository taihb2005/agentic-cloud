# API Gateway

The API Gateway is built with Spring Cloud Gateway WebFlux. It serves as the single entry point for client requests, handling JWT validation, CORS configuration, Redis-backed rate limiting, and routing to backend microservices.

## Routing Overview

| Route ID          | Path Predicate               | Target Service                 |
| :---------------- | :--------------------------- | :----------------------------- |
| `user-service`    | `/api/v1/user-service/**`    | User Service on port `8081`    |
| `storage-service` | `/api/v1/storage-service/**` | Storage Service on port `8082` |
| `agent-service`   | `/api/v1/agent-service/**`   | Agent Service on port `8083`   |

## Environment Variables

Copy `.env.example` to `.env` before running the service:

```bash
cp .env.example .env
```

### Core and Security

| Variable                         | Required | Default                                 | Description                                                                                                                  |
| :------------------------------- | :------- | :-------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| `GATEWAY_SPRING_PROFILES_ACTIVE` | Yes      | `prod`                                  | Active Spring profile such as `dev` or `prod`.                                                                               |
| `JWT_SECRET`                     | Yes      | `change_me_at_least_32_characters_long` | Secret key used to verify JWT signatures. Must match `USER_JWT_SECRET` in `user-service` and be at least 32 characters long. |
| `APP_DEFAULT_LOCALE`             | No       | `vi`                                    | Default locale fallback for localized responses, either `vi` or `en`.                                                        |

### Redis

| Variable             | Required | Default | Description                                            |
| :------------------- | :------- | :------ | :----------------------------------------------------- |
| `GATEWAY_REDIS_HOST` | Yes      | `redis` | Hostname of the Redis instance used for rate limiting. |
| `GATEWAY_REDIS_PORT` | Yes      | `6379`  | Port of the Redis instance.                            |

### CORS Configuration

| Variable               | Required | Default                                                                                          | Description                                                                                                             |
| :--------------------- | :------- | :----------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| `CORS_ALLOWED_ORIGINS` | Yes      | `http://localhost:5173`                                                                          | Comma-separated list of allowed frontend origins. Include `http://localhost:3000` when running the Dockerized frontend. |
| `CORS_ALLOWED_HEADERS` | Yes      | `*`                                                                                              | Allowed HTTP request headers.                                                                                           |
| `CORS_ALLOWED_METHODS` | Yes      | `GET,HEAD,POST,PUT,DELETE,OPTIONS,PATCH`                                                         | Allowed HTTP methods.                                                                                                   |
| `CORS_EXPOSED_HEADERS` | Yes      | `Content-Disposition,Content-Length,X-Zip-File-Count,X-Zip-Total-Bytes,X-Zip-Skipped-Count,ETag` | Response headers exposed to the browser, including file download and zip metadata headers.                              |

### Rate Limiting

| Variable                           | Required | Default | Description                                           |
| :--------------------------------- | :------- | :------ | :---------------------------------------------------- |
| `RATE_LIMIT_IP_REPLENISH_RATE`     | Yes      | `10`    | Tokens added per second for IP-based rate limiting.   |
| `RATE_LIMIT_IP_BURST_CAPACITY`     | Yes      | `20`    | Maximum token bucket capacity per IP address.         |
| `RATE_LIMIT_IP_REQUESTED_TOKENS`   | Yes      | `1`     | Tokens consumed per IP-based request.                 |
| `RATE_LIMIT_USER_REPLENISH_RATE`   | Yes      | `5`     | Tokens added per second for user-based rate limiting. |
| `RATE_LIMIT_USER_BURST_CAPACITY`   | Yes      | `10`    | Maximum token bucket capacity per authenticated user. |
| `RATE_LIMIT_USER_REQUESTED_TOKENS` | Yes      | `1`     | Tokens consumed per user-based request.               |

### Observability

| Variable                      | Required | Default                  | Description                                      |
| :---------------------------- | :------- | :----------------------- | :----------------------------------------------- |
| `OTEL_TRACES_EXPORTER`        | No       | `otlp`                   | OpenTelemetry traces exporter mode.              |
| `OTEL_METRICS_EXPORTER`       | No       | `none`                   | OpenTelemetry metrics exporter mode.             |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | No       | `http://apm-server:8200` | OTLP endpoint for sending traces to Elastic APM. |

## Running Locally

From the `backend` directory:

```bash
./gradlew :api-gateway:bootRun
```

In Docker Compose, the gateway listens on port `8089`.
