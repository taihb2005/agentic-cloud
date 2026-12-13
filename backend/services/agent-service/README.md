# Agent Service

The Agent Service provides AI-powered file search, document question answering, and assistant workflows. It uses LangChain4j with OpenAI-compatible models, Redis for short-term chat memory, PostgreSQL with `pgvector` for long-term vector memory, Kafka for document indexing events, and gRPC to interact with `storage-service`.

## Environment Variables

Copy `.env.example` to `.env` before running the service:

```bash
cp .env.example .env
```

### Core and Profile

| Variable                       | Required | Default                              | Description                                   |
| :----------------------------- | :------- | :----------------------------------- | :-------------------------------------------- |
| `AGENT_SPRING_PROFILES_ACTIVE` | Yes      | `prod`                               | Active Spring profile for the service.        |
| `AGENT_TOOL_PROMPTS_LOCATION`  | Yes      | `classpath:prompts/tool-prompts.yml` | Location of the tool prompt definitions.      |
| `APP_DEFAULT_LOCALE`           | No       | `vi`                                 | Default locale fallback, either `vi` or `en`. |

### Database

| Variable            | Required | Default         | Description                                   |
| :------------------ | :------- | :-------------- | :-------------------------------------------- |
| `AGENT_DB_HOST`     | Yes      | `postgres`      | PostgreSQL hostname.                          |
| `AGENT_DB_PORT`     | Yes      | `5432`          | PostgreSQL port inside the container network. |
| `AGENT_DB_NAME`     | Yes      | `agent-service` | PostgreSQL database name.                     |
| `AGENT_DB_USERNAME` | Yes      | `agent_agent`   | PostgreSQL username.                          |
| `AGENT_DB_PASSWORD` | Yes      | `change_me`     | PostgreSQL password.                          |

### Redis and Chat Memory

| Variable                           | Required | Default | Description                                        |
|:-----------------------------------| :------- | :------ | :------------------------------------------------- |
| `AGENR_REDIS_HOST`                 | Yes      | `redis` | Redis hostname for short-term chat memory.         |
| `AGENT_REDIS_PORT`                 | Yes      | `6379`  | Redis port.                                        |
| `AGENT_REDIS_HOST`                 | No       | `redis` | Service-specific Redis host override.              |
| `AGENT_REDIS_PORT`                 | No       | `6379`  | Service-specific Redis port override.              |
| `AGENT_MEMORY_MAX_MESSAGES`        | No       | `20`    | Maximum recent messages retained per session.      |
| `AGENT_MEMORY_SESSION_TTL_MINUTES` | No       | `45`    | Session memory expiration time in minutes.         |
| `AGENT_MEMORY_MIN_SCORE`           | No       | `0.68`  | Minimum similarity score for RAG memory retrieval. |
| `AGENT_MEMORY_RAG_MAX_RESULTS`     | No       | `5`     | Maximum vector search results returned per query.  |

### OpenAI and LLM

| Variable                 | Required | Default                     | Description                                                                                   |
| :----------------------- | :------- | :-------------------------- | :-------------------------------------------------------------------------------------------- |
| `OPENAI_API_KEY`         | Yes      | `sk-your-openai-api-key`    | API key for OpenAI or an OpenAI-compatible provider. Replace the placeholder before starting. |
| `OPENAI_BASE_URL`        | Yes      | `https://api.openai.com/v1` | Base URL for the LLM API endpoint.                                                            |
| `OPENAI_MODEL_NAME`      | Yes      | `gpt-4o-mini`               | Chat completion model name.                                                                   |
| `OPENAI_EMBEDDING_MODEL` | Yes      | `text-embedding-3-small`    | Embedding model name used for vector indexing and search.                                     |

### Intent Router

| Variable                                            | Required | Default                                      | Description                                                    |
| :-------------------------------------------------- | :------- | :------------------------------------------- | :------------------------------------------------------------- |
| `AGENT_INTENT_ROUTER_ENABLED`                       | No       | `true`                                       | Enables the lightweight pre-agent intent gatekeeper.           |
| `AGENT_INTENT_ROUTER_MODEL_NAME`                    | No       | `gpt-4o-mini`                                | Model used for intent classification.                          |
| `AGENT_INTENT_ROUTER_TEMPERATURE`                   | No       | `0.0`                                        | Sampling temperature for intent classification.                |
| `AGENT_INTENT_ROUTER_MAX_COMPLETION_TOKENS`         | No       | `180`                                        | Maximum completion tokens for router responses.                |
| `AGENT_INTENT_ROUTER_MAX_TOKENS`                    | No       | `180`                                        | Fallback max token setting for router responses.               |
| `AGENT_INTENT_ROUTER_TIMEOUT_SECONDS`               | No       | `10`                                         | Request timeout in seconds for the intent router.              |
| `AGENT_INTENT_ROUTER_MAX_RETRIES`                   | No       | `1`                                          | Retry count on transient router failures.                      |
| `AGENT_INTENT_ROUTER_JSON_MODE`                     | No       | `true`                                       | Enforces JSON output from the router model.                    |
| `AGENT_INTENT_ROUTER_FAIL_OPEN`                     | No       | `true`                                       | Allows requests through to the main agent if the router fails. |
| `AGENT_INTENT_ROUTER_HISTORY_TURNS`                 | No       | `2`                                          | Number of recent turns included in router context.             |
| `AGENT_INTENT_ROUTER_HISTORY_MAX_CHARS_PER_MESSAGE` | No       | `200`                                        | Character limit per message in router history.                 |
| `AGENT_INTENT_ROUTER_MIN_REJECT_CONFIDENCE`         | No       | `0.75`                                       | Minimum confidence required to reject an out-of-scope request. |
| `AGENT_INTENT_ROUTER_LOG_REQUESTS`                  | No       | `false`                                      | Logs raw router requests when `true`.                          |
| `AGENT_INTENT_ROUTER_LOG_RESPONSES`                 | No       | `false`                                      | Logs raw router responses when `true`.                         |
| `AGENT_INTENT_ROUTER_PROMPT_LOCATION`               | No       | `classpath:prompts/intent-router-prompt.txt` | Location of the intent router prompt template.                 |

