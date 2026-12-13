package vn.edu.hust.kat.apigateway.filter;

import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.SpanContext;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.slf4j.spi.LoggingEventBuilder;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.support.ServerWebExchangeUtils;
import org.springframework.core.Ordered;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.http.server.reactive.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;
import vn.edu.hust.kat.common.logging.EcsLogFields;

import java.net.InetSocketAddress;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Global WebFlux filter that synchronizes correlation headers ({@code X-Request-Id}, {@code X-Trace-Id})
 * with the active OpenTelemetry trace context and emits a structured ECS gateway routing log per request.
 */
@Component
public class GatewayEcsLoggingGlobalFilter implements GlobalFilter, Ordered {

    private static final Logger log = LoggerFactory.getLogger(GatewayEcsLoggingGlobalFilter.class);
    private static final Pattern HEX_32 = Pattern.compile("^[0-9a-fA-F]{32}$");
    private static final String HEADER_TRACEPARENT = "traceparent";
    private static final String ECS_SPAN_ID = "span.id";

    @Override
    public int getOrder() {
        return Ordered.HIGHEST_PRECEDENCE;
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        long startNanos = System.nanoTime();
        ServerHttpRequest request = exchange.getRequest();

        SpanContext spanContext = Span.current().getSpanContext();
        String requestId = resolveRequestId(request);
        String traceId = resolveTraceId(request, spanContext);
        String spanId = spanContext.isValid() ? spanContext.getSpanId() : null;
        String clientIp = extractClientIp(request);

        ServerHttpRequest mutatedRequest = request.mutate()
                .headers(headers -> {
                    headers.set(EcsLogFields.HEADER_REQUEST_ID, requestId);
                    headers.set(EcsLogFields.HEADER_TRACE_ID, traceId);
                })
                .build();

        ServerHttpResponse response = exchange.getResponse();
        response.getHeaders().set(EcsLogFields.HEADER_REQUEST_ID, requestId);
        response.getHeaders().set(EcsLogFields.HEADER_TRACE_ID, traceId);

        ServerWebExchange mutatedExchange = exchange.mutate().request(mutatedRequest).build();
        return chain.filter(mutatedExchange)
                .doFinally(signalType -> emitGatewayLog(
                        mutatedExchange, requestId, traceId, spanId, clientIp, startNanos
                ));
    }

