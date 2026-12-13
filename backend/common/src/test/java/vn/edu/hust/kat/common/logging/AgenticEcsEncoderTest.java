package vn.edu.hust.kat.common.logging;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.LoggingEvent;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.slf4j.event.KeyValuePair;

import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class AgenticEcsEncoderTest {

    private final JsonMapper jsonMapper = new JsonMapper();

    @AfterEach
    void tearDown() {
        MDC.clear();
    }

    @Test
    void encode_SerializesEcsMetadataMdcAndTypedKeyValuePairs() throws Exception {
        LoggerFactory.getILoggerFactory();
        LoggerContext context = new LoggerContext();
        context.setMDCAdapter(MDC.getMDCAdapter());
        Logger logger = context.getLogger("vn.edu.hust.kat.test.EcsLogger");

        AgenticEcsEncoder encoder = new AgenticEcsEncoder();
        encoder.setContext(context);
        encoder.setServiceName("storage-service");
        encoder.setServiceVersion("0.0.1-SNAPSHOT");
        encoder.setServiceEnvironment("prod");
        encoder.setEventDataset("agentic.storage");
        encoder.setIncludeMarkers(true);
        encoder.start();

        MDC.put("trace_id", "4bf92f3577b34da6a3ce929d0e0e4736");
        MDC.put("span_id", "00f067aa0ba902b7");
        MDC.put(EcsLogFields.USER_ID, "user-123");
        MDC.put(EcsLogFields.HTTP_REQUEST_ID, "req-abc");

        LoggingEvent event = new LoggingEvent(
                Logger.FQCN,
                logger,
                Level.INFO,
                "Uploaded object {}",
                null,
                new Object[]{"report.pdf"}
        );
        event.addMarker(EcsLogFields.MARKER_AUDIT);
        event.setKeyValuePairs(List.of(
                new KeyValuePair(EcsLogFields.STORAGE_FILE_SIZE_BYTES, 4096L),
                new KeyValuePair(EcsLogFields.STORAGE_QUOTA_USAGE_PCT, 12.5),
                new KeyValuePair(EcsLogFields.APP_API_SUCCESS, true),
                new KeyValuePair(EcsLogFields.AGENT_LLM_TOTAL_TOKENS, 350),
                new KeyValuePair(EcsLogFields.AUTH_TOKEN_TYPE, "REFRESH_TOKEN"),
                new KeyValuePair("password", "super-secret-123"),
                new KeyValuePair("refresh_token", "jwt.secret.token")
        ));

        byte[] encoded = encoder.encode(event);
        String line = new String(encoded, StandardCharsets.UTF_8).trim();
        JsonNode json = jsonMapper.readTree(line);

        assertTrue(json.hasNonNull("@timestamp"));
        assertEquals("INFO", json.get("log.level").asText());
        assertEquals("storage-service", json.get("service.name").asText());
        assertEquals("prod", json.get("service.environment").asText());
        assertEquals("agentic.storage", json.get("event.dataset").asText());
        assertEquals("AUDIT", json.get("tags").get(0).asText());

        // Fallback trace_id / span_id aliased to ECS trace.id / span.id
        assertEquals("4bf92f3577b34da6a3ce929d0e0e4736", json.get("trace.id").asText());
        assertEquals("00f067aa0ba902b7", json.get("span.id").asText());
        assertEquals("user-123", json.get("user.id").asText());
        assertEquals("req-abc", json.get("http.request.id").asText());

        // Native JSON types preserved for numbers & booleans
        assertTrue(json.get("app.storage.file.size_bytes").isNumber());
        assertEquals(4096L, json.get("app.storage.file.size_bytes").asLong());
        assertTrue(json.get("app.storage.quota.usage_pct").isDouble());
        assertEquals(12.5, json.get("app.storage.quota.usage_pct").asDouble());
        assertTrue(json.get("app.api.success").isBoolean());
        assertTrue(json.get("app.api.success").asBoolean());

        // Non-secret token metrics/types remain intact; secrets are redacted
        assertEquals(350, json.get("app.agent.llm.total_tokens").asInt());
        assertEquals("REFRESH_TOKEN", json.get("app.auth.token_type").asText());
        assertEquals("***REDACTED***", json.get("password").asText());
        assertEquals("***REDACTED***", json.get("refresh_token").asText());
    }

    @Test
    void logMasker_MasksEmailsTokensAndSignedUrls() {
        assertEquals("k***t@hust.edu.vn", LogMasker.maskEmail("kat.student@hust.edu.vn"));
        assertEquals("a***@example.com", LogMasker.maskEmail("ab@example.com"));
        assertEquals("tok_8f***", LogMasker.maskToken("tok_8f123456789"));
        assertEquals("http://minio:9000/bucket/key", LogMasker.stripUrlQuery("http://minio:9000/bucket/key?X-Amz-Signature=abc"));
        assertFalse(LogMasker.isSensitiveKey(EcsLogFields.AGENT_LLM_TOTAL_TOKENS));
        assertFalse(LogMasker.isSensitiveKey(EcsLogFields.AUTH_TOKEN_TYPE));
        assertTrue(LogMasker.isSensitiveKey("user.password"));
        assertTrue(LogMasker.isSensitiveKey("Authorization"));
    }
}
