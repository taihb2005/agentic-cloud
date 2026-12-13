package vn.edu.hust.kat.storageservice.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import vn.edu.hust.kat.common.api.response.ApiResponse;
import vn.edu.hust.kat.common.i18n.I18nMessages;
import vn.edu.hust.kat.storageservice.dto.internal.PublicZipDownloadScope;
import vn.edu.hust.kat.storageservice.dto.internal.ZipDownloadPlan;
import vn.edu.hust.kat.storageservice.dto.request.CreateFolderRequest;
import vn.edu.hust.kat.storageservice.dto.request.PublicDownloadRequest;
import vn.edu.hust.kat.storageservice.dto.request.PublicDownloadZipRequest;
import vn.edu.hust.kat.storageservice.dto.request.UploadUrlRequest;
import vn.edu.hust.kat.storageservice.dto.response.*;
import vn.edu.hust.kat.storageservice.entity.FsUser;
import vn.edu.hust.kat.storageservice.service.FolderDownloadService;
import vn.edu.hust.kat.storageservice.service.FsPublicShareService;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping({"/storage-service/shares", "/storage-service/shares/public"})
@RequiredArgsConstructor
@Slf4j
@Tag(name = "Share Link Access API", description = "Các API truy cập, duyệt, tải và chỉnh sửa qua liên kết chia sẻ (PUBLIC_LINK và USER_GROUP)")
public class FsPublicShareController {

    private final FsPublicShareService fsPublicShareService;
    private final FolderDownloadService folderDownloadService;

    @GetMapping("/{shareToken}")
    public ResponseEntity<ApiResponse<PublicShareInfoResponse>> getPublicShareInfo(
            @AuthenticationPrincipal FsUser user,
            @RequestHeader(name = "X-User-Id", required = false) UUID headerUserId,
            @Parameter(description = "Token định danh của liên kết chia sẻ")
            @PathVariable("shareToken") String shareToken
    ) {
        UUID callerUserId = resolveUserId(user, headerUserId);
        log.info("Xem thông tin liên kết chia sẻ: shareToken={}, callerUserId={}", shareToken, callerUserId);
        PublicShareInfoResponse response = fsPublicShareService.getPublicShareInfo(shareToken, callerUserId);
        return ResponseEntity.ok(ApiResponse.success(response));
    }

    @GetMapping("/{shareToken}/nodes")
    public ResponseEntity<ApiResponse<PagedResponse<NodeResponse>>> getChildNodes(
            @AuthenticationPrincipal FsUser user,
            @RequestHeader(name = "X-User-Id", required = false) UUID headerUserId,
            @Parameter(description = "Token định danh của liên kết chia sẻ")
            @PathVariable("shareToken") String shareToken,

            @Parameter(description = "ID của thư mục cha (null/bỏ trống để lấy thư mục gốc)")
            @RequestParam(value = "parent_id", required = false) String parentId,

            @Parameter(description = "Bộ lọc loại node (FILE hoặc FOLDER)")
            @RequestParam(value = "node_type", required = false) String nodeType,

            @Parameter(description = "Bộ lọc tên thư mục hoặc file trong thư mục hiện tại")
            @RequestParam(value = "name", required = false) String name,

            @Parameter(description = "Bộ lọc loại file")
            @RequestParam(value = "mime_type", required = false) String mimeType,

            @Parameter(description = "Trang hiện tại (bắt đầu từ 0)")
            @RequestParam(value = "page", defaultValue = "0") int page,

            @Parameter(description = "Số lượng bản ghi mỗi trang")
            @RequestParam(value = "size", defaultValue = "20") int size,

            @Parameter(description = "Tiêu chí sắp xếp, ví dụ: name,asc")
            @RequestParam(value = "sort", defaultValue = "name,asc") List<String> sorts
    ) {
        UUID callerUserId = resolveUserId(user, headerUserId);
        log.info("Duyệt thư mục con qua liên kết chia sẻ: shareToken={}, callerUserId={}, parentId={}, page={}, size={}",
                shareToken, callerUserId, parentId, page, size);
        PagedResponse<NodeResponse> response = fsPublicShareService.getChildNodes(
                shareToken,
                callerUserId,
                parentId,
                nodeType,
                name,
                mimeType,
                page,
                size,
                sorts);
        return ResponseEntity.ok(ApiResponse.success(response));
    }

    @PostMapping("/{shareToken}/download")
    @Operation(summary = "Tải tệp tin qua liên kết chia sẻ bằng Presigned GET URL")
    public ResponseEntity<ApiResponse<PresignedDownloadResponse>> downloadFile(
            @AuthenticationPrincipal FsUser user,
            @RequestHeader(name = "X-User-Id", required = false) UUID headerUserId,
            @Parameter(description = "Token định danh của liên kết chia sẻ")
            @PathVariable("shareToken") String shareToken,

            @RequestBody(required = false) PublicDownloadRequest request
    ) {
        UUID callerUserId = resolveUserId(user, headerUserId);
        log.info("Yêu cầu cấp presigned URL download qua liên kết chia sẻ: shareToken={}, callerUserId={}, nodeId={}",
                shareToken, callerUserId, request != null ? request.getNodeId() : null);
        PresignedDownloadResponse response = fsPublicShareService.downloadFile(shareToken, callerUserId, request);
        return ResponseEntity.ok(ApiResponse.success(response));
    }

