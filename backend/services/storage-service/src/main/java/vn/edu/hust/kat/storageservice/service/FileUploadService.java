package vn.edu.hust.kat.storageservice.service;

import io.minio.messages.Part;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.exception.ResourceNotFoundException;
import vn.edu.hust.kat.common.logging.EcsLogFields;
import vn.edu.hust.kat.storageservice.config.MinioProperties;
import vn.edu.hust.kat.storageservice.dto.request.AbortMultipartUploadRequest;
import vn.edu.hust.kat.storageservice.dto.request.CompleteMultipartUploadRequest;
import vn.edu.hust.kat.storageservice.dto.request.FileUploadItemRequest;
import vn.edu.hust.kat.storageservice.dto.request.RefreshPartUrlsRequest;
import vn.edu.hust.kat.storageservice.dto.request.UploadUrlRequest;
import vn.edu.hust.kat.storageservice.dto.response.MultipartCompletedPartDto;
import vn.edu.hust.kat.storageservice.dto.response.MultipartPartUrlResponse;
import vn.edu.hust.kat.storageservice.dto.response.NodeResponse;
import vn.edu.hust.kat.storageservice.dto.response.PresignedUrlResponse;
import vn.edu.hust.kat.storageservice.dto.response.RefreshPartUrlsResponse;
import vn.edu.hust.kat.storageservice.dto.response.UploadUrlsResponse;
import vn.edu.hust.kat.storageservice.entity.FsNode;
import vn.edu.hust.kat.storageservice.entity.FsUser;
import vn.edu.hust.kat.storageservice.repository.FsNodeRepository;
import vn.edu.hust.kat.storageservice.repository.FsUserRepository;
import vn.edu.hust.kat.storageservice.utils.NodePathUtilities;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class FileUploadService {

    private final FsUserRepository fsUserRepository;
    private final FsNodeRepository fsNodeRepository;
    private final FsNodeService fsNodeService;
    private final QuotaService quotaService;
    private final MinioStorageService minioStorageService;
    private final MinioProperties minioProperties;
    private final NodeNameResolver nodeNameResolver;

    @Transactional
    public UploadUrlsResponse getUploadUrls(UUID userId, UploadUrlRequest request) {
        if (userId == null) {
            throw new BadRequestException("User ID không hợp lệ");
        }

        if (request == null || request.getFiles() == null || request.getFiles().isEmpty()) {
            throw new BadRequestException("Danh sách tệp tin yêu cầu tải lên không được để trống");
        }

        FsUser user = fsUserRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Người dùng chưa được khởi tạo không gian lưu trữ"));

        // Kiểm tra Quota của User
        long totalRequestedBytes = request.getFiles().stream()
                .mapToLong(f -> f.getSize() != null ? f.getSize() : 0L)
                .sum();

        long currentQuota = user.getStorageCurrentQuotaBytes() != null ? user.getStorageCurrentQuotaBytes() : 0L;
        long maxQuota = (user.getStorageMaxQuotaBytes() != null && user.getStorageMaxQuotaBytes() > 0)
                ? user.getStorageMaxQuotaBytes()
                : minioProperties.getDefaultQuotaBytes();

        if (currentQuota + totalRequestedBytes > maxQuota) {
            double usagePct = maxQuota > 0 ? Math.min(100.0, (currentQuota * 100.0) / maxQuota) : 100.0;
            log.atWarn()
                    .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.quota.exceeded")
                    .addKeyValue(EcsLogFields.EVENT_OUTCOME, "failure")
                    .addKeyValue(EcsLogFields.STORAGE_QUOTA_CURRENT, currentQuota)
                    .addKeyValue(EcsLogFields.STORAGE_QUOTA_REQUESTED, totalRequestedBytes)
                    .addKeyValue(EcsLogFields.STORAGE_QUOTA_MAX, maxQuota)
                    .addKeyValue(EcsLogFields.STORAGE_QUOTA_USAGE_PCT, usagePct)
                    .addKeyValue(EcsLogFields.STORAGE_NODE_COUNT, request.getFiles().size())
                    .log("Upload rejected: quota exceeded for userId={}", userId);
            throw new BadRequestException("Dung lượng tải lên vượt quá giới hạn lưu trữ cho phép (Quota exceeded)");
        }

        List<PresignedUrlResponse> presignedUrls = new ArrayList<>();
        Map<Long, Set<String>> reservedNamesByParent = new HashMap<>();
        Set<Long> lockedParentIds = new HashSet<>();

        for (FileUploadItemRequest item : request.getFiles()) {
            String requestedFileName = item.getName().trim();
            String fileHash = item.getHash().trim();
            Long fileSize = item.getSize();
            String mimeType = item.getMimeType() != null && !item.getMimeType().isBlank() ? item.getMimeType().trim() : null;

            // Kiểm tra thư mục cha và khóa hàng thư mục cha để cấp tên an toàn khi đồng thời
            FsNode parentFolder = fsNodeService.resolveAndValidateFolder(userId, item.getParentId(), true);
            if (lockedParentIds.add(parentFolder.getId())) {
                fsNodeRepository.lockNodeById(parentFolder.getId());
            }

            Set<String> reservedNames = reservedNamesByParent.computeIfAbsent(parentFolder.getId(), k -> new HashSet<>());

            long thresholdBytes = minioProperties.getMultipartThresholdBytes();
            boolean requiresMultipart = fileSize != null && fileSize >= thresholdBytes;

            // Kiểm tra khả năng resume nếu là file lớn đang upload dở dang (PENDING)
            Optional<FsNode> resumableNodeOpt = requiresMultipart
                    ? fsNodeRepository.findResumableMultipartNode(userId, parentFolder.getId(), requestedFileName, fileHash, fileSize)
                    : Optional.empty();

            if (resumableNodeOpt.isPresent()) {
                FsNode resumableNode = resumableNodeOpt.get();
                reservedNames.add(resumableNode.getName());
                presignedUrls.add(buildResumableMultipartResponse(resumableNode, fileSize, mimeType, requestedFileName));
                continue;
            }

            // Tự động đổi tên file nếu trùng tên trong thư mục đích hoặc trùng trong cùng batch
            String fileName = nodeNameResolver.resolveUniqueName(
                    userId,
                    parentFolder.getId(),
                    requestedFileName,
                    false,
                    -1L,
                    reservedNames
            );
            boolean renamed = !Objects.equals(requestedFileName, fileName);

            // Kiểm tra fileHash để xem file đã tồn tại trên hệ thống MinIO chưa (Deduplication)
            Optional<FsNode> existingActiveFile = fsNodeRepository.findFirstByFileHashAndNodeStatusAndDeletedAtIsNull(
                    fileHash, FsNode.Status.ACTIVE
            );

            boolean isDeduplicated = false;
            FsNode matchedFile = null;

            if (existingActiveFile.isPresent()) {
                matchedFile = existingActiveFile.get();
                // Xác nhận lại file vật lý có tồn tại trên MinIO
                if (minioStorageService.doesObjectExist(matchedFile.getStorageBucketName(), matchedFile.getS3ObjectKey())) {
                    isDeduplicated = true;
                }
            }

            if (isDeduplicated) {
                // File đã có trên MinIO -> Deduplication thành công, instant_uploaded = true
                FsNode instantNode = FsNode.builder()
                        .name(fileName)
                        .parent(parentFolder)
                        .user(user)
                        .nodeStatus(FsNode.Status.ACTIVE)
                        .isFolder(false)
                        .sizeBytes(fileSize)
                        .mimeType(mimeType != null ? mimeType : matchedFile.getMimeType())
                        .fileHash(fileHash)
                        .storageBucketName(matchedFile.getStorageBucketName())
                        .s3ObjectKey(matchedFile.getS3ObjectKey())
                        .etag(matchedFile.getEtag())
                        .isStarred(false)
                        .build();

                instantNode = fsNodeRepository.save(instantNode);

                String newNodePath = NodePathUtilities.join(parentFolder.getMaterializedPath(), String.valueOf(instantNode.getId()));
                instantNode.setMaterializedPath(newNodePath);
                instantNode = fsNodeRepository.save(instantNode);

                // Cập nhật quota cho user ngay lập tức vì file đã ACTIVE
                quotaService.addToUserCurrentQuota(userId, fileSize);

                presignedUrls.add(PresignedUrlResponse.builder()
                        .nodeId(String.valueOf(instantNode.getId()))
                        .name(fileName)
                        .originalName(requestedFileName)
                        .renamed(renamed)
                        .url(null)
                        .instantUploaded(true)
                        .expiresAt(null)
                        .build());

                log.atInfo()
                        .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                        .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.upload.deduplicated")
                        .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                        .addKeyValue(EcsLogFields.STORAGE_NODE_ID, instantNode.getId())
                        .addKeyValue(EcsLogFields.STORAGE_NODE_PARENT_ID, parentFolder.getId())
                        .addKeyValue(EcsLogFields.STORAGE_UPLOAD_MODE, "DEDUPLICATED")
                        .addKeyValue(EcsLogFields.STORAGE_FILE_SIZE_BYTES, fileSize)
                        .addKeyValue(EcsLogFields.STORAGE_FILE_MIME_TYPE, instantNode.getMimeType())
                        .addKeyValue(EcsLogFields.STORAGE_FILE_HASH, fileHash)
                        .log("Instant deduplicated upload node {}", instantNode.getId());

            } else {
                // Tạo một bản ghi File Node trong Database với trạng thái PENDING
                String bucketName = user.getStorageBucketName() != null ? user.getStorageBucketName() : minioProperties.getDefaultBucket();
                String storagePrefix = (user.getStoragePrefix() != null && !user.getStoragePrefix().isBlank())
                        ? user.getStoragePrefix()
                        : String.format(minioProperties.getUserPrefixPattern(), userId);
                String normalizedPrefix = storagePrefix.endsWith("/") ? storagePrefix : storagePrefix + "/";
                String s3ObjectKey = normalizedPrefix + UUID.randomUUID();

                FsNode pendingNode = FsNode.builder()
                        .name(fileName)
                        .parent(parentFolder)
                        .user(user)
                        .nodeStatus(FsNode.Status.PENDING)
                        .isFolder(false)
                        .sizeBytes(fileSize)
                        .mimeType(mimeType)
                        .fileHash(fileHash)
                        .storageBucketName(bucketName)
                        .s3ObjectKey(s3ObjectKey)
                        .isStarred(false)
                        .build();

                pendingNode = fsNodeRepository.save(pendingNode);

                String newNodePath = NodePathUtilities.join(parentFolder.getMaterializedPath(), String.valueOf(pendingNode.getId()));
                pendingNode.setMaterializedPath(newNodePath);
                pendingNode = fsNodeRepository.save(pendingNode);

                if (requiresMultipart) {
                    long partSize = calculatePartSize(fileSize);
                    String uploadId = minioStorageService.createMultipartUpload(bucketName, s3ObjectKey, mimeType);
                    pendingNode.setMultipartUploadId(uploadId);
                    pendingNode.setMultipartPartSize(partSize);
                    pendingNode = fsNodeRepository.save(pendingNode);

                    PresignedUrlResponse multipartResponse = buildMultipartResponse(
                            pendingNode, uploadId, partSize, fileSize, Collections.emptyList(), requestedFileName, renamed
                    );
                    presignedUrls.add(multipartResponse);

                    log.atInfo()
                            .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                            .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.upload.presign")
                            .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                            .addKeyValue(EcsLogFields.STORAGE_NODE_ID, pendingNode.getId())
                            .addKeyValue(EcsLogFields.STORAGE_NODE_PARENT_ID, parentFolder.getId())
                            .addKeyValue(EcsLogFields.STORAGE_UPLOAD_MODE, "MULTIPART_NEW")
                            .addKeyValue(EcsLogFields.STORAGE_UPLOAD_PART_COUNT, multipartResponse.getTotalParts())
                            .addKeyValue(EcsLogFields.STORAGE_FILE_SIZE_BYTES, fileSize)
                            .addKeyValue(EcsLogFields.STORAGE_FILE_MIME_TYPE, mimeType)
                            .addKeyValue(EcsLogFields.STORAGE_FILE_HASH, fileHash)
                            .log("Issued multipart upload URLs for node {}", pendingNode.getId());
                } else {
                    // File nhỏ (< 100 MB): Trả về 1 Presigned URL với quyền PUT
                    int expirySeconds = minioProperties.getPresignedUrlExpirySeconds();
                    String presignedUrl = minioStorageService.generatePresignedUploadUrl(bucketName, s3ObjectKey, expirySeconds);
                    Instant expiresAt = Instant.now().plusSeconds(expirySeconds);

                    presignedUrls.add(PresignedUrlResponse.builder()
                            .nodeId(String.valueOf(pendingNode.getId()))
                            .name(fileName)
                            .originalName(requestedFileName)
                            .renamed(renamed)
                            .url(presignedUrl)
                            .instantUploaded(false)
                            .isMultipart(false)
                            .expiresAt(expiresAt)
                            .build());

                    log.atInfo()
                            .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                            .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.upload.presign")
                            .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                            .addKeyValue(EcsLogFields.STORAGE_NODE_ID, pendingNode.getId())
                            .addKeyValue(EcsLogFields.STORAGE_NODE_PARENT_ID, parentFolder.getId())
                            .addKeyValue(EcsLogFields.STORAGE_UPLOAD_MODE, "SINGLE")
                            .addKeyValue(EcsLogFields.STORAGE_FILE_SIZE_BYTES, fileSize)
                            .addKeyValue(EcsLogFields.STORAGE_FILE_MIME_TYPE, mimeType)
                            .addKeyValue(EcsLogFields.STORAGE_FILE_HASH, fileHash)
                            .log("Issued single presigned PUT URL for node {}", pendingNode.getId());
                }
            }
        }

        return UploadUrlsResponse.builder()
                .presignedUrls(presignedUrls)
                .build();
    }

    @Transactional
    public RefreshPartUrlsResponse refreshPartUrls(UUID userId, RefreshPartUrlsRequest request) {
        if (userId == null) {
            throw new BadRequestException("User ID không hợp lệ");
        }
        Long nodeId = fsNodeService.parseNodeId(request.getNodeId());
        FsNode node = fsNodeRepository.findByIdAndUserIdAndMultipartUploadIdAndNodeStatus(
                        nodeId, userId, request.getUploadId(), FsNode.Status.PENDING
                )
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy phiên tải lên phân mảnh hợp lệ"));

        int expirySeconds = minioProperties.getMultipartPresignedUrlExpirySeconds();
        Instant expiresAt = Instant.now().plusSeconds(expirySeconds);
        List<MultipartPartUrlResponse> partUrls = request.getPartNumbers().stream()
                .filter(Objects::nonNull)
                .filter(partNumber -> partNumber >= 1)
                .distinct()
                .sorted()
                .map(partNumber -> MultipartPartUrlResponse.builder()
                        .partNumber(partNumber)
                        .url(minioStorageService.generatePresignedPartUploadUrl(
                                node.getStorageBucketName(),
                                node.getS3ObjectKey(),
                                node.getMultipartUploadId(),
                                partNumber,
                                expirySeconds
                        ))
                        .expiresAt(expiresAt)
                        .build())
                .toList();

        return RefreshPartUrlsResponse.builder()
                .nodeId(String.valueOf(node.getId()))
                .uploadId(node.getMultipartUploadId())
                .parts(partUrls)
                .build();
    }

    @Transactional
    public NodeResponse completeMultipartUpload(UUID userId, CompleteMultipartUploadRequest request) {
        if (userId == null) {
            throw new BadRequestException("User ID không hợp lệ");
        }
        Long nodeId = fsNodeService.parseNodeId(request.getNodeId());
        FsNode node = fsNodeRepository.findByIdAndUserIdAndMultipartUploadIdAndNodeStatus(
                        nodeId, userId, request.getUploadId(), FsNode.Status.PENDING
                )
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy phiên tải lên phân mảnh hợp lệ"));

        List<Part> parts = request.getParts().stream()
                .sorted(Comparator.comparingInt(MultipartCompletedPartDto::getPartNumber))
                .map(p -> new Part(p.getPartNumber(), normalizeEtag(p.getEtag())))
                .toList();

        String etag = minioStorageService.completeMultipartUpload(
                node.getStorageBucketName(),
                node.getS3ObjectKey(),
                node.getMultipartUploadId(),
                parts
        );

        node.setNodeStatus(FsNode.Status.ACTIVE);
        if (etag != null && !etag.isBlank()) {
            node.setEtag(etag);
        }
        node.setMultipartUploadId(null);
        node.setMultipartPartSize(null);
        node.setUpdatedAt(LocalDateTime.now());
        node = fsNodeRepository.save(node);

        if (node.getSizeBytes() != null && node.getSizeBytes() > 0) {
            quotaService.addToUserCurrentQuota(userId, node.getSizeBytes());
        }

        log.atInfo()
                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.upload.multipart_complete")
                .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                .addKeyValue(EcsLogFields.STORAGE_NODE_ID, node.getId())
                .addKeyValue(EcsLogFields.STORAGE_UPLOAD_PART_COUNT, parts.size())
                .addKeyValue(EcsLogFields.STORAGE_FILE_SIZE_BYTES, node.getSizeBytes())
                .addKeyValue(EcsLogFields.STORAGE_MINIO_BUCKET, node.getStorageBucketName())
                .addKeyValue(EcsLogFields.STORAGE_MINIO_OBJECT_KEY, node.getS3ObjectKey())
                .log("Completed multipart upload for node {}", node.getId());

        return NodeResponse.from(node);
    }

    @Transactional
    public void abortMultipartUpload(UUID userId, AbortMultipartUploadRequest request) {
        if (userId == null) {
            throw new BadRequestException("User ID không hợp lệ");
        }
        Long nodeId = fsNodeService.parseNodeId(request.getNodeId());
        FsNode node = fsNodeRepository.findByIdAndUserIdAndMultipartUploadIdAndNodeStatus(
                        nodeId, userId, request.getUploadId(), FsNode.Status.PENDING
                )
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy phiên tải lên phân mảnh hợp lệ"));

        minioStorageService.abortMultipartUpload(
                node.getStorageBucketName(),
                node.getS3ObjectKey(),
                node.getMultipartUploadId()
        );
        fsNodeRepository.delete(node);
        log.atInfo()
                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.upload.multipart_abort")
                .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                .addKeyValue(EcsLogFields.STORAGE_NODE_ID, nodeId)
                .log("Aborted multipart upload and deleted pending node {}", nodeId);
    }

    private PresignedUrlResponse buildResumableMultipartResponse(
            FsNode resumableNode,
            long fileSize,
            String mimeType,
            String requestedFileName
    ) {
        Optional<List<MinioStorageService.UploadedPartInfo>> existingPartsOpt = minioStorageService.listUploadedParts(
                resumableNode.getStorageBucketName(),
                resumableNode.getS3ObjectKey(),
                resumableNode.getMultipartUploadId()
        );

        if (existingPartsOpt.isPresent()) {
            long partSize = resumableNode.getMultipartPartSize() != null && resumableNode.getMultipartPartSize() > 0
                    ? resumableNode.getMultipartPartSize()
                    : calculatePartSize(fileSize);

            List<MultipartCompletedPartDto> uploadedParts = existingPartsOpt.get().stream()
                    .map(p -> MultipartCompletedPartDto.builder()
                            .partNumber(p.partNumber())
                            .etag(p.etag())
                            .size(p.size())
                            .build())
                    .toList();

            log.info("Resume phiên multipart uploadId={} cho node {} ({} parts đã tải trước đó)",
                    resumableNode.getMultipartUploadId(), resumableNode.getId(), uploadedParts.size());

            return buildMultipartResponse(
                    resumableNode,
                    resumableNode.getMultipartUploadId(),
                    partSize,
                    fileSize,
                    uploadedParts,
                    requestedFileName,
                    false
            );
        }

        // Phiên cũ trên MinIO đã hết hạn -> tạo uploadId mới trên cùng pending node
        long partSize = calculatePartSize(fileSize);
        String newUploadId = minioStorageService.createMultipartUpload(
                resumableNode.getStorageBucketName(),
                resumableNode.getS3ObjectKey(),
                mimeType
        );
        resumableNode.setMultipartUploadId(newUploadId);
        resumableNode.setMultipartPartSize(partSize);
        resumableNode = fsNodeRepository.save(resumableNode);

        log.info("Phiên multipart cũ đã hết hạn, tạo uploadId={} mới cho pending node {}",
                newUploadId, resumableNode.getId());

        return buildMultipartResponse(
                resumableNode,
                newUploadId,
                partSize,
                fileSize,
                Collections.emptyList(),
                requestedFileName,
                false
        );
    }

    private PresignedUrlResponse buildMultipartResponse(
            FsNode node,
            String uploadId,
            long partSize,
            long fileSize,
            List<MultipartCompletedPartDto> uploadedParts,
            String originalName,
            boolean renamed
    ) {
        int totalParts = (int) Math.max(1, (fileSize + partSize - 1) / partSize);
        Set<Integer> uploadedPartNumbers = uploadedParts.stream()
                .map(MultipartCompletedPartDto::getPartNumber)
                .collect(Collectors.toSet());

        int expirySeconds = minioProperties.getMultipartPresignedUrlExpirySeconds();
        Instant expiresAt = Instant.now().plusSeconds(expirySeconds);

        List<MultipartPartUrlResponse> missingPartUrls = new ArrayList<>();
        for (int partNumber = 1; partNumber <= totalParts; partNumber++) {
            if (uploadedPartNumbers.contains(partNumber)) {
                continue;
            }
            String partUrl = minioStorageService.generatePresignedPartUploadUrl(
                    node.getStorageBucketName(),
                    node.getS3ObjectKey(),
                    uploadId,
                    partNumber,
                    expirySeconds
            );
            missingPartUrls.add(MultipartPartUrlResponse.builder()
                    .partNumber(partNumber)
                    .url(partUrl)
                    .expiresAt(expiresAt)
                    .build());
        }

        return PresignedUrlResponse.builder()
                .nodeId(String.valueOf(node.getId()))
                .name(node.getName())
                .originalName(originalName)
                .renamed(renamed)
                .url(null)
                .instantUploaded(false)
                .isMultipart(true)
                .uploadId(uploadId)
                .partSize(partSize)
                .totalParts(totalParts)
                .parts(missingPartUrls)
                .uploadedParts(uploadedParts)
                .expiresAt(expiresAt)
                .build();
    }

    private long calculatePartSize(long fileSize) {
        long configuredPartSize = Math.max(5L * 1024 * 1024, minioProperties.getMultipartPartSizeBytes());
        long maxParts = 10_000L;
        if ((fileSize + configuredPartSize - 1) / configuredPartSize > maxParts) {
            return (fileSize + maxParts - 1) / maxParts;
        }
        return configuredPartSize;
    }

    private String normalizeEtag(String etag) {
        if (etag == null) {
            return "";
        }
        String trimmed = etag.trim();
        if (trimmed.startsWith("\"") && trimmed.endsWith("\"") && trimmed.length() >= 2) {
            return trimmed.substring(1, trimmed.length() - 1);
        }
        return trimmed;
    }
}
