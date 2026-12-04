package vn.edu.hust.kat.apigateway.filter;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;
import vn.edu.hust.kat.apigateway.grpc.ApiGatewayClient;
import vn.edu.hust.kat.apigateway.util.JwtUtil;
import vn.edu.hust.kat.proto.gateway.v1.FindUserResponse;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class OptionalAuthFilterTest {

    @Mock
    private JwtUtil jwtUtil;

    @Mock
    private ApiGatewayClient apiGatewayClient;

    @Mock
    private GatewayFilterChain chain;

    private OptionalAuthFilter filter;

    @BeforeEach
    void setUp() {
        filter = new OptionalAuthFilter(jwtUtil, apiGatewayClient);
        lenient().when(chain.filter(any(ServerWebExchange.class))).thenReturn(Mono.empty());
    }

    @Test
    void filter_NoAuthHeader_StripsSpoofedHeadersAndPassesAnonymously() {
        MockServerHttpRequest request = MockServerHttpRequest
                .get("/api/v1/storage-service/shares/tok_123")
                .header("X-User-Id", UUID.randomUUID().toString())
                .header("X-User-Roles", "ADMIN")
                .build();
        MockServerWebExchange exchange = MockServerWebExchange.from(request);

        filter.filter(exchange, chain).block();

        ArgumentCaptor<ServerWebExchange> captor = ArgumentCaptor.forClass(ServerWebExchange.class);
        verify(chain).filter(captor.capture());
        HttpHeaders forwarded = captor.getValue().getRequest().getHeaders();
        assertNull(forwarded.getFirst("X-User-Id"));
        assertNull(forwarded.getFirst("X-User-Roles"));
        assertNull(forwarded.getFirst(HttpHeaders.AUTHORIZATION));
    }

    @Test
    void filter_ValidJwt_SetsVerifiedUserHeadersAndRemovesAuthorization() {
        String userId = UUID.randomUUID().toString();
        Claims claims = Jwts.claims()
                .subject(userId)
                .add("roles", List.of("ROLE_USER"))
                .build();

        when(jwtUtil.isTokenValid("valid-jwt")).thenReturn(true);
        when(jwtUtil.extractAllClaims("valid-jwt")).thenReturn(claims);
        when(apiGatewayClient.checkIfUserExists(userId)).thenReturn(
                FindUserResponse.newBuilder().setExists(true).setUserId(userId).build()
        );

        MockServerHttpRequest request = MockServerHttpRequest
                .get("/api/v1/storage-service/shares/tok_123")
                .header(HttpHeaders.AUTHORIZATION, "Bearer valid-jwt")
                .header("X-User-Id", "spoofed-id")
                .build();
        MockServerWebExchange exchange = MockServerWebExchange.from(request);

        filter.filter(exchange, chain).block();

        ArgumentCaptor<ServerWebExchange> captor = ArgumentCaptor.forClass(ServerWebExchange.class);
        verify(chain).filter(captor.capture());
        HttpHeaders forwarded = captor.getValue().getRequest().getHeaders();
        assertEquals(userId, forwarded.getFirst("X-User-Id"));
        assertEquals("ROLE_USER", forwarded.getFirst("X-User-Roles"));
        assertNull(forwarded.getFirst(HttpHeaders.AUTHORIZATION));
    }

    @Test
    void filter_InvalidJwt_StripsHeadersAndPassesAnonymouslyWithout401() {
        when(jwtUtil.isTokenValid("expired-jwt")).thenReturn(false);

        MockServerHttpRequest request = MockServerHttpRequest
                .get("/api/v1/storage-service/shares/tok_123")
                .header(HttpHeaders.AUTHORIZATION, "Bearer expired-jwt")
                .header("X-User-Id", "spoofed-id")
                .build();
        MockServerWebExchange exchange = MockServerWebExchange.from(request);

        filter.filter(exchange, chain).block();

        ArgumentCaptor<ServerWebExchange> captor = ArgumentCaptor.forClass(ServerWebExchange.class);
        verify(chain).filter(captor.capture());
        HttpHeaders forwarded = captor.getValue().getRequest().getHeaders();
        assertNull(forwarded.getFirst("X-User-Id"));
        assertNull(forwarded.getFirst("X-User-Roles"));
        assertNull(forwarded.getFirst(HttpHeaders.AUTHORIZATION));
        verifyNoInteractions(apiGatewayClient);
    }

    @Test
    void filter_OptionsRequest_PassesThroughDirectly() {
        MockServerHttpRequest request = MockServerHttpRequest
                .options("/api/v1/storage-service/shares/tok_123")
                .build();
        MockServerWebExchange exchange = MockServerWebExchange.from(request);

        filter.filter(exchange, chain).block();

        verify(chain).filter(exchange);
        verifyNoInteractions(jwtUtil, apiGatewayClient);
    }
}
