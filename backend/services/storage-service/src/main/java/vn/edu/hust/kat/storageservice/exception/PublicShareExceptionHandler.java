package vn.edu.hust.kat.storageservice.exception;

import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.exception.ResourceNotFoundException;
import vn.edu.hust.kat.common.api.response.ApiResponse;
import vn.edu.hust.kat.common.i18n.I18nMessages;
import vn.edu.hust.kat.storageservice.controller.FsPublicShareController;

import java.util.HashMap;
import java.util.Map;

@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(assignableTypes = FsPublicShareController.class)
@Slf4j
public class PublicShareExceptionHandler {

    @ExceptionHandler(ShareNotFoundException.class)
    public ResponseEntity<ApiResponse<Void>> handleShareNotFound(ShareNotFoundException ex, HttpServletResponse response) {
        log.warn("Share not found: {}", ex.getMessage());
        return buildErrorResponse(HttpStatus.NOT_FOUND, I18nMessages.msg(ex.getMessage()), response);
    }

    @ExceptionHandler(ShareExpiredException.class)
    public ResponseEntity<ApiResponse<Void>> handleShareExpired(ShareExpiredException ex, HttpServletResponse response) {
        log.warn("Share expired: {}", ex.getMessage());
        return buildErrorResponse(HttpStatus.GONE, I18nMessages.msg(ex.getMessage()), response);
    }

    @ExceptionHandler(ShareAuthenticationRequiredException.class)
    public ResponseEntity<ApiResponse<Void>> handleShareAuthenticationRequired(ShareAuthenticationRequiredException ex, HttpServletResponse response) {
        log.warn("Share authentication required: {}", ex.getMessage());
        return buildErrorResponse(HttpStatus.UNAUTHORIZED, I18nMessages.msg(ex.getMessage()), response);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ApiResponse<Void>> handleAccessDenied(AccessDeniedException ex, HttpServletResponse response) {
        log.warn("Access denied: {}", ex.getMessage());
        return buildErrorResponse(HttpStatus.FORBIDDEN, I18nMessages.msg(ex.getMessage()), response);
    }

    @ExceptionHandler(BadRequestException.class)
    public ResponseEntity<ApiResponse<Void>> handleBadRequest(BadRequestException ex, HttpServletResponse response) {
        log.warn("Bad request: {}", ex.getMessage());
        return buildErrorResponse(HttpStatus.BAD_REQUEST, ex.resolveLocalizedMessage(), response);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiResponse<Void>> handleValidation(MethodArgumentNotValidException ex, HttpServletResponse response) {
        Map<String, String> errors = new HashMap<>();
        ex.getBindingResult().getFieldErrors().forEach(err -> errors.put(err.getField(), err.getDefaultMessage()));
        String msg = errors.isEmpty()
                ? I18nMessages.msg("storage.error.invalid_request_body")
                : I18nMessages.msg("error.validation_prefix", errors);
        return buildErrorResponse(HttpStatus.BAD_REQUEST, msg, response);
    }

    @ExceptionHandler(ResourceNotFoundException.class)
    public ResponseEntity<ApiResponse<Void>> handleResourceNotFound(ResourceNotFoundException ex, HttpServletResponse response) {
        log.warn("Resource not found: {}", ex.getMessage());
        return buildErrorResponse(HttpStatus.NOT_FOUND, ex.resolveLocalizedMessage(), response);
    }

    @ExceptionHandler(ZipDownloadLimitExceededException.class)
    public ResponseEntity<ApiResponse<Void>> handleLimitExceeded(ZipDownloadLimitExceededException ex, HttpServletResponse response) {
        log.warn("Public ZIP limit exceeded: {}", ex.getMessage());
        return buildErrorResponse(HttpStatus.valueOf(413), I18nMessages.msg(ex.getMessage()), response);
    }

    @ExceptionHandler(TooManyConcurrentDownloadsException.class)
    public ResponseEntity<ApiResponse<Void>> handleTooManyConcurrent(TooManyConcurrentDownloadsException ex, HttpServletResponse response) {
        log.warn("Public ZIP too many concurrent downloads: {}", ex.getMessage());
        return buildErrorResponse(HttpStatus.TOO_MANY_REQUESTS, I18nMessages.msg(ex.getMessage()), response);
    }

    @ExceptionHandler(AsyncRequestNotUsableException.class)
    public ResponseEntity<Void> handleClientAbort(AsyncRequestNotUsableException ex) {
        log.debug("Client đã đóng kết nối khi tải ZIP công khai: {}", ex.getMessage());
        return null;
    }

    private ResponseEntity<ApiResponse<Void>> buildErrorResponse(
            HttpStatus status,
            String message,
            HttpServletResponse response
    ) {
        if (response != null && response.isCommitted()) {
            log.warn("Response đã commit trước khi xử lý lỗi public share HTTP {}: {}", status.value(), message);
            return null;
        }
        ApiResponse<Void> body = ApiResponse.<Void>builder()
                .success(false)
                .message(message)
                .error(message)
                .code(status.value())
                .build();
        return ResponseEntity.status(status)
                .contentType(MediaType.APPLICATION_JSON)
                .body(body);
    }
}
