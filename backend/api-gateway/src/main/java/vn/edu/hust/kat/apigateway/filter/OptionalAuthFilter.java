package vn.edu.hust.kat.apigateway.filter;

import io.jsonwebtoken.Claims;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cloud.gateway.filter.GatewayFilter;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;
import vn.edu.hust.kat.apigateway.grpc.ApiGatewayClient;
import vn.edu.hust.kat.apigateway.util.JwtUtil;
import vn.edu.hust.kat.common.logging.EcsLogFields;
import vn.edu.hust.kat.proto.gateway.v1.FindUserResponse;

import java.util.List;

/**
 * Filter xác thực tùy chọn cho các endpoint truy cập liên kết chia sẻ.
 * Luôn loại bỏ header danh tính do client tự gửi (X-User-Id, X-User-Roles) để chống giả mạo;
 * nếu có JWT hợp lệ thì gắn danh tính đã xác thực, ngược lại chuyển tiếp ở trạng thái ẩn danh.
 */
@Slf4j
public class OptionalAuthFilter implements GatewayFilter {

    private static final String HEADER_USER_ID = "X-User-Id";
    private static final String HEADER_USER_ROLES = "X-User-Roles";

    private final JwtUtil jwtUtil;
    private final ApiGatewayClient apiGatewayClient;

    public OptionalAuthFilter(
            JwtUtil jwtUtil,
            ApiGatewayClient apiGatewayClient
    ) {
        this.jwtUtil = jwtUtil;
        this.apiGatewayClient = apiGatewayClient;
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        ServerHttpRequest request = exchange.getRequest();

        if (HttpMethod.OPTIONS.equals(request.getMethod())) {
            return chain.filter(exchange);
        }

        String authHeader = request.getHeaders().getFirst(HttpHeaders.AUTHORIZATION);
        if (authHeader != null && authHeader.startsWith("Bearer ")) {
            String token = authHeader.substring(7);
            try {
                if (jwtUtil.isTokenValid(token)) {
                    Claims claims = jwtUtil.extractAllClaims(token);
                    String userId = claims.getSubject();
                    FindUserResponse fResponse = apiGatewayClient.checkIfUserExists(userId);
                    if (fResponse != null && fResponse.getExists()) {
                        @SuppressWarnings("unchecked")
                        List<String> roles = claims.get("roles", List.class);
                        String rolesHeader = (roles != null) ? String.join(",", roles) : "";

                        exchange.getAttributes().put(EcsLogFields.USER_ID, fResponse.getUserId());

                        ServerHttpRequest authenticatedRequest = request.mutate()
                                .headers(headers -> {
                                    headers.remove(HEADER_USER_ID);
                                    headers.remove(HEADER_USER_ROLES);
                                    headers.remove(HttpHeaders.AUTHORIZATION);
                                    headers.set(HEADER_USER_ID, fResponse.getUserId());
                                    headers.set(HEADER_USER_ROLES, rolesHeader);
                                })
                                .build();
                        return chain.filter(exchange.mutate().request(authenticatedRequest).build());
                    }
                }
            } catch (Exception e) {
                log.debug("OptionalAuthFilter falling back to anonymous for {}: {}", request.getURI().getPath(), e.getMessage());
            }
        }

        ServerHttpRequest anonymousRequest = request.mutate()
                .headers(headers -> {
                    headers.remove(HEADER_USER_ID);
                    headers.remove(HEADER_USER_ROLES);
                    headers.remove(HttpHeaders.AUTHORIZATION);
                })
                .build();
        return chain.filter(exchange.mutate().request(anonymousRequest).build());
    }
}
