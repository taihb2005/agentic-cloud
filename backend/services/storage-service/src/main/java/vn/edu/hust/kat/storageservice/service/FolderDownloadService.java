package vn.edu.hust.kat.storageservice.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.exception.ResourceNotFoundException;
import vn.edu.hust.kat.common.logging.EcsLogFields;
import vn.edu.hust.kat.storageservice.config.FolderDownloadProperties;
import vn.edu.hust.kat.storageservice.dto.internal.PublicZipDownloadScope;
import vn.edu.hust.kat.storageservice.dto.internal.ZipDownloadPlan;
import vn.edu.hust.kat.storageservice.dto.internal.ZipEntryPlan;
import vn.edu.hust.kat.storageservice.dto.request.DownloadZipRequest;
import vn.edu.hust.kat.storageservice.entity.FsNode;
import vn.edu.hust.kat.storageservice.exception.ZipDownloadLimitExceededException;
import vn.edu.hust.kat.storageservice.repository.FsNodeRepository;
import vn.edu.hust.kat.storageservice.service.NodeReadAuthorizationService.ReadAccessResult;
import vn.edu.hust.kat.storageservice.utils.NodePathUtilities;
import vn.edu.hust.kat.storageservice.utils.ZipPathSanitizer;

import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.attribute.FileTime;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Service xử lý tải xuống thư mục và tải hàng loạt nhiều tệp/thư mục dưới dạng ZIP.
 * <p>
 * <ul>
 *     <li>Bước 1: ({@code @Transactional(readOnly = true)}): Xác thực quyền, truy vấn cây ltree một lần,
 *     kiểm tra giới hạn và dựng {@link ZipDownloadPlan} bất biến -> giải phóng DB connection ngay lập tức.</li>
 *     <li>Bước 2: (Ngoài transaction): Xin permit từ {@link ZipStreamLimiter} và stream từng object từ MinIO
 *     trực tiếp vào {@link ZipOutputStream} với bộ đệm hằng số.</li>
 * </ul>
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class FolderDownloadService {

    private static final DateTimeFormatter ARCHIVE_TS_FORMATTER = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss");
    private static final String HEADER_ZIP_FILE_COUNT = "X-Zip-File-Count";
    private static final String HEADER_ZIP_TOTAL_BYTES = "X-Zip-Total-Bytes";
    private static final String HEADER_ZIP_SKIPPED_COUNT = "X-Zip-Skipped-Count";

    private final FsNodeRepository fsNodeRepository;
    private final MinioStorageService minioStorageService;
    private final NodeReadAuthorizationService nodeReadAuthorizationService;
    private final ZipStreamLimiter zipStreamLimiter;
    private final FolderDownloadProperties properties;

    private record AuthorizedTarget(FsNode node, boolean owner) {
    }

    private record FolderRecord(Long nodeId, String dirPath, Instant lastModified) {
    }

    // =========================================================================
    // CHUẨN BỊ KẾ HOẠCH TẢI NÉN (TRANSACTION NGẮN)
    // =========================================================================

    // Chuẩn bị plan để tải folder
    @Transactional(readOnly = true)
    public ZipDownloadPlan prepareSingleFolderDownload(
            UUID callerUserId,
            String rawFolderId
    ) {
        if (callerUserId == null) {
            throw new AccessDeniedException("Người dùng chưa được xác thực");
        }
        long folderId = parseNodeId(rawFolderId);

        FsNode folder = fsNodeRepository.findById(folderId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thư mục với id " + rawFolderId));

        ReadAccessResult access = nodeReadAuthorizationService.verifyReadAccess(callerUserId, folder);

        if (!Boolean.TRUE.equals(folder.getIsFolder())) {
            throw new BadRequestException("Node id=" + rawFolderId + " không phải là thư mục");
        }
        if (folder.getNodeStatus() != null && folder.getNodeStatus() != FsNode.Status.ACTIVE) {
            throw new BadRequestException("Thư mục không ở trạng thái ACTIVE (trạng thái: " + folder.getNodeStatus() + ")");
        }

        String archiveName = ZipPathSanitizer.buildArchiveFileName(folder.getName(), "folder");
        return buildPlanForTargets(
                List.of(new AuthorizedTarget(folder, access.owner())),
                archiveName,
                callerUserId.toString()
        );
    }

    @Transactional(readOnly = true)
    public ZipDownloadPlan prepareMultiNodesZipDownload(
            UUID callerUserId,
            DownloadZipRequest request
    ) {
        if (callerUserId == null) {
            throw new AccessDeniedException("Người dùng chưa được xác thực");
        }
        if (request == null || request.getNodeIds() == null || request.getNodeIds().isEmpty()) {
            throw new BadRequestException("Danh sách node_ids không được để trống");
        }

        Set<Long> uniqueIds = new LinkedHashSet<>();
        for (String rawId : request.getNodeIds()) {
            uniqueIds.add(parseNodeId(rawId));
        }

        List<AuthorizedTarget> authorizedTargets = new ArrayList<>(uniqueIds.size());
        for (Long nodeId : uniqueIds) {
            FsNode node = fsNodeRepository.findById(nodeId)
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy node với id=" + nodeId));

            ReadAccessResult access = nodeReadAuthorizationService.verifyReadAccess(callerUserId, node);
            validateNodeActiveForZip(node);
            authorizedTargets.add(new AuthorizedTarget(node, access.owner()));
        }

        List<AuthorizedTarget> collapsed = collapseNestedTargets(authorizedTargets);
        String defaultArchiveBase = resolveMultiArchiveBaseName(
                request.getArchiveName(),
                collapsed.stream().map(AuthorizedTarget::node).toList(),
                null
        );
        String archiveName = ZipPathSanitizer.buildArchiveFileName(defaultArchiveBase, "download");

        return buildPlanForTargets(
                collapsed,
                archiveName,
                callerUserId.toString()
        );
    }

    @Transactional(readOnly = true)
    public ZipDownloadPlan preparePublicZipDownload(PublicZipDownloadScope scope) {
        if (scope == null || scope.targetNodes() == null || scope.targetNodes().isEmpty()) {
            throw new BadRequestException("Không có đối tượng hợp lệ để tải xuống");
        }

        List<AuthorizedTarget> targets = scope.targetNodes().stream()
                .map(node -> new AuthorizedTarget(node, false))
                .toList();

        List<AuthorizedTarget> collapsed = collapseNestedTargets(targets);
        String fallbackBase = (scope.sharedRoot() != null && Boolean.TRUE.equals(scope.sharedRoot().getIsFolder()))
                ? scope.sharedRoot().getName()
                : null;
        String defaultArchiveBase = resolveMultiArchiveBaseName(
                scope.requestedArchiveName(),
                collapsed.stream().map(AuthorizedTarget::node).toList(),
                fallbackBase
        );
        String archiveName = ZipPathSanitizer.buildArchiveFileName(defaultArchiveBase, "download");

        return buildPlanForTargets(
                collapsed,
                archiveName,
                "public:" + scope.shareToken()
        );
    }

    // =========================================================================
    // STREAMING ZIP RA HTTP RESPONSE (NGOÀI TRANSACTION)
    // =========================================================================

    public ResponseEntity<StreamingResponseBody> createZipResponse(ZipDownloadPlan plan) {
        ZipStreamLimiter.Permit permit = zipStreamLimiter.acquire(plan.limiterKey());
        int bufferSize = Math.max(8192, properties.getBufferSizeBytes());
        int compressionLevel = Math.max(0, Math.min(9, properties.getCompressionLevel()));

        StreamingResponseBody body = outputStream -> {
            long streamStartNanos = System.nanoTime();
            List<String> missingFiles = new ArrayList<>();
            byte[] buffer = new byte[bufferSize];

            try (permit;
                 BufferedOutputStream bos = new BufferedOutputStream(outputStream, bufferSize);
                 ZipOutputStream zos = new ZipOutputStream(bos, StandardCharsets.UTF_8)) {

                zos.setLevel(compressionLevel);

                for (ZipEntryPlan entry : plan.entries()) {
                    if (entry.directory()) {
                        ZipEntry dirEntry = new ZipEntry(entry.entryPath());
                        if (entry.lastModified() != null) {
                            dirEntry.setLastModifiedTime(FileTime.from(entry.lastModified()));
                        }
                        zos.putNextEntry(dirEntry);
                        zos.closeEntry();
                        continue;
                    }

                    // Stream MinIO để lấy file
                    Optional<InputStream> streamOpt = minioStorageService.openObjectStreamIfExists(
                            entry.bucketName(),
                            entry.objectKey()
                    );

                    // Trường hợp file không tồn tại
                    if (streamOpt.isEmpty()) {
                        missingFiles.add(entry.entryPath());
                        continue;
                    }

                    try (InputStream in = streamOpt.get()) {
                        ZipEntry fileEntry = new ZipEntry(entry.entryPath());
                        if (entry.lastModified() != null) {
                            fileEntry.setLastModifiedTime(FileTime.from(entry.lastModified()));
                        }
                        zos.putNextEntry(fileEntry);

                        int bytesRead;
                        while ((bytesRead = in.read(buffer)) != -1) {
                            zos.write(buffer, 0, bytesRead);
                        }
                        zos.closeEntry();
                    }
                }

                // File manifest những file không tồn tại
                if (!missingFiles.isEmpty()) {
                    ZipEntry manifestEntry = new ZipEntry("_MISSING_FILES.txt");
                    zos.putNextEntry(manifestEntry);
                    String content = "Các tệp sau không còn tồn tại trên hệ thống lưu trữ tại thời điểm tải nén:\n"
                            + String.join("\n", missingFiles) + "\n";
                    zos.write(content.getBytes(StandardCharsets.UTF_8));
                    zos.closeEntry();
                }

                zos.finish();
                bos.flush();
                long streamDurationMs = (System.nanoTime() - streamStartNanos) / 1_000_000L;
                log.atInfo()
                        .addMarker(EcsLogFields.MARKER_PERFORMANCE)
                        .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                        .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.download.zip_stream")
                        .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                        .addKeyValue(EcsLogFields.EVENT_DURATION_MS, streamDurationMs)
                        .addKeyValue(EcsLogFields.STORAGE_ZIP_FILE_COUNT, plan.fileCount())
                        .addKeyValue(EcsLogFields.STORAGE_ZIP_TOTAL_BYTES, plan.totalSizeBytes())
                        .addKeyValue(EcsLogFields.STORAGE_ZIP_SKIPPED_COUNT, plan.skippedLockedCount() + missingFiles.size())
                        .log("Completed streaming ZIP archive {}", plan.archiveFileName());
            } catch (IOException ex) {
                long streamDurationMs = (System.nanoTime() - streamStartNanos) / 1_000_000L;
                if (isClientAbort(ex)) {
                    log.atInfo()
                            .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                            .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.download.zip_stream")
                            .addKeyValue(EcsLogFields.EVENT_OUTCOME, "failure")
                            .addKeyValue(EcsLogFields.EVENT_DURATION_MS, streamDurationMs)
                            .addKeyValue(EcsLogFields.STORAGE_ZIP_FILE_COUNT, plan.fileCount())
                            .log("Client aborted ZIP stream {}", plan.archiveFileName());
                    return;
                }
                log.atError()
                        .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                        .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.download.zip_stream")
                        .addKeyValue(EcsLogFields.EVENT_OUTCOME, "failure")
                        .addKeyValue(EcsLogFields.EVENT_DURATION_MS, streamDurationMs)
                        .setCause(ex)
                        .log("I/O failure while streaming ZIP archive {}", plan.archiveFileName());
                throw ex;
            }
        };

        ResponseEntity.BodyBuilder responseBuilder = ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("application/zip"))
                .header(HttpHeaders.CONTENT_DISPOSITION, ZipPathSanitizer.buildContentDispositionHeader(plan.archiveFileName()))
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .header("X-Content-Type-Options", "nosniff")
                .header(HEADER_ZIP_FILE_COUNT, String.valueOf(plan.fileCount()))
                .header(HEADER_ZIP_TOTAL_BYTES, String.valueOf(plan.totalSizeBytes()));

        if (plan.skippedLockedCount() > 0) {
            responseBuilder.header(HEADER_ZIP_SKIPPED_COUNT, String.valueOf(plan.skippedLockedCount()));
        }

        return responseBuilder.body(body);
    }

    // =========================================================================
    // HELPERS
    // =========================================================================

    private ZipDownloadPlan buildPlanForTargets(
            List<AuthorizedTarget> targets,
            String archiveFileName,
            String limiterKey
    ) {
        List<ZipEntryPlan> entries = new ArrayList<>();
        Set<String> usedLowercasePaths = new HashSet<>();
        int[] stats = new int[1]; // [0] = fileCount
        long[] totalBytes = new long[1];

        for (AuthorizedTarget target : targets) {
            FsNode node = target.node();
            if (Boolean.TRUE.equals(node.getIsFolder())) {
                collectFolderEntries(
                        target,
                        entries,
                        usedLowercasePaths,
                        stats,
                        totalBytes
                );
            } else {
                long fileSize = normalizeFileSize(node.getSizeBytes());
                enforceLimits(stats[0] + 1, totalBytes[0] + fileSize);

                String safeName = ZipPathSanitizer.sanitizeSegment(node.getName(), "file");
                String entryPath = ZipPathSanitizer.deduplicateEntryPath(safeName, false, usedLowercasePaths);

                entries.add(new ZipEntryPlan(
                        node.getId(),
                        entryPath,
                        false,
                        node.getStorageBucketName(),
                        node.getS3ObjectKey(),
                        fileSize,
                        toInstant(node.getUpdatedAt() != null ? node.getUpdatedAt() : node.getCreatedAt())
                ));
                stats[0] += 1;
                totalBytes[0] += fileSize;
            }
        }

        if (entries.isEmpty()) {
            String fallbackDir = ZipPathSanitizer.deduplicateEntryPath("download/", true, usedLowercasePaths);
            entries.add(new ZipEntryPlan(null, fallbackDir, true, null, null, 0L, Instant.now()));
        }

        return new ZipDownloadPlan(
                archiveFileName,
                List.copyOf(entries),
                stats[0],
                totalBytes[0],
                0,
                limiterKey
        );
    }

    private void collectFolderEntries(
            AuthorizedTarget target,
            List<ZipEntryPlan> entries,
            Set<String> usedLowercasePaths,
            int[] stats,
            long[] totalBytes
    ) {
        FsNode rootFolder = target.node();
        UUID ownerId = rootFolder.getUser() != null ? rootFolder.getUser().getId() : null;
        String folderPath = rootFolder.getMaterializedPath();

        List<FsNode> subtree;
        if (ownerId != null && folderPath != null && !folderPath.isBlank()) {
            subtree = fsNodeRepository.findActiveSubtreeByPath(ownerId, folderPath);
        } else {
            subtree = List.of(rootFolder);
        }

        Map<Long, FsNode> nodeById = new LinkedHashMap<>();
        nodeById.put(rootFolder.getId(), rootFolder);
        for (FsNode n : subtree) {
            if (n.getId() != null) {
                nodeById.putIfAbsent(n.getId(), n);
            }
        }

        Map<Long, List<FsNode>> childrenByParent = new LinkedHashMap<>();
        for (FsNode n : nodeById.values()) {
            if (n.getId().equals(rootFolder.getId())) {
                continue;
            }
            Long parentId = n.getParent() != null ? n.getParent().getId() : null;
            if (parentId != null) {
                childrenByParent.computeIfAbsent(parentId, k -> new ArrayList<>()).add(n);
            }
        }

        String safeRootName = ZipPathSanitizer.sanitizeSegment(rootFolder.getName(), "folder");
        String rootDirPath = ZipPathSanitizer.deduplicateEntryPath(safeRootName + "/", true, usedLowercasePaths);
        String rootPrefix = rootDirPath.substring(0, rootDirPath.length() - 1);

        Map<Long, String> prefixByFolderId = new HashMap<>();
        prefixByFolderId.put(rootFolder.getId(), rootPrefix);

        Set<Long> foldersWithChildren = new HashSet<>();
        List<FolderRecord> visitedFolders = new ArrayList<>();
        visitedFolders.add(new FolderRecord(
                rootFolder.getId(),
                rootDirPath,
                toInstant(rootFolder.getUpdatedAt() != null ? rootFolder.getUpdatedAt() : rootFolder.getCreatedAt())
        ));

        Deque<FsNode> stack = new ArrayDeque<>();
        stack.push(rootFolder);

        while (!stack.isEmpty()) {
            FsNode currentFolder = stack.pop();
            String currentPrefix = prefixByFolderId.get(currentFolder.getId());
            List<FsNode> children = childrenByParent.getOrDefault(currentFolder.getId(), Collections.emptyList());

            // Duyệt theo thứ tự ngược khi push vào stack để pop ra đúng thứ tự gốc (DFS in-order)
            List<FsNode> childFoldersToPush = new ArrayList<>();
            for (FsNode child : children) {
                boolean childIsFolder = Boolean.TRUE.equals(child.getIsFolder());
                String safeChildName = ZipPathSanitizer.sanitizeSegment(
                        child.getName(),
                        childIsFolder ? "folder" : "file"
                );
                String rawEntryPath = currentPrefix + "/" + safeChildName;

                if (childIsFolder) {
                    String childDirPath = ZipPathSanitizer.deduplicateEntryPath(rawEntryPath + "/", true, usedLowercasePaths);
                    String childPrefix = childDirPath.substring(0, childDirPath.length() - 1);
                    prefixByFolderId.put(child.getId(), childPrefix);
                    foldersWithChildren.add(currentFolder.getId());
                    visitedFolders.add(new FolderRecord(
                            child.getId(),
                            childDirPath,
                            toInstant(child.getUpdatedAt() != null ? child.getUpdatedAt() : child.getCreatedAt())
                    ));
                    childFoldersToPush.add(child);
                } else {
                    long fileSize = normalizeFileSize(child.getSizeBytes());
                    enforceLimits(stats[0] + 1, totalBytes[0] + fileSize);

                    String childFilePath = ZipPathSanitizer.deduplicateEntryPath(rawEntryPath, false, usedLowercasePaths);
                    foldersWithChildren.add(currentFolder.getId());
                    entries.add(new ZipEntryPlan(
                            child.getId(),
                            childFilePath,
                            false,
                            child.getStorageBucketName(),
                            child.getS3ObjectKey(),
                            fileSize,
                            toInstant(child.getUpdatedAt() != null ? child.getUpdatedAt() : child.getCreatedAt())
                    ));
                    stats[0] += 1;
                    totalBytes[0] += fileSize;
                }
            }

            for (int i = childFoldersToPush.size() - 1; i >= 0; i--) {
                stack.push(childFoldersToPush.get(i));
            }
        }

        // Giữ nguyên các thư mục rỗng
        for (FolderRecord folderRecord : visitedFolders) {
            if (!foldersWithChildren.contains(folderRecord.nodeId())) {
                entries.add(new ZipEntryPlan(
                        folderRecord.nodeId(),
                        folderRecord.dirPath(),
                        true,
                        null,
                        null,
                        0L,
                        folderRecord.lastModified()
                ));
            }
        }
    }

    private List<AuthorizedTarget> collapseNestedTargets(List<AuthorizedTarget> targets) {
        if (targets.size() <= 1) {
            return targets;
        }

        List<AuthorizedTarget> result = new ArrayList<>(targets.size());
        for (AuthorizedTarget candidate : targets) {
            FsNode candidateNode = candidate.node();
            UUID candidateOwnerId = candidateNode.getUser() != null ? candidateNode.getUser().getId() : null;
            String candidatePath = candidateNode.getMaterializedPath();

            boolean coveredByAncestor = false;
            if (candidatePath != null && !candidatePath.isBlank()) {
                for (AuthorizedTarget other : targets) {
                    FsNode otherNode = other.node();
                    if (otherNode.getId().equals(candidateNode.getId()) || !Boolean.TRUE.equals(otherNode.getIsFolder())) {
                        continue;
                    }
                    UUID otherOwnerId = otherNode.getUser() != null ? otherNode.getUser().getId() : null;
                    if (Objects.equals(candidateOwnerId, otherOwnerId)
                            && NodePathUtilities.isAncestor(otherNode.getMaterializedPath(), candidatePath)) {
                        coveredByAncestor = true;
                        break;
                    }
                }
            }

            if (!coveredByAncestor) {
                result.add(candidate);
            }
        }
        return result;
    }

    private String resolveMultiArchiveBaseName(
            String requestedArchiveName,
            List<FsNode> collapsedNodes,
            String fallbackName
    ) {
        if (requestedArchiveName != null && !requestedArchiveName.isBlank()) {
            return requestedArchiveName;
        }
        if (collapsedNodes.size() == 1) {
            FsNode single = collapsedNodes.getFirst();
            if (Boolean.TRUE.equals(single.getIsFolder())) {
                return single.getName();
            }
            String fileName = single.getName();
            int lastDot = fileName != null ? fileName.lastIndexOf('.') : -1;
            return lastDot > 0 ? fileName.substring(0, lastDot) : fileName;
        }
        if (fallbackName != null && !fallbackName.isBlank()) {
            return fallbackName;
        }
        return "download-" + ARCHIVE_TS_FORMATTER.format(LocalDateTime.now());
    }

    private void validateNodeActiveForZip(FsNode node) {
        if (Boolean.TRUE.equals(node.getIsFolder())) {
            if (node.getNodeStatus() != null && node.getNodeStatus() != FsNode.Status.ACTIVE) {
                throw new BadRequestException("Thư mục '" + node.getName() + "' không ở trạng thái ACTIVE");
            }
        } else {
            if (node.getNodeStatus() != FsNode.Status.ACTIVE) {
                throw new BadRequestException("Tệp tin '" + node.getName() + "' không ở trạng thái ACTIVE");
            }
        }
    }

    private void enforceLimits(int nextFileCount, long nextTotalBytes) {
        if (properties.getMaxFiles() > 0 && nextFileCount > properties.getMaxFiles()) {
            throw new ZipDownloadLimitExceededException(
                    "Số lượng tệp vượt quá giới hạn cho phép (" + properties.getMaxFiles() + " tệp/lần tải)."
            );
        }
        if (properties.getMaxTotalBytes() > 0 && nextTotalBytes > properties.getMaxTotalBytes()) {
            throw new ZipDownloadLimitExceededException(
                    "Tổng dung lượng vượt quá giới hạn nén ZIP cho phép (" + formatLimitBytes(properties.getMaxTotalBytes()) + ")."
            );
        }
    }

    private String formatLimitBytes(long bytes) {
        long mb = bytes / (1024L * 1024L);
        return mb > 0 ? mb + " MB" : bytes + " bytes";
    }

    private long parseNodeId(String rawId) {
        if (rawId == null || rawId.isBlank()) {
            throw new BadRequestException("node_id không được để trống");
        }
        try {
            return Long.parseLong(rawId.trim());
        } catch (NumberFormatException e) {
            throw new BadRequestException("node_id không hợp lệ: " + rawId);
        }
    }

    private long normalizeFileSize(Long sizeBytes) {
        return sizeBytes != null && sizeBytes > 0 ? sizeBytes : 0L;
    }

    private Instant toInstant(LocalDateTime time) {
        return time != null ? time.atZone(ZoneId.systemDefault()).toInstant() : null;
    }

    private boolean isClientAbort(Throwable throwable) {
        Throwable current = throwable;
        while (current != null) {
            String className = current.getClass().getSimpleName();
            if (className.contains("ClientAbortException") || className.contains("AsyncRequestNotUsableException")) {
                return true;
            }
            String message = current.getMessage();
            if (message != null && (message.contains("Broken pipe")
                    || message.contains("Connection reset")
                    || message.contains("An established connection was aborted")
                    || message.contains("An existing connection was forcibly closed"))) {
                return true;
            }
            current = current.getCause();
        }
        return false;
    }
}
