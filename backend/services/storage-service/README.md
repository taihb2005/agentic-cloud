# Storage Service

The Storage Service manages file and folder metadata in PostgreSQL, object storage in MinIO, user storage quotas, presigned upload and download URLs, multipart uploads, file sharing links, and streaming zip downloads. It also exposes a gRPC server for internal service communication and publishes or consumes Kafka events.

## Environment Variables

Copy `.env.example` to `.env` before running the service:

```bash
cp .env.example .env
```

### Core and gRPC

| Variable                         | Required | Default | Description                                                              |
| :------------------------------- | :------- | :------ | :----------------------------------------------------------------------- |
| `STORAGE_SPRING_PROFILES_ACTIVE` | Yes      | `prod`  | Active Spring profile for the service.                                   |
| `STORAGE_GRPC_PORT`              | Yes      | `9092`  | Internal gRPC server port. Mapped to host port `9093` in Docker Compose. |
| `APP_DEFAULT_LOCALE`             | No       | `vi`    | Default locale fallback, either `vi` or `en`.                            |

### Database

| Variable              | Required | Default           | Description                                   |
| :-------------------- | :------- | :---------------- | :-------------------------------------------- |
| `STORAGE_DB_HOST`     | Yes      | `postgres`        | PostgreSQL hostname.                          |
| `STORAGE_DB_PORT`     | Yes      | `5432`            | PostgreSQL port inside the container network. |
| `STORAGE_DB_NAME`     | Yes      | `storage-service` | PostgreSQL database name.                     |
| `STORAGE_DB_USERNAME` | Yes      | `admin_storage`   | PostgreSQL username.                          |
| `STORAGE_DB_PASSWORD` | Yes      | `change_me`       | PostgreSQL password.                          |

### MinIO and Object Storage

| Variable                                         | Required | Default                 | Description                                                                |
| :----------------------------------------------- | :------- | :---------------------- | :------------------------------------------------------------------------- |
| `STORAGE_MINIO_ROOT_USER`                        | Yes      | `change_me`             | MinIO root access key.                                                     |
| `STORAGE_MINIO_ROOT_PASSWORD`                    | Yes      | `change_me`             | MinIO root secret key.                                                     |
| `STORAGE_MINIO_ENDPOINT`                         | Yes      | `http://minio:9000`     | Internal MinIO endpoint used by backend containers.                        |
| `STORAGE_MINIO_PUBLIC_ENDPOINT`                  | Yes      | `http://localhost:9000` | Public MinIO endpoint used when generating presigned URLs for the browser. |
| `STORAGE_MINIO_API_CORS_ALLOW_ORIGIN`            | Yes      | `http://localhost:5173` | Allowed CORS origin configured on the MinIO server.                        |
| `STORAGE_MINIO_CORS_EXPOSE_HEADERS`              | Yes      | `ETag`                  | Headers exposed by MinIO for multipart upload responses.                   |
| `STORAGE_MINIO_DEFAULT_BUCKET`                   | Yes      | `agentic-cloud-storage` | Default MinIO bucket created and used by the platform.                     |
| `STORAGE_MINIO_HOST_VOLUME`                      | Yes      | `./data/minio`          | Host directory mounted into the MinIO container for object persistence.    |
| `STORAGE_DEFAULT_QUOTA_BYTES`                    | Yes      | `16106127360`           | Default storage quota per user in bytes, defaulting to 15 GiB.             |
| `STORAGE_MULTIPART_THRESHOLD_BYTES`              | Yes      | `104857600`             | File size threshold in bytes for switching to multipart upload.            |
| `STORAGE_MULTIPART_PART_SIZE_BYTES`              | Yes      | `52428800`              | Size of each multipart upload chunk in bytes.                              |
| `STORAGE_MULTIPART_PRESIGNED_URL_EXPIRY_SECONDS` | Yes      | `3600`                  | Lifetime in seconds for multipart upload presigned URLs.                   |
| `PRESIGNED_EXPIRY`                               | Yes      | `900`                   | Lifetime in seconds for standard presigned URLs.                           |
| `STORAGE_MINIO_PRESIGNED_EXPIRY`                 | No       | `900`                   | Alias for standard presigned URL expiry in seconds.                        |

### Kafka

| Variable                         | Required | Default                              | Description                                           |
| :------------------------------- | :------- | :----------------------------------- | :---------------------------------------------------- |
| `STORAGE_KAFKA_BOOTSTRAP_SERVER` | Yes      | `kafka:9094`                         | Kafka broker address.                                 |
| `STORAGE_NOTIFY_KAFKA_TOPIC`     | Yes      | `minio.events`                       | Topic used by MinIO bucket notifications.             |
| `USER_CREATED_TOPIC`             | No       | `user.events.user-created`           | Optional override for the user-created topic.         |
| `USER_DELETED_TOPIC`             | No       | `user.events.user-deleted`           | Optional override for the user-deleted topic.         |
| `NODE_PERMANENT_DELETE_TOPIC`    | No       | `storage.node.node-permanent-delete` | Optional override for permanent node deletion events. |
| `STORAGE_MINIO_EVENTS_TOPIC`     | No       | `minio.events.object-created`        | Optional override for MinIO object-created events.    |

### Zip Streaming Download

| Variable                              | Required | Default     | Description                                                 |
| :------------------------------------ | :------- | :---------- | :---------------------------------------------------------- |
| `STORAGE_ZIP_MAX_FILES`               | No       | `1000`      | Maximum number of files allowed in a single zip download.   |
| `STORAGE_ZIP_MAX_TOTAL_BYTES`         | No       | `524288000` | Maximum uncompressed total size in bytes for a zip archive. |
| `STORAGE_ZIP_BUFFER_SIZE_BYTES`       | No       | `65536`     | Stream buffer size in bytes.                                |
| `STORAGE_ZIP_COMPRESSION_LEVEL`       | No       | `1`         | Deflate compression level from 0 to 9.                      |
| `STORAGE_ZIP_STREAM_TIMEOUT_MS`       | No       | `600000`    | Timeout in milliseconds for zip streaming.                  |
| `STORAGE_ZIP_MAX_CONCURRENT`          | No       | `10`        | Global limit of concurrent zip downloads.                   |
| `STORAGE_ZIP_MAX_CONCURRENT_PER_USER` | No       | `2`         | Per-user limit of concurrent zip downloads.                 |
| `STORAGE_ZIP_POOL_CORE`               | No       | `8`         | Core thread pool size for zip workers.                      |
| `STORAGE_ZIP_POOL_MAX`                | No       | `16`        | Maximum thread pool size for zip workers.                   |
| `STORAGE_ZIP_POOL_QUEUE`              | No       | `30`        | Queue capacity for pending zip tasks.                       |

### Observability

| Variable                      | Required | Default                  | Description                                      |
| :---------------------------- | :------- | :----------------------- | :----------------------------------------------- |
| `OTEL_TRACES_EXPORTER`        | No       | `otlp`                   | OpenTelemetry traces exporter mode.              |
| `OTEL_METRICS_EXPORTER`       | No       | `none`                   | OpenTelemetry metrics exporter mode.             |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | No       | `http://apm-server:8200` | OTLP endpoint for sending traces to Elastic APM. |

## Running Locally

From the `backend` directory:

```bash
./gradlew :services:storage-service:bootRun
```

In Docker Compose, the HTTP API listens on port `8082`, gRPC is mapped to host port `9093`, PostgreSQL is exposed on `5433`, and MinIO is exposed on `9000` and `9001`.
