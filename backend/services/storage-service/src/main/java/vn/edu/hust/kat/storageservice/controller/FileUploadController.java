package vn.edu.hust.kat.storageservice.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.response.ApiResponse;
import vn.edu.hust.kat.common.i18n.I18nMessages;
import vn.edu.hust.kat.storageservice.dto.request.AbortMultipartUploadRequest;
import vn.edu.hust.kat.storageservice.dto.request.CompleteMultipartUploadRequest;
import vn.edu.hust.kat.storageservice.dto.request.RefreshPartUrlsRequest;
import vn.edu.hust.kat.storageservice.dto.request.UploadUrlRequest;
import vn.edu.hust.kat.storageservice.dto.response.NodeResponse;
import vn.edu.hust.kat.storageservice.dto.response.RefreshPartUrlsResponse;
import vn.edu.hust.kat.storageservice.dto.response.UploadUrlsResponse;
import vn.edu.hust.kat.storageservice.entity.FsUser;
import vn.edu.hust.kat.storageservice.service.FileUploadService;

import java.util.UUID;

@RestController
@RequestMapping({"/storage-service/files", "/files"})
@RequiredArgsConstructor
@Slf4j
@Tag(name = "File Upload API", description = "Các API yêu cầu cấp presigned URL và quản lý upload file")
public class FileUploadController {

    private final FileUploadService fileUploadService;

    @PostMapping("/upload-urls")
    @Operation(summary = "Yêu cầu cấp Presigned URL để tải file lên MinIO")
    public ResponseEntity<ApiResponse<UploadUrlsResponse>> getUploadUrls(
            @AuthenticationPrincipal FsUser user,
            @Valid @RequestBody UploadUrlRequest request
    ) {
        UUID userId = (user != null) ? user.getId() : null;
        if (userId == null) {
            throw new BadRequestException("storage.error.invalid_user_id");
        }

        log.info("Nhận yêu cầu cấp presigned upload URLs cho userId={}, số file={}",
                userId, request.getFiles() != null ? request.getFiles().size() : 0);

        UploadUrlsResponse response = fileUploadService.getUploadUrls(userId, request);

        return ResponseEntity.ok()
                .body(ApiResponse.success(I18nMessages.msg("storage.common.success"), response));
    }

    @PostMapping("/multipart/part-urls")
    @Operation(summary = "Cấp lại Presigned URL cho các phần còn thiếu khi resume tải lên phân mảnh")
    public ResponseEntity<ApiResponse<RefreshPartUrlsResponse>> refreshPartUrls(
            @AuthenticationPrincipal FsUser user,
            @Valid @RequestBody RefreshPartUrlsRequest request
    ) {
        UUID userId = (user != null) ? user.getId() : null;
        if (userId == null) {
            throw new BadRequestException("storage.error.invalid_user_id");
        }

        RefreshPartUrlsResponse response = fileUploadService.refreshPartUrls(userId, request);
        return ResponseEntity.ok(ApiResponse.success(I18nMessages.msg("storage.common.success"), response));
    }

    @PostMapping("/multipart/complete")
    @Operation(summary = "Hoàn tất ghép mảnh Multipart Upload trên MinIO")
    public ResponseEntity<ApiResponse<NodeResponse>> completeMultipartUpload(
            @AuthenticationPrincipal FsUser user,
            @Valid @RequestBody CompleteMultipartUploadRequest request
    ) {
        UUID userId = (user != null) ? user.getId() : null;
        if (userId == null) {
            throw new BadRequestException("storage.error.invalid_user_id");
        }

        NodeResponse response = fileUploadService.completeMultipartUpload(userId, request);
        return ResponseEntity.ok(ApiResponse.success(I18nMessages.msg("storage.upload.complete_success"), response));
    }

    @PostMapping("/multipart/abort")
    @Operation(summary = "Hủy phiên Multipart Upload và dọn dẹp node tạm")
    public ResponseEntity<ApiResponse<Void>> abortMultipartUpload(
            @AuthenticationPrincipal FsUser user,
            @Valid @RequestBody AbortMultipartUploadRequest request
    ) {
        UUID userId = (user != null) ? user.getId() : null;
        if (userId == null) {
            throw new BadRequestException("storage.error.invalid_user_id");
        }

        fileUploadService.abortMultipartUpload(userId, request);
        return ResponseEntity.ok(ApiResponse.success(I18nMessages.msg("storage.upload.abort_success"), null));
    }
}
