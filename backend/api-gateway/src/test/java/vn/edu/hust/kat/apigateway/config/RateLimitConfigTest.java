package vn.edu.hust.kat.apigateway.config;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.cloud.gateway.filter.ratelimit.KeyResolver;
import org.springframework.cloud.gateway.filter.ratelimit.RedisRateLimiter;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;

import java.net.InetSocketAddress;

import static org.junit.jupiter.api.Assertions.*;

class RateLimitConfigTest {

    private RateLimitConfig rateLimitConfig;
    private KeyResolver ipKeyResolver;
    private KeyResolver userKeyResolver;

    @BeforeEach
    void setUp() {
        RateLimitProperties properties = new RateLimitProperties();
        rateLimitConfig = new RateLimitConfig(properties);
        ipKeyResolver = rateLimitConfig.ipKeyResolver();
        userKeyResolver = rateLimitConfig.userKeyResolver();
    }

    @Test
    void ipKeyResolver_UsesRemoteAddressAndIgnoresXForwardedFor() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/user-service/auth/login")
                        .remoteAddress(new InetSocketAddress("192.168.1.10", 12345))
                        .header("X-Forwarded-For", "203.0.113.99")
                        .build()
        );

        String key = ipKeyResolver.resolve(exchange).block();
        assertEquals("ip:192.168.1.10", key);
    }

    @Test
    void ipKeyResolver_NullRemoteAddress_ReturnsUnknownKey() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/user-service/auth/login").build()
        );

        String key = ipKeyResolver.resolve(exchange).block();
        assertEquals("ip:unknown", key);
    }

    @Test
    void ipKeyResolver_OptionsRequest_ReturnsEmpty() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.options("/api/v1/storage-service/nodes")
                        .remoteAddress(new InetSocketAddress("10.0.0.1", 8080))
                        .build()
        );

        assertNull(ipKeyResolver.resolve(exchange).block());
    }

    @Test
    void userKeyResolver_UsesXUserIdHeader() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/storage-service/nodes")
                        .header("X-User-Id", " user-123 ")
                        .build()
        );

        String key = userKeyResolver.resolve(exchange).block();
        assertEquals("user:user-123", key);
    }

    @Test
    void userKeyResolver_MissingOrBlankHeader_ReturnsEmpty() {
        MockServerWebExchange missing = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/storage-service/nodes").build()
        );
        MockServerWebExchange blank = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/storage-service/nodes")
                        .header("X-User-Id", "   ")
                        .build()
        );

        assertNull(userKeyResolver.resolve(missing).block());
        assertNull(userKeyResolver.resolve(blank).block());
    }

    @Test
    void userKeyResolver_OptionsRequest_ReturnsEmpty() {
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.options("/api/v1/storage-service/nodes")
                        .header("X-User-Id", "user-123")
                        .build()
        );

        assertNull(userKeyResolver.resolve(exchange).block());
    }

    @Test
    void redisRateLimiterBeans_AreCreatedWithConfiguredProperties() {
        RedisRateLimiter ipLimiter = rateLimitConfig.ipRedisRateLimiter();
        RedisRateLimiter userLimiter = rateLimitConfig.userRedisRateLimiter();

        assertNotNull(ipLimiter);
        assertNotNull(userLimiter);
        assertNotSame(ipLimiter, userLimiter);
    }
}
