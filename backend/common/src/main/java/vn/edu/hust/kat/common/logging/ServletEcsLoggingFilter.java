package vn.edu.hust.kat.common.logging;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.slf4j.spi.LoggingEventBuilder;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.lang.NonNull;
import org.springframework.web.filter.OncePerRequestFilter;
import vn.edu.hust.kat.common.i18n.LocaleSupport;

import java.io.IOException;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Populates standardized ECS correlation and actor MDC fields on every Servlet request and emits
 * a single structured HTTP completion log with {@code app.api.code}, {@code app.api.success},
 * and {@code event.duration_ms}.
 */
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class ServletEcsLoggingFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(ServletEcsLoggingFilter.class);

    @Override
    protected void doFilterInternal(
            @NonNull HttpServletRequest request,
            @NonNull HttpServletResponse response,
            @NonNull FilterChain filterChain
    ) throws ServletException, IOException {
        long startNanos = System.nanoTime();
        String path = request.getRequestURI();

        String requestId = resolveRequestId(request);
        String transactionId = generateHex(16);

        boolean managedTraceId = false;
        String traceId = MDC.get(EcsLogFields.TRACE_ID);
        if (traceId == null || traceId.isBlank()) {
            traceId = MDC.get("trace_id");
        }
        if (traceId == null || traceId.isBlank()) {
            String headerTraceId = request.getHeader(EcsLogFields.HEADER_TRACE_ID);
            traceId = (headerTraceId != null && !headerTraceId.isBlank())
                    ? headerTraceId.trim()
                    : generateHex(32);
            MDC.put(EcsLogFields.TRACE_ID, traceId);
            managedTraceId = true;
        }

        MDC.put(EcsLogFields.TRANSACTION_ID, transactionId);
        MDC.put(EcsLogFields.HTTP_REQUEST_ID, requestId);
        MDC.put(EcsLogFields.HTTP_REQUEST_METHOD, request.getMethod());
        MDC.put(EcsLogFields.URL_PATH, path);
        MDC.put(EcsLogFields.CLIENT_IP, extractClientIp(request));

        Locale locale = resolveLocale(request);
        if (locale != null) {
            MDC.put(EcsLogFields.APP_LOCALE, locale.toLanguageTag());
        }

        String userId = request.getHeader(EcsLogFields.HEADER_USER_ID);
        if (userId != null && !userId.isBlank()) {
            MDC.put(EcsLogFields.USER_ID, userId.trim());
        }

        List<String> roles = Collections.list(request.getHeaders(EcsLogFields.HEADER_USER_ROLES));
        if (!roles.isEmpty()) {
            String joinedRoles = String.join(",", roles).trim();
            if (!joinedRoles.isEmpty()) {
                MDC.put(EcsLogFields.USER_ROLES, joinedRoles);
            }
        }

        response.setHeader(EcsLogFields.HEADER_REQUEST_ID, requestId);
        response.setHeader(EcsLogFields.HEADER_TRACE_ID, traceId);

        Throwable uncaught = null;
        try {
            filterChain.doFilter(request, response);
        } catch (Throwable ex) {
            uncaught = ex;
            throw ex;
        } finally {
            try {
                if (!isExcludedFromAccessLog(path)) {
                    emitHttpCompletionLog(request, response, startNanos, uncaught);
                }
            } finally {
                MDC.remove(EcsLogFields.TRANSACTION_ID);
                MDC.remove(EcsLogFields.HTTP_REQUEST_ID);
                MDC.remove(EcsLogFields.HTTP_REQUEST_METHOD);
                MDC.remove(EcsLogFields.URL_PATH);
                MDC.remove(EcsLogFields.CLIENT_IP);
                MDC.remove(EcsLogFields.APP_LOCALE);
                MDC.remove(EcsLogFields.USER_ID);
                MDC.remove(EcsLogFields.USER_ROLES);
                if (managedTraceId) {
                    MDC.remove(EcsLogFields.TRACE_ID);
                }
            }
        }
    }

    private void emitHttpCompletionLog(
            HttpServletRequest request,
            HttpServletResponse response,
            long startNanos,
            Throwable uncaught
    ) {
        long durationMs = (System.nanoTime() - startNanos) / 1_000_000L;
        int httpStatus = uncaught != null && response.getStatus() < 400
                ? HttpServletResponse.SC_INTERNAL_SERVER_ERROR
                : response.getStatus();

        Object codeAttr = request.getAttribute(ApiResponseLoggingAdvice.ATTR_API_CODE);
        Object successAttr = request.getAttribute(ApiResponseLoggingAdvice.ATTR_API_SUCCESS);

        int apiCode = codeAttr instanceof Integer c ? c : httpStatus;
        boolean apiSuccess = successAttr instanceof Boolean b ? b : (uncaught == null && apiCode < 400);
        String outcome = (uncaught == null && apiSuccess && apiCode < 400 && httpStatus < 400) ? "success" : "failure";

        LoggingEventBuilder event;
        if (uncaught != null || apiCode >= 500 || httpStatus >= 500) {
            event = log.atError();
        } else if (apiCode >= 400 || httpStatus >= 400) {
            event = log.atWarn();
        } else {
            event = log.atInfo();
        }

        event.addKeyValue(EcsLogFields.EVENT_CATEGORY, "web")
                .addKeyValue(EcsLogFields.EVENT_ACTION, "http.request.complete")
                .addKeyValue(EcsLogFields.EVENT_OUTCOME, outcome)
                .addKeyValue(EcsLogFields.EVENT_DURATION_MS, durationMs)
                .addKeyValue(EcsLogFields.HTTP_RESPONSE_STATUS_CODE, httpStatus)
                .addKeyValue(EcsLogFields.APP_API_CODE, apiCode)
                .addKeyValue(EcsLogFields.APP_API_SUCCESS, apiSuccess);

        String userAgent = request.getHeader("User-Agent");
        if (userAgent != null && !userAgent.isBlank()) {
            event.addKeyValue(EcsLogFields.USER_AGENT, userAgent);
        }

        if (uncaught != null) {
            event.setCause(uncaught);
        }

        event.log("HTTP {} {} completed with apiCode={} in {}ms",
                request.getMethod(), request.getRequestURI(), apiCode, durationMs);
    }

    private static boolean isExcludedFromAccessLog(String path) {
        if (path == null) {
            return false;
        }
        return path.startsWith("/actuator/health")
                || path.startsWith("/swagger-ui")
                || path.startsWith("/v3/api-docs");
    }

    private static String resolveRequestId(HttpServletRequest request) {
        String requestId = request.getHeader(EcsLogFields.HEADER_REQUEST_ID);
        if (requestId != null && !requestId.isBlank()) {
            return requestId.trim();
        }
        return UUID.randomUUID().toString();
    }

    private static String extractClientIp(HttpServletRequest request) {
        String xForwardedFor = request.getHeader("X-Forwarded-For");
        if (xForwardedFor != null && !xForwardedFor.isBlank()) {
            return xForwardedFor.split(",")[0].trim();
        }
        return request.getRemoteAddr();
    }

    private static Locale resolveLocale(HttpServletRequest request) {
        return LocaleSupport.resolveLocale(
                request.getParameter("lang"),
                request.getHeader("X-Language"),
                LocaleSupport.extractFirstCountryHeader(request::getHeader),
                request.getHeader("X-Timezone"),
                request.getHeader("Accept-Language"),
                LocaleSupport.getDefaultFallbackLocale()
        );
    }

    private static String generateHex(int length) {
        String hex = UUID.randomUUID().toString().replace("-", "");
        return length >= hex.length() ? hex : hex.substring(0, length);
    }
}
