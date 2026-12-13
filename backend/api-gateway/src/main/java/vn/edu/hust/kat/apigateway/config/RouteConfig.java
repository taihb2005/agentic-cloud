package vn.edu.hust.kat.apigateway.config;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.cloud.gateway.filter.ratelimit.KeyResolver;
import org.springframework.cloud.gateway.filter.ratelimit.RedisRateLimiter;
import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.cloud.gateway.route.builder.GatewayFilterSpec;
import org.springframework.cloud.gateway.route.builder.RouteLocatorBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import vn.edu.hust.kat.apigateway.filter.AuthFilter;
import vn.edu.hust.kat.apigateway.filter.OptionalAuthFilter;
import vn.edu.hust.kat.apigateway.grpc.ApiGatewayClient;
import vn.edu.hust.kat.apigateway.util.JwtUtil;

@Configuration
public class RouteConfig {
    private final JwtUtil jwtUtil;
    private final ApiGatewayClient apiGatewayClient;
    private final KeyResolver ipKeyResolver;
    private final KeyResolver userKeyResolver;
    private final RedisRateLimiter ipRedisRateLimiter;
    private final RedisRateLimiter userRedisRateLimiter;

    public RouteConfig(
            JwtUtil jwtUtil,
            ApiGatewayClient apiGatewayClient,
            @Qualifier("ipKeyResolver") KeyResolver ipKeyResolver,
            @Qualifier("userKeyResolver") KeyResolver userKeyResolver,
            @Qualifier("ipRedisRateLimiter") RedisRateLimiter ipRedisRateLimiter,
            @Qualifier("userRedisRateLimiter") RedisRateLimiter userRedisRateLimiter
    ) {
        this.jwtUtil = jwtUtil;
        this.apiGatewayClient = apiGatewayClient;
        this.ipKeyResolver = ipKeyResolver;
        this.userKeyResolver = userKeyResolver;
        this.ipRedisRateLimiter = ipRedisRateLimiter;
        this.userRedisRateLimiter = userRedisRateLimiter;
    }

    private static final String[] USER_PUBLIC_ENDPOINTS = {
            "/api/v1/user-service/auth/**",
            "/api/v1/user-service/swagger-ui.html",
            "/api/v1/user-service/swagger-ui/**",
            "/api/v1/user-service/v3/api-docs/**"
    };

    private static final String[] USER_AUTHENTICATED_ENDPOINTS = {
            "/api/v1/user-service/**"
    };

    private static final String[] STORAGE_SHARE_LINK_ENDPOINTS = {
            "/api/v1/storage-service/shares/**"
    };

    private static final String[] STORAGE_PUBLIC_ENDPOINTS = {
            "/api/v1/storage-service/swagger-ui.html",
            "/api/v1/storage-service/swagger-ui/**",
            "/api/v1/storage-service/v3/api-docs/**"
    };

    private static final String[] STORAGE_AUTHENTICATED_ENDPOINTS = {
            "/api/v1/storage-service/**"
    };

    private static final String[] AGENT_PUBLIC_ENDPOINTS = {
            "/api/v1/agent-service/swagger-ui.html",
            "/api/v1/agent-service/swagger-ui/**",
            "/api/v1/agent-service/v3/api-docs/**"
    };

    private static final String[] AGENT_AUTHENTICATED_ENDPOINTS = {
            "/api/v1/agent-service/**"
    };

    @Bean
    public RouteLocator routes(RouteLocatorBuilder builder) {
        return builder.routes()

                // =========================
                // User Service - Public
                // =========================
                .route("user-public", r -> r
                        .path(USER_PUBLIC_ENDPOINTS)
                        .filters(f -> applyIpRateLimit(f)
                                .stripPrefix(2))
                        .uri("http://user-service:8081"))

                // =========================
                // User Service - Authenticated
                // =========================
                .route("user-authenticated", r -> r
                        .path(USER_AUTHENTICATED_ENDPOINTS)
                        .filters(f -> applyProtectedLimits(f)
                                .stripPrefix(2))
                        .uri("http://user-service:8081"))

                // =========================
                // Storage Service - Public
                // =========================
                .route("storage-public", r -> r
                        .path(STORAGE_PUBLIC_ENDPOINTS)
                        .filters(f -> applyIpRateLimit(f)
                                .stripPrefix(2))
                        .uri("http://storage-service:8082"))

                // =========================
                // Storage Service - Share Links (Optional Auth)
                // =========================
                .route("storage-share-links", r -> r
                        .path(STORAGE_SHARE_LINK_ENDPOINTS)
                        .filters(f -> applyIpRateLimit(f)
                                .filter(optionalAuthFilter())
                                .stripPrefix(2))
                        .uri("http://storage-service:8082"))

                // =========================
                // Storage Service - Authenticated
                // =========================
                .route("storage-authenticated", r -> r
                        .path(STORAGE_AUTHENTICATED_ENDPOINTS)
                        .filters(f -> applyProtectedLimits(f)
                                .stripPrefix(2))
                        .uri("http://storage-service:8082"))

                // =========================
                // Agent Service - Public
                // =========================
                .route("agent-public", r -> r
                        .path(AGENT_PUBLIC_ENDPOINTS)
                        .filters(f -> applyIpRateLimit(f)
                                .stripPrefix(2))
                        .uri("http://agent-service:8083"))

                // =========================
                // Agent Service - Authenticated
                // =========================
                .route("agent-authenticated", r -> r
                        .path(AGENT_AUTHENTICATED_ENDPOINTS)
                        .filters(f -> applyProtectedLimits(f)
                                .stripPrefix(2))
                        .uri("http://agent-service:8083"))

                .build();
    }

    private GatewayFilterSpec applyIpRateLimit(GatewayFilterSpec f) {
        return f.requestRateLimiter(c -> c
                .setRateLimiter(ipRedisRateLimiter)
                .setKeyResolver(ipKeyResolver)
                .setDenyEmptyKey(false));
    }

    private GatewayFilterSpec applyProtectedLimits(GatewayFilterSpec f) {
        return applyIpRateLimit(f)
                .filter(authFilter())
                .requestRateLimiter(c -> c
                        .setRateLimiter(userRedisRateLimiter)
                        .setKeyResolver(userKeyResolver)
                        .setDenyEmptyKey(false));
    }

    @Bean
    public AuthFilter authFilter() {
        return new AuthFilter(jwtUtil, apiGatewayClient);
    }

    @Bean
    public OptionalAuthFilter optionalAuthFilter() {
        return new OptionalAuthFilter(jwtUtil, apiGatewayClient);
    }
}
