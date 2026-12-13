package vn.edu.hust.kat.storageservice.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.exception.ResourceNotFoundException;
import vn.edu.hust.kat.common.logging.EcsLogFields;
import vn.edu.hust.kat.common.logging.LogMasker;
import vn.edu.hust.kat.storageservice.config.MinioProperties;
import vn.edu.hust.kat.storageservice.dto.internal.PublicZipDownloadScope;
import vn.edu.hust.kat.storageservice.dto.request.CreateFolderRequest;
import vn.edu.hust.kat.storageservice.dto.request.DownloadUrlRequest;
import vn.edu.hust.kat.storageservice.dto.request.FileDownloadItemRequest;
import vn.edu.hust.kat.storageservice.dto.request.FileUploadItemRequest;
import vn.edu.hust.kat.storageservice.dto.request.PublicDownloadRequest;
import vn.edu.hust.kat.storageservice.dto.request.PublicDownloadZipRequest;
import vn.edu.hust.kat.storageservice.dto.request.UploadUrlRequest;
import vn.edu.hust.kat.storageservice.dto.response.*;
import vn.edu.hust.kat.storageservice.entity.FsNode;
import vn.edu.hust.kat.storageservice.entity.FsNodePermission;
import vn.edu.hust.kat.storageservice.entity.FsNodeShareUser;
import vn.edu.hust.kat.storageservice.entity.FsShare;
import vn.edu.hust.kat.storageservice.entity.FsUser;
import vn.edu.hust.kat.storageservice.exception.ShareAuthenticationRequiredException;
import vn.edu.hust.kat.storageservice.exception.ShareExpiredException;
import vn.edu.hust.kat.storageservice.exception.ShareNotFoundException;
import vn.edu.hust.kat.storageservice.repository.FsNodeRepository;
import vn.edu.hust.kat.storageservice.repository.FsNodeShareUserRepository;
import vn.edu.hust.kat.storageservice.repository.FsShareRepository;
import vn.edu.hust.kat.storageservice.utils.Constants;

