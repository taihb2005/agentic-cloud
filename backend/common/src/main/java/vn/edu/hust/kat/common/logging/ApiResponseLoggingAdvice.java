package vn.edu.hust.kat.common.logging;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.lang.NonNull;
import org.springframework.lang.Nullable;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;
import vn.edu.hust.kat.common.api.response.ApiResponse;

/**
 * Captures business {@link ApiResponse#getCode()} and {@link ApiResponse#isSuccess()} onto request
 * attributes so {@link ServletEcsLoggingFilter} records true business outcome even when HTTP status is 200 OK.
 */
@RestControllerAdvice
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class ApiResponseLoggingAdvice implements ResponseBodyAdvice<Object> {

    public static final String ATTR_API_CODE = ApiResponseLoggingAdvice.class.getName() + ".apiCode";
    public static final String ATTR_API_SUCCESS = ApiResponseLoggingAdvice.class.getName() + ".apiSuccess";

    @Override
    public boolean supports(
            @NonNull MethodParameter returnType,
            @NonNull Class<? extends HttpMessageConverter<?>> converterType
    ) {
        return true;
    }

    @Override
    @Nullable
    public Object beforeBodyWrite(
            @Nullable Object body,
            @NonNull MethodParameter returnType,
            @NonNull MediaType selectedContentType,
            @NonNull Class<? extends HttpMessageConverter<?>> selectedConverterType,
            @NonNull ServerHttpRequest request,
            @NonNull ServerHttpResponse response
    ) {
        if (body instanceof ApiResponse<?> apiResponse
                && request instanceof ServletServerHttpRequest servletServerRequest) {
            HttpServletRequest servletRequest = servletServerRequest.getServletRequest();
            if (apiResponse.getCode() != null) {
                servletRequest.setAttribute(ATTR_API_CODE, apiResponse.getCode());
            }
            servletRequest.setAttribute(ATTR_API_SUCCESS, apiResponse.isSuccess());
        }
        return body;
    }
}