    @GetMapping(value = "/{shareToken}/download-folder", produces = "application/zip")
    @Operation(summary = "Tải xuống thư mục chia sẻ (hoặc thư mục con) dưới dạng ZIP (Streaming)")
    public ResponseEntity<StreamingResponseBody> downloadPublicFolder(
            @AuthenticationPrincipal FsUser user,
            @RequestHeader(name = "X-User-Id", required = false) UUID headerUserId,
            @Parameter(description = "Token định danh của liên kết chia sẻ")
            @PathVariable("shareToken") String shareToken,

            @Parameter(description = "ID thư mục con cần tải (bỏ trống để tải thư mục gốc được chia sẻ)")
            @RequestParam(value = "node_id", required = false) Long nodeId
    ) {
        UUID callerUserId = resolveUserId(user, headerUserId);
        log.info("Yêu cầu tải thư mục ZIP qua liên kết chia sẻ: shareToken={}, callerUserId={}, nodeId={}",
                shareToken, callerUserId, nodeId);
        PublicZipDownloadScope scope = fsPublicShareService.resolvePublicDownloadFolder(shareToken, callerUserId, nodeId);
        ZipDownloadPlan plan = folderDownloadService.preparePublicZipDownload(scope);
        return folderDownloadService.createZipResponse(plan);
    }

    @PostMapping(value = "/{shareToken}/download-zip", produces = "application/zip")
    @Operation(summary = "Tải xuống nhiều tệp/thư mục trong phạm vi liên kết chia sẻ dưới dạng ZIP (Streaming)")
    public ResponseEntity<StreamingResponseBody> downloadPublicZip(
            @AuthenticationPrincipal FsUser user,
            @RequestHeader(name = "X-User-Id", required = false) UUID headerUserId,
            @Parameter(description = "Token định danh của liên kết chia sẻ")
            @PathVariable("shareToken") String shareToken,

            @Valid @RequestBody(required = false) PublicDownloadZipRequest request
    ) {
        UUID callerUserId = resolveUserId(user, headerUserId);
        log.info("Yêu cầu tải ZIP nhiều mục qua liên kết chia sẻ: shareToken={}, callerUserId={}, count={}",
                shareToken, callerUserId, request != null && request.getNodeIds() != null ? request.getNodeIds().size() : 0);
        PublicZipDownloadScope scope = fsPublicShareService.resolvePublicDownloadZip(shareToken, callerUserId, request);
        ZipDownloadPlan plan = folderDownloadService.preparePublicZipDownload(scope);
        return folderDownloadService.createZipResponse(plan);
    }

    @PostMapping("/{shareToken}/nodes/folders")
    @Operation(summary = "Tạo folder con trong shared folder (chỉ khi có quyền EDIT hoặc là chủ sở hữu)")
    public ResponseEntity<ApiResponse<NodeResponse>> createFolder(
            @AuthenticationPrincipal FsUser user,
            @RequestHeader(name = "X-User-Id", required = false) UUID headerUserId,
            @Parameter(description = "Token định danh của liên kết chia sẻ")
            @PathVariable("shareToken") String shareToken,

            @Valid @RequestBody CreateFolderRequest request
    ) {
        UUID callerUserId = resolveUserId(user, headerUserId);
        log.info("Tạo folder con trong shared folder: shareToken={}, callerUserId={}, name={}, parentId={}",
                shareToken, callerUserId, request.getName(), request.getParentId());
        NodeResponse response = fsPublicShareService.createFolder(shareToken, callerUserId, request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success(I18nMessages.msg("storage.folder.create_success"), response, HttpStatus.CREATED));
    }

    @PostMapping("/{shareToken}/files/upload-urls")
    @Operation(summary = "Xin URL upload tệp mới vào shared folder (chỉ khi có quyền EDIT hoặc là chủ sở hữu)")
    public ResponseEntity<ApiResponse<UploadUrlsResponse>> getUploadUrls(
            @AuthenticationPrincipal FsUser user,
            @RequestHeader(name = "X-User-Id", required = false) UUID headerUserId,
            @Parameter(description = "Token định danh của liên kết chia sẻ")
            @PathVariable("shareToken") String shareToken,

            @Valid @RequestBody UploadUrlRequest request
    ) {
        UUID callerUserId = resolveUserId(user, headerUserId);
        log.info("Xin upload URLs trong shared folder: shareToken={}, callerUserId={}, số file={}",
                shareToken, callerUserId, request.getFiles() != null ? request.getFiles().size() : 0);
        UploadUrlsResponse response = fsPublicShareService.getUploadUrls(shareToken, callerUserId, request);
        return ResponseEntity.ok(ApiResponse.success(I18nMessages.msg("storage.common.success"), response));
    }

    private UUID resolveUserId(FsUser user, UUID headerUserId) {
        if (user != null && user.getId() != null) {
            return user.getId();
        }
        return headerUserId;
    }
}
