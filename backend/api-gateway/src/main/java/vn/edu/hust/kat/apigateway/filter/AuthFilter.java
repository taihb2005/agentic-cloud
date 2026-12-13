package vn.edu.hust.kat.apigateway.filter;

import io.jsonwebtoken.Claims;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cloud.gateway.filter.GatewayFilter;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;
import vn.edu.hust.kat.apigateway.grpc.ApiGatewayClient;
import vn.edu.hust.kat.apigateway.util.JwtUtil;
import vn.edu.hust.kat.common.logging.EcsLogFields;
import vn.edu.hust.kat.proto.gateway.v1.FindUserResponse;

import java.util.List;

@Slf4j
public class AuthFilter implements GatewayFilter {

    private final JwtUtil jwtUtil;
    private final ApiGatewayClient apiGatewayClient;

    public AuthFilter(
            JwtUtil jwtUtil,
            ApiGatewayClient apiGatewayClient
    ) {
        this.jwtUtil = jwtUtil;
        this.apiGatewayClient = apiGatewayClient;
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        ServerHttpRequest request = exchange.getRequest();
        String path = request.getURI().getPath();

        log.debug("Gateway AuthFilter processing {} {}", request.getMethod(), path);

        // Preflight OPTIONS requests should pass through without checking authorization
        if (HttpMethod.OPTIONS.equals(request.getMethod())) {
            return chain.filter(exchange);
        }

        // Check authorization header
        if (!request.getHeaders().containsHeader(HttpHeaders.AUTHORIZATION)) {
            return Mono.error(
                    new ResponseStatusException(HttpStatus.UNAUTHORIZED, "gateway.error.unauthorized")
            );
        }

        String authHeader = request.getHeaders().getFirst(HttpHeaders.AUTHORIZATION);
        if (authHeader == null || !authHeader.startsWith("Bearer ")) {
            return Mono.error(
                    new ResponseStatusException(HttpStatus.UNAUTHORIZED, "gateway.error.unauthorized")
            );
        }

        String token = authHeader.substring(7);

        try {
            if (!jwtUtil.isTokenValid(token)) {
                return Mono.error(
                        new ResponseStatusException(HttpStatus.UNAUTHORIZED, "gateway.error.unauthorized")
                );
            }

            Claims claims = jwtUtil.extractAllClaims(token);
            String userId = claims.getSubject(); // User id from subject

            // Check if user actually exists
            FindUserResponse fResponse = apiGatewayClient.checkIfUserExists(userId);
            if (fResponse == null || !fResponse.getExists()) {
                return Mono.error(
                        new ResponseStatusException(HttpStatus.UNAUTHORIZED, "gateway.error.unauthorized")
                );
            }

            // Extract roles from JWT claims and forward as header
            @SuppressWarnings("unchecked")
            List<String> roles = claims.get("roles", List.class);
            String rolesHeader = (roles != null) ? String.join(",", roles) : "";

            exchange.getAttributes().put(EcsLogFields.USER_ID, fResponse.getUserId());

            ServerHttpRequest modifiedRequest = exchange.getRequest().mutate()
                    .header("X-User-Id", fResponse.getUserId())
                    .header("X-User-Roles", rolesHeader)
                    .headers(headers -> headers.remove(HttpHeaders.AUTHORIZATION))
                    .build();

            return chain.filter(exchange.mutate().request(modifiedRequest).build());

        } catch (Exception e) {
            // Invalid token, throw error
            return Mono.error(
                    new ResponseStatusException(HttpStatus.UNAUTHORIZED, "gateway.error.unauthorized", e)
            );
        }
    }
}
