package vn.edu.hust.kat.apigateway.exception;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.json.JsonMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.webflux.error.ErrorWebExceptionHandler;
import org.springframework.core.annotation.Order;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.server.reactive.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;
import vn.edu.hust.kat.apigateway.config.GatewayI18nConfig;
import vn.edu.hust.kat.common.api.response.ApiResponse;
import vn.edu.hust.kat.common.i18n.I18nMessages;
import vn.edu.hust.kat.common.logging.EcsLogFields;

import java.util.Locale;

// Handler global exception from api gateway
@Component
@RequiredArgsConstructor
@Slf4j
@Order(-1)
public class GlobalExceptionHandler implements ErrorWebExceptionHandler {

    private final JsonMapper jsonMapper;

    @Override
    public Mono<Void> handle(
            ServerWebExchange exchange,
            Throwable exception
    ) {
        ServerHttpResponse response = exchange.getResponse();

        if (response.isCommitted()) {
            log.error("Unhandled gateway exception after response commit", exception);
            return Mono.error(exception);
        }

        Locale locale = GatewayI18nConfig.resolveLocale(exchange);
        HttpStatus statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
        String message = I18nMessages.msg(locale, "gateway.error.internal");

        if (exception instanceof ResponseStatusException responseStatusException) {
            statusCode = HttpStatus.valueOf(responseStatusException.getStatusCode().value());
            message = resolveResponseStatusMessage(locale, statusCode, responseStatusException);
        }

        exchange.getAttributes().put(EcsLogFields.APP_API_CODE, statusCode.value());
        exchange.getAttributes().put(EcsLogFields.APP_API_SUCCESS, false);

        log.atError()
                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "web")
                .addKeyValue(EcsLogFields.EVENT_ACTION, "gateway.request.error")
                .addKeyValue(EcsLogFields.EVENT_OUTCOME, "failure")
                .addKeyValue(EcsLogFields.APP_API_CODE, statusCode.value())
                .addKeyValue(EcsLogFields.APP_API_SUCCESS, false)
                .setCause(exception)
                .log("Gateway request failed with apiCode={} for path={}",
                        statusCode.value(), exchange.getRequest().getURI().getPath());

        ApiResponse<String> error = ApiResponse.error(message, statusCode);

        response.setStatusCode(HttpStatus.OK);
        response.getHeaders()
                .setContentType(MediaType.APPLICATION_JSON);

        try {
            byte[] bytes = jsonMapper.writeValueAsBytes(error);

            DataBuffer buffer = response.bufferFactory()
                    .wrap(bytes);

            return response.writeWith(
                    Mono.just(buffer)
            );

        } catch (JsonProcessingException e) {
            return Mono.error(e);
        }
    }

    private String resolveResponseStatusMessage(
            Locale locale,
            HttpStatus statusCode,
            ResponseStatusException exception
    ) {
        String reason = exception.getReason();
        if (reason == null || reason.isBlank()) {
            if (statusCode == HttpStatus.UNAUTHORIZED) {
                return I18nMessages.msg(locale, "gateway.error.unauthorized");
            }
            if (statusCode == HttpStatus.TOO_MANY_REQUESTS) {
                return I18nMessages.msg(locale, "gateway.error.too_many_requests");
            }
            return exception.getMessage();
        }
        if (statusCode == HttpStatus.UNAUTHORIZED && HttpStatus.UNAUTHORIZED.getReasonPhrase().equalsIgnoreCase(reason)) {
            return I18nMessages.msg(locale, "gateway.error.unauthorized");
        }
        if (statusCode == HttpStatus.TOO_MANY_REQUESTS && HttpStatus.TOO_MANY_REQUESTS.getReasonPhrase().equalsIgnoreCase(reason)) {
            return I18nMessages.msg(locale, "gateway.error.too_many_requests");
        }
        return I18nMessages.msg(locale, reason);
    }
}