import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class FsPublicShareService {

    private final FsNodeService fsNodeService;
    private final FsNodeFolderService fsNodeFolderService;
    private final FileUploadService fileUploadService;
    private final FileDownloadService fileDownloadService;
    private final FsShareRepository fsShareRepository;
    private final FsNodeRepository fsNodeRepository;
    private final FsNodeShareUserRepository fsNodeShareUserRepository;
    private final MinioProperties minioProperties;

    private record AuthorizedShare(
            String linkShareToken,
            FsShare policyShare,
            FsNode node,
            String effectivePermission,
            boolean isOwner
    ) {
    }

    /**
     * Xem thông tin cơ bản của liên kết chia sẻ (hỗ trợ cả PUBLIC_LINK, USER_GROUP và link INHERITED).
     */
    @Transactional
    public PublicShareInfoResponse getPublicShareInfo(String shareToken, UUID callerUserId) {
        AuthorizedShare authorized = resolveAuthorizedShare(shareToken, callerUserId, true);
        FsShare policyShare = authorized.policyShare();
        FsNode node = authorized.node();

        String ownerName = null;
        if (node.getUser() != null && node.getUser().getStoragePrefix() != null) {
            ownerName = node.getUser().getStoragePrefix()
                    .replaceFirst("^users/", "")
                    .replaceFirst("/$", "");
        }

        String normalizedMode = isGroupMode(policyShare.getShareMode())
                ? FsNodeShareService.MODE_USER_GROUP
                : FsNodeShareService.MODE_PUBLIC_LINK;

        log.atInfo()
                .addMarker(EcsLogFields.MARKER_AUDIT)
                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.share.public_access")
                .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                .addKeyValue(EcsLogFields.STORAGE_NODE_ID, node.getId())
                .addKeyValue(EcsLogFields.STORAGE_SHARE_SCOPE, normalizedMode)
                .addKeyValue(EcsLogFields.STORAGE_SHARE_PERMISSION, authorized.effectivePermission())
                .log("Accessed shared node {} via token={}", node.getId(), LogMasker.maskToken(shareToken));

        return PublicShareInfoResponse.builder()
                .shareToken(authorized.linkShareToken())
                .nodeId(node.getId())
                .nodeName(node.getName())
                .isFolder(node.getIsFolder())
                .mimeType(node.getMimeType())
                .sizeBytes(node.getSizeBytes() != null ? node.getSizeBytes() : 0L)
                .shareMode(normalizedMode)
                .permission(authorized.effectivePermission())
                .isOwner(authorized.isOwner())
                .expiresAt(policyShare.getExpiresAt())
                .ownerDisplayName(ownerName)
                .build();
    }

    /**
     * Duyệt thư mục con qua liên kết chia sẻ.
     */
    @Transactional
    public PagedResponse<NodeResponse> getChildNodes(
            String shareToken,
            UUID callerUserId,
            String parentIdStr,
            String nodeType,
            String name,
            String mimeType,
            int page,
            int size,
            List<String> sorts
    ) {
        AuthorizedShare authorized = resolveAuthorizedShare(shareToken, callerUserId, false);
        FsNode sharedNode = authorized.node();

        if (!Boolean.TRUE.equals(sharedNode.getIsFolder())) {
            throw new BadRequestException("Đối tượng được chia sẻ là một tệp tin, không phải thư mục");
        }

        Boolean isFolder = fsNodeService.parseNodeType(nodeType);
        String trimmedName = (name != null && !name.isBlank()) ? name.trim() : null;
        String trimmedMimeType = (mimeType != null && !mimeType.isBlank()) ? mimeType.trim() : null;

        int pageNumber = Math.max(0, page);
        int pageSize = size > 0 ? size : 20;
        Pageable pageable = PageRequest.of(pageNumber, pageSize, fsNodeService.parseSort(sorts));

        FsNode targetFolder;
        if (isRootFromSharedFolderIdentifier(parentIdStr)) {
            targetFolder = sharedNode;
        } else {
            try {
                Long parentId = Long.parseLong(parentIdStr.trim());
                if (parentId.equals(sharedNode.getId())) {
                    targetFolder = sharedNode;
                } else {
                    targetFolder = fsNodeRepository.findById(parentId)
                            .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thư mục con hoặc đã bị xóa"));

                    if (!fsNodeRepository.isDescendant(targetFolder.getId(), sharedNode.getId())) {
                        throw new AccessDeniedException("Thư mục yêu cầu không thuộc phạm vi thư mục được chia sẻ");
                    }

                    if (!Boolean.TRUE.equals(targetFolder.getIsFolder())
                            || targetFolder.getNodeStatus() != FsNode.Status.ACTIVE
                            || targetFolder.getDeletedAt() != null) {
                        throw new BadRequestException("Không tìm thấy thư mục hoặc đã bị xóa");
                    }
                }
            } catch (NumberFormatException e) {
                throw new BadRequestException("Node Id không hợp lệ");
            }
        }

        Page<FsNode> childNodes = fsNodeRepository.findChildNodesWithLtree(
                sharedNode.getUser().getId(),
                targetFolder.getMaterializedPath(),
                isFolder,
                trimmedName,
                trimmedMimeType,
                pageable
        );

        return PagedResponse.from(childNodes.map(NodeResponse::from));
    }

    /**
     * Tải tệp tin qua liên kết chia sẻ.
     */
    @Transactional
    public PresignedDownloadResponse downloadFile(
            String shareToken,
            UUID callerUserId,
            PublicDownloadRequest request
    ) {
        AuthorizedShare authorized = resolveAuthorizedShare(shareToken, callerUserId, false);
        FsNode sharedNode = authorized.node();

        Long targetNodeId;
        if (Boolean.TRUE.equals(sharedNode.getIsFolder())) {
            if (request == null || request.getNodeId() == null) {
                throw new BadRequestException("Cần cung cấp node_id của file con cần tải trong thư mục chia sẻ");
            }
            targetNodeId = request.getNodeId();

            FsNode targetFile = fsNodeRepository.findById(targetNodeId)
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy file với ID: " + targetNodeId));

            if (!fsNodeRepository.isDescendant(targetFile.getId(), sharedNode.getId())) {
                throw new AccessDeniedException("File yêu cầu không thuộc phạm vi thư mục được chia sẻ");
            }

            if (Boolean.TRUE.equals(targetFile.getIsFolder())) {
                throw new BadRequestException("node_id được chỉ định là thư mục, không thể tải xuống");
            }
        } else {
            if (request != null && request.getNodeId() != null && !request.getNodeId().equals(sharedNode.getId())) {
                throw new BadRequestException("node_id không khớp với file được chia sẻ");
            }
            targetNodeId = sharedNode.getId();
        }

        FsUser owner = sharedNode.getUser();
        DownloadUrlRequest downloadRequest = DownloadUrlRequest.builder()
                .files(List.of(FileDownloadItemRequest.builder()
                        .nodeId(String.valueOf(targetNodeId))
                        .build()))
                .build();

        DownloadUrlsResponse downloadUrlsResponse = fileDownloadService.getDownloadUrls(owner.getId(), downloadRequest);
        if (downloadUrlsResponse == null || downloadUrlsResponse.getDownloadUrls() == null || downloadUrlsResponse.getDownloadUrls().isEmpty()) {
            throw new ResourceNotFoundException("Không thể tạo liên kết tải xuống cho tệp tin này");
        }
        DownloadUrlItemResponse item = downloadUrlsResponse.getDownloadUrls().getFirst();

        int expirySeconds = minioProperties.getPresignedUrlExpirySeconds();
        return PresignedDownloadResponse.builder()
                .nodeId(targetNodeId)
                .fileName(item.getFileName())
                .downloadUrl(item.getUrl())
                .expiresInSeconds(expirySeconds)
                .build();
    }

    /**
     * Xác thực và phân giải thư mục cần tải nén ZIP qua liên kết chia sẻ.
     */
    @Transactional
    public PublicZipDownloadScope resolvePublicDownloadFolder(
            String shareToken,
            UUID callerUserId,
            Long subFolderNodeId
    ) {
        AuthorizedShare authorized = resolveAuthorizedShare(shareToken, callerUserId, false);
        FsNode sharedNode = authorized.node();

        if (!Boolean.TRUE.equals(sharedNode.getIsFolder())) {
            throw new BadRequestException("Đối tượng được chia sẻ là một tệp tin, hãy sử dụng API tải tệp đơn lẻ");
        }

        FsNode targetFolder;
        if (subFolderNodeId == null || subFolderNodeId.equals(sharedNode.getId())) {
            targetFolder = sharedNode;
        } else {
            targetFolder = fsNodeRepository.findById(subFolderNodeId)
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thư mục với ID: " + subFolderNodeId));

            if (!fsNodeRepository.isDescendant(targetFolder.getId(), sharedNode.getId())) {
                throw new AccessDeniedException("Thư mục yêu cầu không thuộc phạm vi thư mục được chia sẻ");
            }
            if (targetFolder.isDeleted() || targetFolder.getDeletedAt() != null || targetFolder.getNodeStatus() == FsNode.Status.DELETED) {
                throw new ResourceNotFoundException("Thư mục đã bị xóa");
            }
            if (!Boolean.TRUE.equals(targetFolder.getIsFolder())) {
                throw new BadRequestException("node_id được chỉ định không phải là thư mục");
            }
            if (targetFolder.getNodeStatus() != null && targetFolder.getNodeStatus() != FsNode.Status.ACTIVE) {
                throw new BadRequestException("Thư mục không ở trạng thái ACTIVE");
            }
        }

        return new PublicZipDownloadScope(
                sharedNode,
                List.of(targetFolder),
                targetFolder.getName(),
                shareToken
        );
    }

    /**
     * Xác thực và phân giải danh sách nhiều tệp/thư mục cần tải nén ZIP qua liên kết chia sẻ.
     */
    @Transactional
    public PublicZipDownloadScope resolvePublicDownloadZip(
            String shareToken,
            UUID callerUserId,
            PublicDownloadZipRequest request
    ) {
        AuthorizedShare authorized = resolveAuthorizedShare(shareToken, callerUserId, false);
        FsNode sharedNode = authorized.node();
        String requestedArchiveName = request != null ? request.getArchiveName() : null;

        if (request == null || request.getNodeIds() == null || request.getNodeIds().isEmpty()) {
            if (!Boolean.TRUE.equals(sharedNode.getIsFolder()) && sharedNode.getNodeStatus() != FsNode.Status.ACTIVE) {
                throw new BadRequestException("Tệp tin không ở trạng thái ACTIVE");
            }
            return new PublicZipDownloadScope(
                    sharedNode,
                    List.of(sharedNode),
                    requestedArchiveName != null && !requestedArchiveName.isBlank() ? requestedArchiveName : sharedNode.getName(),
                    shareToken
            );
        }

        Set<Long> uniqueIds = new LinkedHashSet<>();
        for (String rawId : request.getNodeIds()) {
            if (rawId == null || rawId.isBlank()) {
                throw new BadRequestException("node_id không được để trống");
            }
            try {
                uniqueIds.add(Long.parseLong(rawId.trim()));
            } catch (NumberFormatException e) {
                throw new BadRequestException("node_id không hợp lệ: " + rawId);
            }
        }

        List<FsNode> targets = new ArrayList<>(uniqueIds.size());
        for (Long targetId : uniqueIds) {
            FsNode target = fsNodeRepository.findById(targetId)
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy node với ID: " + targetId));

            if (!target.getId().equals(sharedNode.getId()) && !fsNodeRepository.isDescendant(target.getId(), sharedNode.getId())) {
                throw new AccessDeniedException("Tệp hoặc thư mục yêu cầu không thuộc phạm vi chia sẻ");
            }
            if (target.isDeleted() || target.getDeletedAt() != null || target.getNodeStatus() == FsNode.Status.DELETED) {
                throw new ResourceNotFoundException("Tệp hoặc thư mục đã bị xóa");
            }
            if (Boolean.TRUE.equals(target.getIsFolder())) {
                if (target.getNodeStatus() != null && target.getNodeStatus() != FsNode.Status.ACTIVE) {
                    throw new BadRequestException("Thư mục '" + target.getName() + "' không ở trạng thái ACTIVE");
                }
            } else if (target.getNodeStatus() != FsNode.Status.ACTIVE) {
                throw new BadRequestException("Tệp tin '" + target.getName() + "' không ở trạng thái ACTIVE");
            }

            targets.add(target);
        }

        return new PublicZipDownloadScope(
                sharedNode,
                targets,
                requestedArchiveName,
                shareToken
        );
    }

    /**
     * Tạo folder con trong shared folder (chỉ khi có quyền EDIT hoặc là chủ sở hữu).
     */
    @Transactional
    public NodeResponse createFolder(
            String shareToken,
            UUID callerUserId,
            CreateFolderRequest request
    ) {
        AuthorizedShare authorized = resolveAuthorizedShare(shareToken, callerUserId, false);
        validateEditPermission(authorized);

        FsNode sharedNode = authorized.node();

        if (!Boolean.TRUE.equals(sharedNode.getIsFolder())) {
            throw new BadRequestException("Liên kết chia sẻ không phải là một thư mục");
        }

        if (request == null || request.getName() == null || request.getName().isBlank()) {
            throw new BadRequestException("Tên thư mục không được để trống");
        }

        String trimmedName = request.getName().trim();
        String rawParentId = request.getParentId();
        String targetParentIdStr;

        if (rawParentId == null || rawParentId.isBlank() || rawParentId.trim().equals(String.valueOf(sharedNode.getId()))) {
            targetParentIdStr = String.valueOf(sharedNode.getId());
        } else {
            try {
                Long parentId = Long.parseLong(rawParentId.trim());
                FsNode parentFolder = fsNodeRepository.findById(parentId)
                        .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thư mục cha với ID: " + parentId));

                if (!fsNodeRepository.isDescendant(parentFolder.getId(), sharedNode.getId())) {
                    throw new AccessDeniedException("Thư mục cha không thuộc phạm vi thư mục được chia sẻ");
                }
                if (!Boolean.TRUE.equals(parentFolder.getIsFolder())
                        || parentFolder.getNodeStatus() != FsNode.Status.ACTIVE
                        || parentFolder.getDeletedAt() != null) {
                    throw new BadRequestException("Thư mục cha không hợp lệ hoặc đã bị xóa");
                }
                targetParentIdStr = String.valueOf(parentId);
            } catch (NumberFormatException e) {
                throw new BadRequestException("parent_id không hợp lệ: " + rawParentId);
            }
        }

        FsUser owner = sharedNode.getUser();
        return fsNodeFolderService.createFolder(owner.getId(), targetParentIdStr, trimmedName);
    }

    /**
     * Xin URL upload tệp mới vào shared folder (chỉ khi có quyền EDIT hoặc là chủ sở hữu).
     */
    @Transactional
    public UploadUrlsResponse getUploadUrls(
            String shareToken,
            UUID callerUserId,
            UploadUrlRequest request
    ) {
        AuthorizedShare authorized = resolveAuthorizedShare(shareToken, callerUserId, false);
        validateEditPermission(authorized);

        FsNode sharedNode = authorized.node();
        if (!Boolean.TRUE.equals(sharedNode.getIsFolder())) {
            throw new BadRequestException("Liên kết chia sẻ không phải là một thư mục");
        }

        if (request == null || request.getFiles() == null || request.getFiles().isEmpty()) {
            throw new BadRequestException("Danh sách tệp tin yêu cầu tải lên không được để trống");
        }

        List<FileUploadItemRequest> normalizedFiles = new ArrayList<>();
        for (FileUploadItemRequest item : request.getFiles()) {
            String parentIdStr = item.getParentId();
            if (parentIdStr == null || parentIdStr.isBlank() || parentIdStr.trim().equals(String.valueOf(sharedNode.getId()))) {
                parentIdStr = String.valueOf(sharedNode.getId());
            } else {
                Long parentId;
                try {
                    parentId = Long.parseLong(parentIdStr.trim());
                } catch (NumberFormatException e) {
                    throw new BadRequestException("parent_id không hợp lệ: " + parentIdStr);
                }

                FsNode parentFolder = fsNodeRepository.findById(parentId)
                        .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy thư mục cha với ID: " + parentId));

                if (!parentFolder.getId().equals(sharedNode.getId()) && !fsNodeRepository.isDescendant(parentFolder.getId(), sharedNode.getId())) {
                    throw new AccessDeniedException("Thư mục cha không thuộc phạm vi thư mục được chia sẻ");
                }

                if (!Boolean.TRUE.equals(parentFolder.getIsFolder()) || parentFolder.getNodeStatus() != FsNode.Status.ACTIVE || parentFolder.getDeletedAt() != null) {
                    throw new BadRequestException("Thư mục cha không hợp lệ hoặc đã bị xóa");
                }
                parentIdStr = String.valueOf(parentId);
            }

            normalizedFiles.add(FileUploadItemRequest.builder()
                    .name(item.getName())
                    .size(item.getSize())
                    .hash(item.getHash())
                    .mimeType(item.getMimeType())
                    .parentId(parentIdStr)
                    .build());
        }

        FsUser owner = sharedNode.getUser();
        UploadUrlRequest normalizedRequest = UploadUrlRequest.builder()
                .files(normalizedFiles)
                .build();

        return fileUploadService.getUploadUrls(owner.getId(), normalizedRequest);
    }

    // =========================================================================
    // Private Helpers
    // =========================================================================

    private AuthorizedShare resolveAuthorizedShare(String shareToken, UUID callerUserId, boolean isOpeningLink) {
        if (shareToken == null || shareToken.isBlank()) {
            throw new ShareNotFoundException("Token chia sẻ không được để trống");
        }

        FsShare tokenShare = fsShareRepository.findByShareToken(shareToken.trim())
                .orElseThrow(() -> new ShareNotFoundException("Liên kết chia sẻ không tồn tại hoặc đã bị thu hồi"));

        if (tokenShare.getStatus() == FsShare.ShareStatus.REVOKED
                || tokenShare.getShareMode() == null
                || tokenShare.getShareMode() == FsShare.ShareMode.NONE) {
            throw new ShareNotFoundException("Liên kết chia sẻ không tồn tại hoặc đã bị thu hồi");
        }

        FsNode targetNode = validateShareNode(tokenShare);

        FsShare policyShare;
        if (tokenShare.isInheritedMode()) {
            if (tokenShare.getStatus() != FsShare.ShareStatus.ACTIVE) {
                throw new ShareNotFoundException("Liên kết chia sẻ không tồn tại hoặc đã bị thu hồi");
            }
            policyShare = resolveNearestActivePolicyShare(targetNode);
        } else {
            policyShare = tokenShare;
        }

        validateShareNode(policyShare);

        if (policyShare.getExpiresAt() != null && LocalDateTime.now().isAfter(policyShare.getExpiresAt())) {
            policyShare.setStatus(FsShare.ShareStatus.EXPIRED);
            fsShareRepository.save(policyShare);
            throw new ShareExpiredException("Liên kết chia sẻ đã hết hạn sử dụng");
        }

        if (policyShare.getStatus() != FsShare.ShareStatus.ACTIVE) {
            throw new ShareExpiredException("Liên kết chia sẻ không còn hoạt động");
        }

        if (isPublicMode(policyShare.getShareMode())) {
            if (!Boolean.TRUE.equals(policyShare.getIsPublic())) {
                throw new ShareNotFoundException("Liên kết chia sẻ không tồn tại hoặc không ở chế độ công khai");
            }

            int currentAccess = policyShare.getAccessCount() != null ? policyShare.getAccessCount() : 0;
            if (policyShare.getMaxAccessCount() != null && policyShare.getMaxAccessCount() > 0) {
                if (isOpeningLink) {
                    if (currentAccess >= policyShare.getMaxAccessCount()) {
                        policyShare.setStatus(FsShare.ShareStatus.EXPIRED);
                        fsShareRepository.save(policyShare);
                        throw new ShareExpiredException("Liên kết chia sẻ đã vượt quá số lượt truy cập cho phép");
                    }
                    policyShare.setAccessCount(currentAccess + 1);
                    fsShareRepository.save(policyShare);
                } else if (currentAccess > policyShare.getMaxAccessCount()) {
                    policyShare.setStatus(FsShare.ShareStatus.EXPIRED);
                    fsShareRepository.save(policyShare);
                    throw new ShareExpiredException("Liên kết chia sẻ đã vượt quá số lượt truy cập cho phép");
                }
            } else if (isOpeningLink) {
                policyShare.setAccessCount(currentAccess + 1);
                fsShareRepository.save(policyShare);
            }

            boolean isOwner = callerUserId != null
                    && targetNode.getUser() != null
                    && callerUserId.equals(targetNode.getUser().getId());
            String sharePerm = (policyShare.getPermission() != null && policyShare.getPermission().getCode() != null)
                    ? policyShare.getPermission().getCode().name()
                    : FsNodePermission.VIEW;
            String effectivePerm = isOwner ? FsNodePermission.EDIT : sharePerm;
            return new AuthorizedShare(tokenShare.getShareToken(), policyShare, targetNode, effectivePerm, isOwner);
        }

        if (isGroupMode(policyShare.getShareMode())) {
            if (callerUserId == null) {
                throw new ShareAuthenticationRequiredException(
                        "Liên kết chia sẻ này chỉ dành cho người dùng được cấp quyền. Vui lòng đăng nhập để kiểm tra quyền truy cập."
                );
            }

            if (targetNode.getUser() != null && callerUserId.equals(targetNode.getUser().getId())) {
                return new AuthorizedShare(tokenShare.getShareToken(), policyShare, targetNode, FsNodePermission.EDIT, true);
            }

            Long policyNodeId = policyShare.getNode() != null ? policyShare.getNode().getId() : targetNode.getId();
            FsNodeShareUser shareUser = fsNodeShareUserRepository.findByNodeIdAndUserId(policyNodeId, callerUserId)
                    .orElseThrow(() -> new AccessDeniedException("Bạn không có quyền truy cập liên kết chia sẻ này"));

            String effectivePerm = (shareUser.getPermission() != null && shareUser.getPermission().getCode() != null)
                    ? shareUser.getPermission().getCode().name()
                    : (policyShare.getPermission() != null && policyShare.getPermission().getCode() != null
                        ? policyShare.getPermission().getCode().name()
                        : FsNodePermission.VIEW);
            return new AuthorizedShare(tokenShare.getShareToken(), policyShare, targetNode, effectivePerm, false);
        }

        throw new ShareNotFoundException("Liên kết chia sẻ không tồn tại hoặc đã bị thu hồi");
    }

    private FsShare resolveNearestActivePolicyShare(FsNode targetNode) {
        if (targetNode.getMaterializedPath() != null && !targetNode.getMaterializedPath().isBlank() && targetNode.getId() != null) {
            Optional<FsShare> activeOpt = fsShareRepository.findNearestActiveExplicitAncestorShare(
                    targetNode.getMaterializedPath(),
                    targetNode.getId()
            );
            if (activeOpt.isPresent()) {
                return activeOpt.get();
            }

            Optional<FsShare> explicitOpt = fsShareRepository.findNearestExplicitAncestorShare(
                    targetNode.getMaterializedPath(),
                    targetNode.getId()
            );
            if (explicitOpt.isPresent()) {
                return handleNonActiveAncestorShare(explicitOpt.get());
            }
            throw new ShareNotFoundException("Liên kết chia sẻ không tồn tại hoặc đã bị thu hồi");
        }

        LocalDateTime now = LocalDateTime.now();
        FsNode cur = targetNode.getParent();
        while (cur != null) {
            if (!cur.isDeleted() && cur.getDeletedAt() == null
                    && (cur.getNodeStatus() == null || cur.getNodeStatus() != FsNode.Status.DELETED)) {
                Optional<FsShare> ancestorShareOpt = Optional.ofNullable(cur.getShare());
                if (ancestorShareOpt.isEmpty() && cur.getId() != null) {
                    ancestorShareOpt = fsShareRepository.findByNodeId(cur.getId());
                }
                if (ancestorShareOpt.isPresent()) {
                    FsShare candidate = ancestorShareOpt.get();
                    if (candidate.isExplicitMode() && candidate.getStatus() != FsShare.ShareStatus.REVOKED) {
                        if (candidate.getStatus() == FsShare.ShareStatus.ACTIVE && !candidate.isExpiredAt(now)) {
                            return candidate;
                        }
                        return handleNonActiveAncestorShare(candidate);
                    }
                }
            }
            cur = cur.getParent();
        }
        throw new ShareNotFoundException("Liên kết chia sẻ không tồn tại hoặc đã bị thu hồi");
    }

    private FsShare handleNonActiveAncestorShare(FsShare ancestorShare) {
        LocalDateTime now = LocalDateTime.now();
        if (ancestorShare.getStatus() == FsShare.ShareStatus.EXPIRED
                || (ancestorShare.getExpiresAt() != null && now.isAfter(ancestorShare.getExpiresAt()))) {
            if (ancestorShare.getStatus() != FsShare.ShareStatus.EXPIRED) {
                ancestorShare.setStatus(FsShare.ShareStatus.EXPIRED);
                fsShareRepository.save(ancestorShare);
            }
            throw new ShareExpiredException("Liên kết chia sẻ đã hết hạn sử dụng");
        }
        throw new ShareExpiredException("Liên kết chia sẻ không còn hoạt động");
    }

    private FsNode validateShareNode(FsShare share) {
        FsNode node = share.getNode();
        if (node == null || node.isDeleted() || node.getNodeStatus() == FsNode.Status.DELETED || node.getDeletedAt() != null) {
            throw new ShareNotFoundException("Tệp tin hoặc thư mục được chia sẻ không còn tồn tại");
        }
        return node;
    }

    private void validateEditPermission(AuthorizedShare authorized) {
        if (!authorized.isOwner() && !FsNodePermission.EDIT.equalsIgnoreCase(authorized.effectivePermission())) {
            throw new AccessDeniedException("Bạn không có quyền để thực hiện thao tác này");
        }
    }

    private boolean isRootFromSharedFolderIdentifier(String parentId) {
        return parentId == null
                || parentId.isBlank()
                || Constants.NULL.equalsIgnoreCase(parentId.trim());
    }

    private boolean isPublicMode(FsShare.ShareMode mode) {
        return mode == FsShare.ShareMode.PUBLIC || mode == FsShare.ShareMode.PUBLIC_LINK;
    }

    private boolean isGroupMode(FsShare.ShareMode mode) {
        return mode == FsShare.ShareMode.GROUP || mode == FsShare.ShareMode.USER_GROUP;
    }
}
