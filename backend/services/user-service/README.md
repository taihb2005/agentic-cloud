# User Service

The User Service manages user accounts, authentication, JWT issuance and refresh, role-based access, and initial administrator seeding. It publishes user lifecycle events to Kafka and communicates with `storage-service` over gRPC.

## Environment Variables

Copy `.env.example` to `.env` before running the service:

```bash
cp .env.example .env
```

### Core and Profile

| Variable                      | Required | Default | Description                                                                             |
| :---------------------------- | :------- | :------ | :-------------------------------------------------------------------------------------- |
| `USER_SPRING_PROFILES_ACTIVE` | Yes      | `prod`  | Active Spring profile for the service. Falls back to `SPRING_PROFILES_ACTIVE` if unset. |
| `APP_DEFAULT_LOCALE`          | No       | `vi`    | Default locale fallback, either `vi` or `en`.                                           |

### Database

| Variable           | Required | Default        | Description                                                              |
| :----------------- | :------- | :------------- | :----------------------------------------------------------------------- |
| `USER_DB_HOST`     | Yes      | `postgres`     | PostgreSQL hostname.                                                     |
| `USER_DB_PORT`     | Yes      | `5432`         | PostgreSQL port inside the container network.                            |
| `USER_DB_NAME`     | Yes      | `user-service` | PostgreSQL database name.                                                |
| `USER_DB_USERNAME` | Yes      | `admin_user`   | PostgreSQL username.                                                     |
| `USER_DB_PASSWORD` | Yes      | `change_me`    | PostgreSQL password. Change this before starting in shared environments. |

### JWT Authentication

| Variable                  | Required | Default                                 | Description                                                                                                      |
| :------------------------ | :------- | :-------------------------------------- | :--------------------------------------------------------------------------------------------------------------- |
| `USER_JWT_SECRET`         | Yes      | `change_me_at_least_32_characters_long` | Secret key used to sign JWT tokens. Must match `JWT_SECRET` in `api-gateway` and be at least 32 characters long. |
| `USER_JWT_ACCESS_EXPIRY`  | Yes      | `900000`                                | Access token lifetime in milliseconds.                                                                           |
| `USER_JWT_REFRESH_EXPIRY` | Yes      | `604800000`                             | Refresh token lifetime in milliseconds.                                                                          |

### Admin Seed User

| Variable              | Required | Default             | Description                                                       |
| :-------------------- | :------- | :------------------ | :---------------------------------------------------------------- |
| `USER_ADMIN_USERNAME` | Yes      | `admin`             | Default administrator username created on startup if not present. |
| `USER_ADMIN_EMAIL`    | Yes      | `admin@example.com` | Default administrator email address.                              |
| `USER_ADMIN_PASSWORD` | Yes      | `change_me`         | Default administrator password.                                   |

### Kafka and gRPC

| Variable                      | Required | Default                    | Description                                         |
| :---------------------------- | :------- | :------------------------- | :-------------------------------------------------- |
| `USER_KAFKA_BOOTSTRAP_SERVER` | Yes      | `kafka:9094`               | Kafka broker address for publishing user events.    |
| `USER_CREATED_TOPIC`          | No       | `user.events.user-created` | Optional override for the user-created Kafka topic. |
| `USER_DELETED_TOPIC`          | No       | `user.events.user-deleted` | Optional override for the user-deleted Kafka topic. |
| `STORAGE_GRPC_SERVER`         | Yes      | `storage-service:9092`     | Target gRPC address of `storage-service`.           |

### Observability

| Variable                      | Required | Default                  | Description                                      |
| :---------------------------- | :------- | :----------------------- | :----------------------------------------------- |
| `OTEL_TRACES_EXPORTER`        | No       | `otlp`                   | OpenTelemetry traces exporter mode.              |
| `OTEL_METRICS_EXPORTER`       | No       | `none`                   | OpenTelemetry metrics exporter mode.             |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | No       | `http://apm-server:8200` | OTLP endpoint for sending traces to Elastic APM. |

## Running Locally

From the `backend` directory:

```bash
./gradlew :services:user-service:bootRun
```

In Docker Compose, the service listens on port `8081` and its PostgreSQL database is exposed on host port `5434`.
