package vn.edu.hust.kat.common.logging;

import org.slf4j.Marker;
import org.slf4j.MarkerFactory;

/**
 * Standard ECS and domain-specific custom field names, HTTP/RPC headers, and SLF4J Markers
 * shared across api-gateway, user-service, storage-service, and agent-service.
 */
public final class EcsLogFields {

    private EcsLogFields() {
    }

    // ── Propagation Headers ──────────────────────────────────────────────────
    public static final String HEADER_REQUEST_ID = "X-Request-Id";
    public static final String HEADER_TRACE_ID = "X-Trace-Id";
    public static final String HEADER_USER_ID = "X-User-Id";
    public static final String HEADER_USER_ROLES = "X-User-Roles";

    // ── Markers ──────────────────────────────────────────────────────────────
    public static final Marker MARKER_SECURITY = MarkerFactory.getMarker("SECURITY");
    public static final Marker MARKER_AUDIT = MarkerFactory.getMarker("AUDIT");
    public static final Marker MARKER_PERFORMANCE = MarkerFactory.getMarker("PERFORMANCE");
    public static final Marker MARKER_INTEGRATION = MarkerFactory.getMarker("INTEGRATION");

    // ── Core ECS / Tracing / HTTP Fields ─────────────────────────────────────
    public static final String TRACE_ID = "trace.id";
    public static final String SPAN_ID = "span.id";
    public static final String TRANSACTION_ID = "transaction.id";
    public static final String HTTP_REQUEST_ID = "http.request.id";
    public static final String HTTP_REQUEST_METHOD = "http.request.method";
    public static final String HTTP_RESPONSE_STATUS_CODE = "http.response.status_code";
    public static final String URL_PATH = "url.path";
    public static final String CLIENT_IP = "client.ip";
    public static final String USER_AGENT = "user_agent.original";
    public static final String USER_ID = "user.id";
    public static final String USER_ROLES = "user.roles";
    public static final String APP_LOCALE = "app.locale";

    public static final String EVENT_CATEGORY = "event.category";
    public static final String EVENT_ACTION = "event.action";
    public static final String EVENT_OUTCOME = "event.outcome";
    public static final String EVENT_DURATION_MS = "event.duration_ms";

    public static final String APP_API_CODE = "app.api.code";
    public static final String APP_API_SUCCESS = "app.api.success";

    // ── Messaging / gRPC ─────────────────────────────────────────────────────
    public static final String MESSAGING_SYSTEM = "messaging.system";
    public static final String MESSAGING_DESTINATION = "messaging.destination.name";
    public static final String MESSAGING_CONSUMER_GROUP = "messaging.kafka.consumer.group";
    public static final String MESSAGING_OFFSET = "messaging.kafka.offset";
    public static final String MESSAGING_MESSAGE_ID = "messaging.message.id";
    public static final String MESSAGING_EVENT_TYPE = "messaging.event.type";

    public static final String RPC_SYSTEM = "rpc.system";
    public static final String RPC_SERVICE = "rpc.service";
    public static final String RPC_METHOD = "rpc.method";
    public static final String RPC_GRPC_STATUS = "rpc.grpc.status_code";

    // ── API Gateway ──────────────────────────────────────────────────────────
    public static final String GATEWAY_ROUTE_ID = "app.gateway.route_id";
    public static final String GATEWAY_TARGET_URI = "app.gateway.target_uri";

    // ── User Service ─────────────────────────────────────────────────────────
    public static final String AUTH_IDENTIFIER_MASKED = "app.auth.identifier_masked";
    public static final String AUTH_TOKEN_TYPE = "app.auth.token_type";
    public static final String AUTH_FAILURE_REASON = "app.auth.failure_reason";
    public static final String USER_TARGET_ID = "app.user.target_id";
    public static final String USER_RESULT_COUNT = "app.user.result_count";
    public static final String RATE_LIMIT_CAPACITY = "app.rate_limit.capacity";
    public static final String RATE_LIMIT_WINDOW_SEC = "app.rate_limit.window_sec";

