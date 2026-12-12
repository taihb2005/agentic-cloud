package vn.edu.hust.kat.apigateway.exception;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.json.JsonMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.web.server.ResponseStatusException;
import vn.edu.hust.kat.apigateway.config.GatewayI18nConfig;
import vn.edu.hust.kat.apigateway.config.JacksonConfig;

import static org.junit.jupiter.api.Assertions.*;

class GatewayRegionI18nTest {

    private final JsonMapper jsonMapper = new JacksonConfig().jsonMapper();
    private GlobalExceptionHandler exceptionHandler;

    @BeforeEach
    void setUp() {
        GatewayI18nConfig config = new GatewayI18nConfig();
        config.messageResolver(config.messageSource());
        exceptionHandler = new GlobalExceptionHandler(jsonMapper);
    }

    @Test
    void handleUnauthorized_UsesVietnamVsOutsideVietnamRegion() throws Exception {
        MockServerWebExchange vnExchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/storage-service/nodes")
                        .header("CF-IPCountry", "VN")
                        .build()
        );
        exceptionHandler.handle(vnExchange, new ResponseStatusException(HttpStatus.UNAUTHORIZED, "gateway.error.unauthorized")).block();
        String vnBody = vnExchange.getResponse().getBodyAsString().block();
        JsonNode vnJson = jsonMapper.readTree(vnBody);
        assertEquals("Chưa xác thực hoặc phiên đăng nhập không hợp lệ", vnJson.get("error").asText());
        assertFalse(vnJson.has("messageCode"));

        MockServerWebExchange usExchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/storage-service/nodes")
                        .header("CF-IPCountry", "US")
                        .build()
        );
        exceptionHandler.handle(usExchange, new ResponseStatusException(HttpStatus.UNAUTHORIZED, "gateway.error.unauthorized")).block();
        String usBody = usExchange.getResponse().getBodyAsString().block();
        JsonNode usJson = jsonMapper.readTree(usBody);
        assertEquals("Unauthorized or invalid session", usJson.get("error").asText());
        assertFalse(usJson.has("errorCode"));
    }

    @Test
    void handleInternalError_UsesTimezoneFallbackWhenNoGeoHeader() throws Exception {
        MockServerWebExchange usExchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/agent-service/agent/chat")
                        .header("X-Timezone", "America/New_York")
                        .build()
        );
        exceptionHandler.handle(usExchange, new RuntimeException("boom")).block();
        String body = usExchange.getResponse().getBodyAsString().block();
        JsonNode json = jsonMapper.readTree(body);
        assertEquals("An unexpected error occurred. Please try again later", json.get("error").asText());
        assertEquals(500, json.get("code").asInt());
    }
}
