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
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.exception.ResourceNotFoundException;
import vn.edu.hust.kat.common.api.response.ApiResponse;
import vn.edu.hust.kat.storageservice.controller.FolderDownloadController;

import java.util.HashMap;
import java.util.Map;

/**
 * Xử lý ngoại lệ riêng cho các endpoint trả về binary streaming ZIP ({@link FolderDownloadController}).
 * Trả về HTTP status code thực tế (4xx/5xx) dạng JSON thay vì HTTP 200 OK để client/browser
 * không lưu nhầm body lỗi JSON thành tệp .zip bị hỏng.
 */
@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(assignableTypes = FolderDownloadController.class)
@Slf4j
public class DownloadExceptionHandler {

    @ExceptionHandler(BadRequestException.class)
    public ResponseEntity<ApiResponse<Void>> handleBadRequest(BadRequestException ex, HttpServletResponse response) {
        return buildErrorResponse(HttpStatus.BAD_REQUEST, ex.getMessage(), response);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiResponse<Void>> handleValidation(
            MethodArgumentNotValidException ex,
            HttpServletResponse response
    ) {
        Map<String, String> errors = new HashMap<>();
        ex.getBindingResult().getFieldErrors().forEach(err -> errors.put(err.getField(), err.getDefaultMessage()));
        String msg = errors.isEmpty() ? "Dữ liệu yêu cầu không hợp lệ" : "Sai định dạng: " + errors;
        return buildErrorResponse(HttpStatus.BAD_REQUEST, msg, response);
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ApiResponse<Void>> handleTypeMismatch(
            MethodArgumentTypeMismatchException ex,
            HttpServletResponse response
    ) {
        return buildErrorResponse(HttpStatus.BAD_REQUEST, "Sai định dạng tham số: " + ex.getName(), response);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ApiResponse<Void>> handleAccessDenied(
            AccessDeniedException ex,
            HttpServletResponse response
    ) {
        return buildErrorResponse(HttpStatus.FORBIDDEN, ex.getMessage(), response);
    }

    @ExceptionHandler(ResourceNotFoundException.class)
    public ResponseEntity<ApiResponse<Void>> handleNotFound(
            ResourceNotFoundException ex,
            HttpServletResponse response
    ) {
        return buildErrorResponse(HttpStatus.NOT_FOUND, ex.getMessage(), response);
    }

    @ExceptionHandler(ZipDownloadLimitExceededException.class)
    public ResponseEntity<ApiResponse<Void>> handleLimitExceeded(
            ZipDownloadLimitExceededException ex,
            HttpServletResponse response
    ) {
        return buildErrorResponse(HttpStatus.valueOf(413), ex.getMessage(), response);
    }

    @ExceptionHandler(TooManyConcurrentDownloadsException.class)
    public ResponseEntity<ApiResponse<Void>> handleTooManyConcurrent(
            TooManyConcurrentDownloadsException ex,
            HttpServletResponse response
    ) {
        return buildErrorResponse(HttpStatus.TOO_MANY_REQUESTS, ex.getMessage(), response);
    }

    @ExceptionHandler(AsyncRequestNotUsableException.class)
    public ResponseEntity<Void> handleClientAbort(AsyncRequestNotUsableException ex) {
        log.debug("Client đã đóng kết nối trong quá trình stream ZIP: {}", ex.getMessage());
        return null;
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Void>> handleGeneral(Exception ex, HttpServletResponse response) {
        log.error("Lỗi khi xử lý tải xuống ZIP: {}", ex.getMessage(), ex);
        return buildErrorResponse(HttpStatus.INTERNAL_SERVER_ERROR, "Không thể tạo tệp nén tải xuống. Vui lòng thử lại sau.", response);
    }

    private ResponseEntity<ApiResponse<Void>> buildErrorResponse(
            HttpStatus status,
            String message,
            HttpServletResponse response
    ) {
        if (response != null && response.isCommitted()) {
            log.warn("Response đã commit trước khi xử lý lỗi HTTP {}: {}", status.value(), message);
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