    // ── Storage Service ──────────────────────────────────────────────────────
    public static final String STORAGE_NODE_ID = "app.storage.node.id";
    public static final String STORAGE_NODE_PARENT_ID = "app.storage.node.parent_id";
    public static final String STORAGE_NODE_TYPE = "app.storage.node.type";
    public static final String STORAGE_NODE_STATUS = "app.storage.node.status";
    public static final String STORAGE_NODE_BATCH_ID = "app.storage.node.batch_id";
    public static final String STORAGE_NODE_COUNT = "app.storage.node.count";
    public static final String STORAGE_FILE_MIME_TYPE = "app.storage.file.mime_type";
    public static final String STORAGE_FILE_SIZE_BYTES = "app.storage.file.size_bytes";
    public static final String STORAGE_FILE_HASH = "app.storage.file.hash_sha256";
    public static final String STORAGE_UPLOAD_MODE = "app.storage.upload.mode";
    public static final String STORAGE_UPLOAD_PART_COUNT = "app.storage.upload.part_count";
    public static final String STORAGE_MINIO_BUCKET = "app.storage.minio.bucket";
    public static final String STORAGE_MINIO_OBJECT_KEY = "app.storage.minio.object_key";
    public static final String STORAGE_QUOTA_CURRENT = "app.storage.quota.current_bytes";
    public static final String STORAGE_QUOTA_MAX = "app.storage.quota.max_bytes";
    public static final String STORAGE_QUOTA_REQUESTED = "app.storage.quota.requested_bytes";
    public static final String STORAGE_QUOTA_USAGE_PCT = "app.storage.quota.usage_pct";
    public static final String STORAGE_ZIP_FILE_COUNT = "app.storage.zip.file_count";
    public static final String STORAGE_ZIP_TOTAL_BYTES = "app.storage.zip.total_bytes";
    public static final String STORAGE_ZIP_SKIPPED_COUNT = "app.storage.zip.skipped_count";
    public static final String STORAGE_SHARE_SCOPE = "app.storage.share.scope";
    public static final String STORAGE_SHARE_PERMISSION = "app.storage.share.permission";
    public static final String STORAGE_OUTBOX_ID = "app.storage.outbox.id";
    public static final String STORAGE_OUTBOX_RETRY_COUNT = "app.storage.outbox.retry_count";

    // ── Agent Service ────────────────────────────────────────────────────────
    public static final String AGENT_CONVERSATION_ID = "app.agent.conversation_id";
    public static final String AGENT_TURN_ID = "app.agent.turn_id";
    public static final String AGENT_TURN_NUMBER = "app.agent.turn_number";
    public static final String AGENT_ROUTED = "app.agent.routed_to_agent";
    public static final String AGENT_CANCELLED = "app.agent.cancelled";
    public static final String AGENT_INTENT_ACTION = "app.agent.intent.action";
    public static final String AGENT_INTENT_CATEGORY = "app.agent.intent.category";
    public static final String AGENT_INTENT_CONFIDENCE = "app.agent.intent.confidence";
    public static final String AGENT_INTENT_BYPASS_REASON = "app.agent.intent.bypass_reason";
    public static final String AGENT_LLM_PURPOSE = "app.agent.llm.purpose";
    public static final String AGENT_LLM_MODEL = "app.agent.llm.model";
    public static final String AGENT_LLM_INPUT_TOKENS = "app.agent.llm.input_tokens";
    public static final String AGENT_LLM_OUTPUT_TOKENS = "app.agent.llm.output_tokens";
    public static final String AGENT_LLM_TOTAL_TOKENS = "app.agent.llm.total_tokens";
    public static final String AGENT_LLM_LATENCY_MS = "app.agent.llm.latency_ms";
    public static final String AGENT_TOOL_NAME = "app.agent.tool.name";
    public static final String AGENT_TOOL_CALL_ID = "app.agent.tool.call_id";
    public static final String AGENT_TOOL_TIER = "app.agent.tool.tier";
    public static final String AGENT_TOOL_ACTION_TYPE = "app.agent.tool.action_type";
    public static final String AGENT_TOOL_EXECUTION_ORDER = "app.agent.tool.execution_order";
    public static final String AGENT_TOOL_TARGET_NODE_ID = "app.agent.tool.target_node_id";
    public static final String AGENT_HITL_STATUS = "app.agent.guardrail.hitl_status";
    public static final String AGENT_UNDO_STATUS = "app.agent.guardrail.undo_status";
    public static final String AGENT_MEMORY_RAG_HITS = "app.agent.memory.rag_hit_count";
    public static final String AGENT_MEMORY_RAG_TOP_SCORE = "app.agent.memory.rag_top_score";
}