### MinIO, gRPC, and Kafka

| Variable                       | Required | Default                       | Description                                                      |
| :----------------------------- | :------- | :---------------------------- | :--------------------------------------------------------------- |
| `STORAGE_MINIO_ENABLED`        | Yes      | `true`                        | Enables MinIO access for reading uploaded files during indexing. |
| `STORAGE_MINIO_ROOT_USER`      | Yes      | `change_me`                   | MinIO access key. Must match `storage-service`.                  |
| `STORAGE_MINIO_ROOT_PASSWORD`  | Yes      | `change_me`                   | MinIO secret key. Must match `storage-service`.                  |
| `STORAGE_MINIO_ENDPOINT`       | Yes      | `http://minio:9000`           | Internal MinIO endpoint.                                         |
| `STORAGE_MINIO_DEFAULT_BUCKET` | Yes      | `agentic-cloud-storage`       | Default MinIO bucket name.                                       |
| `KAFKA_BOOTSTRAP_SERVER`       | Yes      | `kafka:9094`                  | Kafka broker address used by Docker Compose.                     |
| `KAFKA_BOOTSTRAP_SERVERS`      | Yes      | `kafka:9094`                  | Kafka broker address used by Spring application configs.         |
| `STORAGE_MINIO_EVENTS_TOPIC`   | Yes      | `minio.events.object-created` | Kafka topic consumed for new object indexing events.             |

### Observability

| Variable                      | Required | Default                  | Description                                      |
| :---------------------------- | :------- | :----------------------- | :----------------------------------------------- |
| `OTEL_TRACES_EXPORTER`        | No       | `otlp`                   | OpenTelemetry traces exporter mode.              |
| `OTEL_METRICS_EXPORTER`       | No       | `none`                   | OpenTelemetry metrics exporter mode.             |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | No       | `http://apm-server:8200` | OTLP endpoint for sending traces to Elastic APM. |

## Configuring Other LLM Providers

The Agent Service uses the LangChain4j OpenAI client for both chat completions and embeddings. You can connect to any OpenAI-compatible provider by updating `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL_NAME`, and `OPENAI_EMBEDDING_MODEL` in `.env`.

When switching away from OpenAI, keep these two points in mind:

1. **Update the Intent Router model**: Set `AGENT_INTENT_ROUTER_MODEL_NAME` to a model supported by your chosen provider, or set `AGENT_INTENT_ROUTER_ENABLED=false` to disable the pre-agent router.
2. **Use a proxy if needed**: Chat streaming and responses in this service use OpenAI-compatible endpoints. If your provider only supports standard chat completions or does not host an embedding model, place a [LiteLLM](https://docs.litellm.ai/) proxy in front of it.

### Example: Ollama

Use local models running on your machine or inside Docker:

```env
OPENAI_API_KEY=ollama
OPENAI_BASE_URL=http://host.docker.internal:11434/v1
OPENAI_MODEL_NAME=qwen2.5:7b
OPENAI_EMBEDDING_MODEL=nomic-embed-text
AGENT_INTENT_ROUTER_MODEL_NAME=qwen2.5:7b
```

If `agent-service` runs directly on your host instead of Docker, use `http://localhost:11434/v1` for `OPENAI_BASE_URL`.

### Example: Google Gemini

Connect to Gemini through its OpenAI-compatible endpoint:

```env
OPENAI_API_KEY=your-gemini-api-key
OPENAI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
OPENAI_MODEL_NAME=gemini-2.5-flash
OPENAI_EMBEDDING_MODEL=text-embedding-004
AGENT_INTENT_ROUTER_MODEL_NAME=gemini-2.5-flash
```

### Example: OpenRouter

Access models from multiple providers through a single API key:

```env
OPENAI_API_KEY=sk-or-v1-your-openrouter-key
OPENAI_BASE_URL=https://openrouter.ai/api/v1
OPENAI_MODEL_NAME=anthropic/claude-sonnet-4
OPENAI_EMBEDDING_MODEL=openai/text-embedding-3-small
AGENT_INTENT_ROUTER_MODEL_NAME=openai/gpt-4o-mini
```

### Example: LiteLLM Proxy

Use LiteLLM to combine different providers, such as Claude for chat and a local or OpenAI model for embeddings, behind one OpenAI-compatible endpoint:

```env
OPENAI_API_KEY=your-litellm-master-key
OPENAI_BASE_URL=http://host.docker.internal:4000/v1
OPENAI_MODEL_NAME=my-chat-model
OPENAI_EMBEDDING_MODEL=my-embedding-model
AGENT_INTENT_ROUTER_MODEL_NAME=my-fast-model
```

## Running Locally

From the `backend` directory:

```bash
./gradlew :services:agent-service:bootRun
```

In Docker Compose, the service listens on port `8083` and its `pgvector` PostgreSQL database is exposed on host port `5435`.
