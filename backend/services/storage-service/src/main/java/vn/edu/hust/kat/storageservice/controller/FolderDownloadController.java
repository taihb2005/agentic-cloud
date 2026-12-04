package vn.edu.hust.kat.storageservice.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import vn.edu.hust.kat.storageservice.dto.internal.ZipDownloadPlan;
import vn.edu.hust.kat.storageservice.dto.request.DownloadZipRequest;
import vn.edu.hust.kat.storageservice.entity.FsUser;
import vn.edu.hust.kat.storageservice.service.FolderDownloadService;

import java.util.UUID;

@RestController
@RequiredArgsConstructor
@Slf4j
@Tag(name = "Folder & Bulk ZIP Download API", description = "Các API tải xuống thư mục và nhiều tệp/thư mục dưới dạng ZIP (Streaming)")
public class FolderDownloadController {

    private final FolderDownloadService folderDownloadService;

    @GetMapping(
            value = {"/storage-service/nodes/folders/{id}/download", "/nodes/folders/{id}/download"},
            produces = "application/zip"
    )
    @Operation(summary = "Tải xuống toàn bộ thư mục dưới dạng tệp nén ZIP (Streaming)")
    public ResponseEntity<StreamingResponseBody> downloadFolder(
            @AuthenticationPrincipal FsUser user,
            @RequestHeader(name = "X-User-Id", required = false) UUID headerUserId,
            @Parameter(description = "ID của thư mục cần tải xuống")
            @PathVariable("id") String folderId
    ) {
        UUID callerUserId = resolveUserId(user, headerUserId);
        log.info("Yêu cầu tải xuống thư mục ZIP: userId={}, folderId={}", callerUserId, folderId);

        ZipDownloadPlan plan = folderDownloadService.prepareSingleFolderDownload(callerUserId, folderId);
        return folderDownloadService.createZipResponse(plan);
    }

    @PostMapping(
            value = {"/storage-service/files/download-zip", "/files/download-zip"},
            produces = "application/zip"
    )
    @Operation(summary = "Tải xuống một hoặc nhiều tệp/thư mục dưới dạng tệp nén ZIP (Streaming)")
    public ResponseEntity<StreamingResponseBody> downloadZip(
            @AuthenticationPrincipal FsUser user,
            @RequestHeader(name = "X-User-Id", required = false) UUID headerUserId,
            @Valid @RequestBody DownloadZipRequest request
    ) {
        UUID callerUserId = resolveUserId(user, headerUserId);
        log.info("Yêu cầu tải ZIP nhiều mục: userId={}, count={}",
                callerUserId, request != null && request.getNodeIds() != null ? request.getNodeIds().size() : 0);

        ZipDownloadPlan plan = folderDownloadService.prepareMultiNodesZipDownload(callerUserId, request);
        return folderDownloadService.createZipResponse(plan);
    }

    private UUID resolveUserId(FsUser user, UUID headerUserId) {
        if (user != null && user.getId() != null) {
            return user.getId();
        }
        return headerUserId;
    }
}