    private void emitGatewayLog(
            ServerWebExchange exchange,
            String requestId,
            String traceId,
            String spanId,
            String clientIp,
            long startNanos
    ) {
        String path = exchange.getRequest().getPath().value();
        if (path.startsWith("/actuator/health") || path.startsWith("/swagger-ui") || path.startsWith("/v3/api-docs")) {
            return;
        }

        long durationMs = (System.nanoTime() - startNanos) / 1_000_000L;
        HttpStatusCode statusCode = Objects.requireNonNullElse(exchange.getResponse().getStatusCode(), HttpStatus.OK);
        int httpStatus = statusCode.value();

        int apiCode = exchange.getAttribute(EcsLogFields.APP_API_CODE) instanceof Integer c ? c : httpStatus;
        boolean apiSuccess = exchange.getAttribute(EcsLogFields.APP_API_SUCCESS) instanceof Boolean b ? b : apiCode < 400;
        String outcome = (apiSuccess && apiCode < 400 && httpStatus < 400) ? "success" : "failure";

        Route route = exchange.getAttribute(ServerWebExchangeUtils.GATEWAY_ROUTE_ATTR);
        String routeId = route != null ? route.getId() : "unmatched";
        String targetUri = route != null ? route.getUri().toString() : "none";

        Map<String, String> previousMdc = MDC.getCopyOfContextMap();
        try {
            if (!Span.current().getSpanContext().isValid()) {
                MDC.put(EcsLogFields.TRACE_ID, traceId);
                if (StringUtils.hasText(spanId)) {
                    MDC.put(ECS_SPAN_ID, spanId);
                }
            }

            MDC.put(EcsLogFields.HTTP_REQUEST_ID, requestId);
            MDC.put(EcsLogFields.HTTP_REQUEST_METHOD, exchange.getRequest().getMethod().name());
            MDC.put(EcsLogFields.URL_PATH, path);
            if (StringUtils.hasText(clientIp)) {
                MDC.put(EcsLogFields.CLIENT_IP, clientIp);
            }
            if (exchange.getAttribute(EcsLogFields.USER_ID) instanceof String userId && !userId.isBlank()) {
                MDC.put(EcsLogFields.USER_ID, userId);
            }

            LoggingEventBuilder event;
            if (apiCode >= 500 || httpStatus >= 500) {
                event = log.atError();
            } else if (apiCode >= 400 || httpStatus >= 400) {
                event = log.atWarn();
            } else {
                event = log.atInfo();
            }

            event.addKeyValue(EcsLogFields.EVENT_CATEGORY, "web")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "gateway.request.route")
                    .addKeyValue(EcsLogFields.EVENT_OUTCOME, outcome)
                    .addKeyValue(EcsLogFields.EVENT_DURATION_MS, durationMs)
                    .addKeyValue(EcsLogFields.HTTP_RESPONSE_STATUS_CODE, httpStatus)
                    .addKeyValue(EcsLogFields.APP_API_CODE, apiCode)
                    .addKeyValue(EcsLogFields.APP_API_SUCCESS, apiSuccess)
                    .addKeyValue(EcsLogFields.GATEWAY_ROUTE_ID, routeId)
                    .addKeyValue(EcsLogFields.GATEWAY_TARGET_URI, targetUri);

            String userAgent = exchange.getRequest().getHeaders().getFirst("User-Agent");
            if (StringUtils.hasText(userAgent)) {
                event.addKeyValue(EcsLogFields.USER_AGENT, userAgent);
            }

            event.log("Gateway routed {} {} via route={} status={} in {}ms",
                    exchange.getRequest().getMethod(), path, routeId, apiCode, durationMs);
        } finally {
            if (previousMdc == null) {
                MDC.clear();
            } else {
                MDC.setContextMap(previousMdc);
            }
        }
    }

    private static String resolveRequestId(ServerHttpRequest request) {
        String existing = request.getHeaders().getFirst(EcsLogFields.HEADER_REQUEST_ID);
        return StringUtils.hasText(existing) ? existing.trim() : UUID.randomUUID().toString();
    }

    private static String resolveTraceId(ServerHttpRequest request, SpanContext spanContext) {
        if (spanContext.isValid()) {
            return spanContext.getTraceId();
        }

        HttpHeaders headers = request.getHeaders();
        String customTraceId = headers.getFirst(EcsLogFields.HEADER_TRACE_ID);
        if (StringUtils.hasText(customTraceId) && HEX_32.matcher(customTraceId.trim()).matches()) {
            return customTraceId.trim().toLowerCase();
        }

        String traceparent = headers.getFirst(HEADER_TRACEPARENT);
        if (StringUtils.hasText(traceparent)) {
            String[] parts = traceparent.trim().split("-");
            if (parts.length >= 2 && HEX_32.matcher(parts[1]).matches()) {
                return parts[1].toLowerCase();
            }
        }

        return UUID.randomUUID().toString().replace("-", "");
    }

    private static String extractClientIp(ServerHttpRequest request) {
        String xForwardedFor = request.getHeaders().getFirst("X-Forwarded-For");
        if (StringUtils.hasText(xForwardedFor)) {
            String firstIp = xForwardedFor.split(",")[0].trim();
            if (StringUtils.hasText(firstIp)) {
                return firstIp;
            }
        }
        InetSocketAddress remote = request.getRemoteAddress();
        return remote != null ? remote.getHostString() : null;
    }
}