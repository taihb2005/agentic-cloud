package vn.edu.hust.kat.storageservice.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.util.UriComponentsBuilder;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.exception.DuplicateResourceException;
import vn.edu.hust.kat.common.api.exception.ResourceNotFoundException;
import vn.edu.hust.kat.common.logging.EcsLogFields;
import vn.edu.hust.kat.storageservice.dto.request.ConfigureShareRequest;
import vn.edu.hust.kat.storageservice.dto.request.UpdateUserGroupShareRequest;
import vn.edu.hust.kat.storageservice.dto.response.NodeShareDetailResponse;
import vn.edu.hust.kat.storageservice.dto.response.SharedUserItemResponse;
import vn.edu.hust.kat.storageservice.entity.FsNode;
import vn.edu.hust.kat.storageservice.entity.FsNodePermission;
import vn.edu.hust.kat.storageservice.entity.FsNodeShareUser;
import vn.edu.hust.kat.storageservice.entity.FsShare;
import vn.edu.hust.kat.storageservice.entity.FsUser;
import vn.edu.hust.kat.storageservice.repository.FsNodePermissionRepository;
import vn.edu.hust.kat.storageservice.repository.FsNodeRepository;
import vn.edu.hust.kat.storageservice.repository.FsNodeShareUserRepository;
import vn.edu.hust.kat.storageservice.repository.FsShareRepository;
import vn.edu.hust.kat.storageservice.repository.FsUserRepository;
import vn.edu.hust.kat.storageservice.utils.ShareTokenGenerator;

import java.net.URI;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class FsNodeShareService {

    public static final String MODE_PRIVATE = "PRIVATE";
    public static final String MODE_USER_GROUP = "USER_GROUP";
    public static final String MODE_PUBLIC_LINK = "PUBLIC_LINK";

    private final FsNodeRepository fsNodeRepository;
    private final FsShareRepository fsShareRepository;
    private final FsNodeShareUserRepository fsNodeShareUserRepository;
    private final FsNodePermissionRepository fsNodePermissionRepository;
    private final FsUserRepository fsUserRepository;
    private final ShareTokenGenerator shareTokenGenerator;

    @Value("${app.frontend_host:localhost}")
    private String frontendHost;
    @Value("${app.frontend_port:5000}")
    private int frontendPort;

    /**
     * Chỉ cấp đúng 1 quyền (VIEW hoặc EDIT) cho hoặc Nhóm người dùng (USER) hoặc Công khai (PUBLIC).
     * Loại trừ lẫn nhau: không thể cùng tồn tại cả hai chế độ.
     */
    @Transactional
    public NodeShareDetailResponse configureShare(UUID callerUserId, Long nodeId, ConfigureShareRequest request) {
        log.atInfo()
                .addMarker(EcsLogFields.MARKER_AUDIT)
                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.share.configure")
                .addKeyValue(EcsLogFields.STORAGE_NODE_ID, nodeId)
                .addKeyValue(EcsLogFields.STORAGE_SHARE_SCOPE, request.getShareMode())
                .addKeyValue(EcsLogFields.STORAGE_SHARE_PERMISSION, request.getPermission())
                .log("Configuring node share for nodeId={}", nodeId);

        FsNode node = getNodeAndValidateOwner(callerUserId, nodeId);
        FsShare.ShareMode targetMode = parseShareMode(request.getShareMode());
        FsNodePermission permissionEntity = getValidPermission(request.getPermission());

        FsShare existingShare = fsShareRepository.findByNodeId(nodeId).orElse(null);
        boolean overrideExisting = Boolean.TRUE.equals(request.getOverrideExisting());

        if (isGroupMode(targetMode)) {
            return configureUserGroupShare(node, callerUserId, permissionEntity, request, existingShare, overrideExisting);
        } else if (isPublicMode(targetMode)) {
            return configurePublicLinkShare(node, callerUserId, permissionEntity, request, existingShare, overrideExisting);
        } else {
            throw new BadRequestException("Chế độ chia sẻ không hợp lệ. Chỉ chấp nhận USER_GROUP hoặc PUBLIC_LINK");
        }
    }

    /**
     * Lấy thông tin cấu hình chia sẻ hiện tại (Owner only).
     * Nếu node chưa có chia sẻ riêng nhưng nằm trong thư mục cha đang chia sẻ,
     * thực hiện lazy traversal theo tổ tiên gần nhất và lazy-tạo share_token riêng trỏ thẳng tới node.
     */
    @Transactional
    public NodeShareDetailResponse getShareDetail(UUID callerUserId, Long nodeId) {
        FsNode node = getNodeAndValidateOwner(callerUserId, nodeId);
        FsShare ownShare = fsShareRepository.findByNodeId(nodeId).orElse(null);

        // Nếu như node đã có, trả về ngay kèm thông tin node gần nhất đang chứa liên kết chia sẻ đó
        if (ownShare != null && ownShare.isExplicitMode()) {
            FsShare parentShare = findNearestActiveExplicitAncestorShare(node).orElse(null);
            return buildShareDetailResponse(node, ownShare, ownShare, false, parentShare);
        }

        // Lazy traversal, thử tìm rồi mới trả về
        Optional<FsShare> ancestorShareOpt = findNearestActiveExplicitAncestorShare(node);
        if (ancestorShareOpt.isEmpty()) {
            return buildPrivateDetailResponse(node);
        }

        FsShare ancestorShare = ancestorShareOpt.get();
        FsShare inheritedShare = ensureInheritedShareRecord(node, callerUserId, ownShare);
        return buildShareDetailResponse(node, inheritedShare, ancestorShare, true, ancestorShare);
    }

    /**
     * Lấy cấu hình chia sẻ trực tiếp của riêng node, không tạo bản ghi chia sẻ nào.
     * Dùng cho gRPC undo snapshot của agent-service để khôi phục đúng trạng thái thừa kế.
     */
    @Transactional(readOnly = true)
    public NodeShareDetailResponse getDirectShareDetail(UUID callerUserId, Long nodeId) {
        FsNode node = getNodeAndValidateOwner(callerUserId, nodeId);
        FsShare ownShare = fsShareRepository.findByNodeId(nodeId).orElse(null);

        if (ownShare == null || !ownShare.isExplicitMode()) {
            return buildPrivateDetailResponse(node);
        }

        FsShare parentShare = findNearestActiveExplicitAncestorShare(node).orElse(null);
        return buildShareDetailResponse(node, ownShare, ownShare, false, parentShare);
    }

    /**
     * Cập nhật nhóm người dùng chia sẻ  - chỉ hoạt động khi ở chế độ USER
     */
    @Transactional
    public NodeShareDetailResponse updateUserGroupShare(UUID callerUserId, Long nodeId, UpdateUserGroupShareRequest request) {
        FsNode node = getNodeAndValidateOwner(callerUserId, nodeId);
        FsShare share = fsShareRepository.findByNodeId(nodeId)
                .orElseThrow(() -> new BadRequestException("Node hiện tại chưa được thiết lập chia sẻ"));

        if (share.isInheritedMode()) {
            throw new BadRequestException("Node hiện đang thừa kế quyền chia sẻ từ thư mục cha. Hãy thiết lập cấu hình riêng qua POST /share hoặc chỉnh sửa tại thư mục nguồn.");
        }

        if (!isGroupMode(share.getShareMode())) {
            throw new BadRequestException("Node hiện tại không ở chế độ chia sẻ theo chế độ nhóm. Không thể cập nhật nhóm");
        }

        if (share.getShareToken() == null || share.getShareToken().isBlank()) {
            ensureShareTokenAndUrl(share);
            fsShareRepository.save(share);
        }

        String action = (request.getAction() != null) ? request.getAction().trim().toUpperCase() : "";
        List<UUID> userIds = (request.getUserIds() != null) ? request.getUserIds() : Collections.emptyList();

        switch (action) {
            case "ADD" -> {
                if (userIds.isEmpty()) {
                    throw new BadRequestException("Danh sách user_ids không được để trống khi thực hiện action ADD");
                }
                validateNoSelfSharing(callerUserId, userIds);
                FsNodePermission targetPermission = (request.getPermission() != null && !request.getPermission().isBlank())
                        ? getValidPermission(request.getPermission())
                        : share.getPermission();

                for (UUID uid : new LinkedHashSet<>(userIds)) {
                    Optional<FsNodeShareUser> existing = fsNodeShareUserRepository.findByNodeIdAndUserId(nodeId, uid);
                    if (existing.isPresent()) {
                        existing.get().setPermission(targetPermission);
                        fsNodeShareUserRepository.save(existing.get());
                    } else {
                        FsNodeShareUser newUser = FsNodeShareUser.builder()
                                .node(node)
                                .userId(uid)
                                .permission(targetPermission)
                                .grantedBy(callerUserId)
                                .build();
                        fsNodeShareUserRepository.save(newUser);
                    }
                }
            }
            case "REMOVE" -> {
                if (userIds.isEmpty()) {
                    throw new BadRequestException("Danh sách user_ids không được để trống khi thực hiện action REMOVE");
                }
                for (UUID uid : userIds) {
                    fsNodeShareUserRepository.deleteByNodeIdAndUserId(nodeId, uid);
                }
            }
            case "CHANGE_PERMISSION" -> {
                if (request.getPermission() == null || request.getPermission().isBlank()) {
                    throw new BadRequestException("permission không được để trống khi đổi quyền nhóm");
                }
                FsNodePermission newPerm = getValidPermission(request.getPermission());
                share.setPermission(newPerm);
                fsShareRepository.save(share);

                List<FsNodeShareUser> currentUsers = fsNodeShareUserRepository.findByNodeId(nodeId);
                for (FsNodeShareUser u : currentUsers) {
                    u.setPermission(newPerm);
                    fsNodeShareUserRepository.save(u);
                }
            }
            case "REPLACE_ALL" -> {
                if (userIds.isEmpty()) {
                    throw new BadRequestException("Danh sách user_ids không được để trống khi thay thế toàn bộ");
                }
                validateNoSelfSharing(callerUserId, userIds);
                FsNodePermission perm = (request.getPermission() != null && !request.getPermission().isBlank())
                        ? getValidPermission(request.getPermission())
                        : share.getPermission();
                share.setPermission(perm);
                fsShareRepository.save(share);

                fsNodeShareUserRepository.deleteByNodeId(nodeId);
                fsNodeShareUserRepository.flush();
                for (UUID uid : new LinkedHashSet<>(userIds)) {
                    FsNodeShareUser newUser = FsNodeShareUser.builder()
                            .node(node)
                            .userId(uid)
                            .permission(perm)
                            .grantedBy(callerUserId)
                            .build();
                    fsNodeShareUserRepository.save(newUser);
                }
            }
            default -> throw new BadRequestException("Thao tác không hợp lệ. Chỉ chấp nhận: ADD, REMOVE, CHANGE_PERMISSION, REPLACE_ALL");
        }

        FsShare refreshedShare = cascadeResetDescendantOverridesToInheritedIfFolder(node, share);
        FsShare parentShare = findNearestActiveExplicitAncestorShare(node).orElse(null);
        return buildShareDetailResponse(node, refreshedShare, refreshedShare, false, parentShare);
    }

    /**
     * Thu hồi quyền truy cập của một user cụ thể (Owner only)
     */
    @Transactional
    public void revokeUserShare(UUID callerUserId, Long nodeId, UUID targetUserId) {
        FsNode node = getNodeAndValidateOwner(callerUserId, nodeId);
        FsShare ownShare = fsShareRepository.findByNodeId(nodeId).orElse(null);
        if (ownShare != null && ownShare.isInheritedMode()) {
            throw new BadRequestException("Node hiện đang thừa kế quyền chia sẻ từ thư mục cha. Hãy chỉnh sửa hoặc hủy chia sẻ tại thư mục nguồn.");
        }
        log.info("Thu hồi quyền của userId={} trên nodeId={}", targetUserId, nodeId);
        fsNodeShareUserRepository.deleteByNodeIdAndUserId(nodeId, targetUserId);

        if (Boolean.TRUE.equals(node.getIsFolder())
                && node.getMaterializedPath() != null
                && !node.getMaterializedPath().isBlank()) {
            fsNodeShareUserRepository.deleteAllByDescendantNodes(node.getMaterializedPath(), node.getId());
            fsShareRepository.resetDescendantExplicitSharesToInherited(node.getMaterializedPath(), node.getId());
        }
    }

    /**
     * Hủy chia sẻ trên node (Owner only):
     * - Node đang thừa kế (chưa ghi đè riêng) -> từ chối và chỉ rõ thư mục nguồn đang nắm giữ quyền.
     * - Node đang ghi đè riêng trong thư mục cha được chia sẻ -> đặt lại về thừa kế từ tổ tiên (giữ share_token).
     * - Node gốc chia sẻ -> đưa về PRIVATE (xóa share_token) và thu hồi toàn bộ con cháu nếu là thư mục.
     */
    @Transactional
    public void revokeAllShare(UUID callerUserId, Long nodeId) {
        FsNode node = getNodeAndValidateOwner(callerUserId, nodeId);
        FsShare share = fsShareRepository.findByNodeId(nodeId).orElse(null);
        Optional<FsShare> parentAncestorOpt = findNearestActiveExplicitAncestorShare(node);

        if (share == null || !share.isExplicitMode()) {
            if (parentAncestorOpt.isPresent()) {
                FsNode ancestorNode = parentAncestorOpt.get().getNode();
                throw new BadRequestException(String.format(
                        "Không thể hủy lẻ quyền chia sẻ đang thừa kế từ thư mục '%s' (ID: %d). Hãy hủy chia sẻ tại thư mục nguồn đó.",
                        ancestorNode.getName(),
                        ancestorNode.getId()
                ));
            }
            fsNodeShareUserRepository.deleteByNodeId(nodeId);
            if (share != null && share.isInheritedMode()) {
                clearShareToRevoked(share);
                fsShareRepository.save(share);
            }
            return;
        }

        if (parentAncestorOpt.isPresent()) {
            log.info("Đặt lại cấu hình chia sẻ của nodeId={} về trạng thái thừa kế từ thư mục cha", nodeId);
            fsNodeShareUserRepository.deleteByNodeId(nodeId);

            share.setShareMode(FsShare.ShareMode.INHERITED);
            share.setIsPublic(false);
            ensureShareTokenAndUrl(share);
            share.setPermission(null);
            share.setExpiresAt(null);
            share.setMaxAccessCount(null);
            share.setAccessCount(0);
            share.setStatus(FsShare.ShareStatus.ACTIVE);
            fsShareRepository.save(share);

            if (Boolean.TRUE.equals(node.getIsFolder())) {
                fsNodeShareUserRepository.deleteAllByDescendantNodes(node.getMaterializedPath(), node.getId());
                fsShareRepository.resetDescendantExplicitSharesToInherited(node.getMaterializedPath(), node.getId());
            }
            return;
        }

        log.info("Hủy toàn bộ chia sẻ trên nodeId={}", nodeId);

        fsNodeShareUserRepository.deleteByNodeId(nodeId);

        clearShareToRevoked(share);
        fsShareRepository.save(share);

        if (Boolean.TRUE.equals(node.getIsFolder())) {
            fsNodeShareUserRepository.deleteAllByDescendantNodes(node.getMaterializedPath(), node.getId());
            fsShareRepository.revokeAllDescendantShares(node.getMaterializedPath(), node.getId());
        }
    }

    // =========================================================================
    // Private Helpers & Validation
    // =========================================================================

    private NodeShareDetailResponse configureUserGroupShare(
            FsNode node,
            UUID callerUserId,
            FsNodePermission permissionEntity,
            ConfigureShareRequest request,
            FsShare existingShare,
            boolean overrideExisting
    ) {
        List<UUID> userIds = request.getUserIds();
        if (userIds == null || userIds.isEmpty()) {
            throw new BadRequestException("Danh sách người dùng không được để trống khi chia sẻ theo nhóm");
        }
        validateNoSelfSharing(callerUserId, userIds);

        // Kiểm tra loại trừ lẫn nhau: Đang ở Public link và không có cờ ghi đè
        if (existingShare != null
                && existingShare.isExplicitMode()
                && (Boolean.TRUE.equals(existingShare.getIsPublic()) || isPublicMode(existingShare.getShareMode()))
                && !overrideExisting) {
            throw new DuplicateResourceException(
                    "Node đang ở chế độ chia sẻ công khai. Không thể đồng thời chia sẻ cho nhóm người dùng. " +
                    "Hãy thu hồi link công khai trước khi chuyển đổi."
            );
        }

        FsShare share = (existingShare != null)
                ? existingShare
                : FsShare.builder().node(node).createdBy(callerUserId).build();
        share.setShareMode(FsShare.ShareMode.USER_GROUP);
        share.setIsPublic(false);
        ensureShareTokenAndUrl(share);
        share.setPermission(permissionEntity);
        share.setExpiresAt(request.getExpiresAt());
        share.setMaxAccessCount(null);
        share.setAccessCount(0);
        share.setStatus(FsShare.ShareStatus.ACTIVE);

        FsShare savedShare = fsShareRepository.save(share);

        fsNodeShareUserRepository.deleteByNodeId(node.getId());
        fsNodeShareUserRepository.flush();
        for (UUID uid : new LinkedHashSet<>(userIds)) {
            FsNodeShareUser shareUser = FsNodeShareUser.builder()
                    .node(node)
                    .userId(uid)
                    .permission(permissionEntity)
                    .grantedBy(callerUserId)
                    .build();
            fsNodeShareUserRepository.save(shareUser);
        }

        FsShare refreshedShare = cascadeResetDescendantOverridesToInheritedIfFolder(node, savedShare);
        FsShare parentShare = findNearestActiveExplicitAncestorShare(node).orElse(null);
        return buildShareDetailResponse(node, refreshedShare, refreshedShare, false, parentShare);
    }

    private NodeShareDetailResponse configurePublicLinkShare(
            FsNode node,
            UUID callerUserId,
            FsNodePermission permissionEntity,
            ConfigureShareRequest request,
            FsShare existingShare,
            boolean overrideExisting
    ) {
        // Kiểm tra loại trừ lẫn nhau
        List<FsNodeShareUser> existingUsers = fsNodeShareUserRepository.findByNodeId(node.getId());
        if (!existingUsers.isEmpty() && !overrideExisting) {
            throw new DuplicateResourceException(
                    "Node đang ở chế độ chia sẻ theo nhóm người dùng. Không thể đồng thời chia sẻ công khai. " +
                    "Hãy thu hồi chế độ chia sẻ nhóm trước khi chuyển đổi."
            );
        }

        if (overrideExisting && !existingUsers.isEmpty()) {
            fsNodeShareUserRepository.deleteByNodeId(node.getId());
            fsNodeShareUserRepository.flush();
        }

        FsShare share = (existingShare != null)
                ? existingShare
                : FsShare.builder().node(node).createdBy(callerUserId).build();
        if (!isPublicMode(share.getShareMode())) {
            share.setAccessCount(0);
        }
        share.setShareMode(FsShare.ShareMode.PUBLIC_LINK);
        share.setIsPublic(true);
        ensureShareTokenAndUrl(share);
        share.setPermission(permissionEntity);
        share.setExpiresAt(request.getExpiresAt());
        share.setMaxAccessCount(request.getMaxAccessCount());
        share.setStatus(FsShare.ShareStatus.ACTIVE);

        FsShare savedShare = fsShareRepository.save(share);

        FsShare refreshedShare = cascadeResetDescendantOverridesToInheritedIfFolder(node, savedShare);
        FsShare parentShare = findNearestActiveExplicitAncestorShare(node).orElse(null);
        return buildShareDetailResponse(node, refreshedShare, refreshedShare, false, parentShare);
    }

    private FsShare cascadeResetDescendantOverridesToInheritedIfFolder(FsNode node, FsShare savedShare) {
        if (!Boolean.TRUE.equals(node.getIsFolder())
                || node.getMaterializedPath() == null
                || node.getMaterializedPath().isBlank()) {
            return savedShare;
        }
        fsNodeShareUserRepository.deleteAllByDescendantNodes(node.getMaterializedPath(), node.getId());
        fsShareRepository.resetDescendantExplicitSharesToInherited(node.getMaterializedPath(), node.getId());
        return fsShareRepository.findByNodeId(node.getId()).orElse(savedShare);
    }

    private void clearShareToRevoked(FsShare share) {
        share.setShareMode(FsShare.ShareMode.NONE);
        share.setIsPublic(false);
        share.setShareToken(null);
        share.setSharedUrl(null);
        share.setPermission(null);
        share.setExpiresAt(null);
        share.setMaxAccessCount(null);
        share.setAccessCount(0);
        share.setStatus(FsShare.ShareStatus.REVOKED);
    }

    private FsShare ensureInheritedShareRecord(FsNode node, UUID callerUserId, FsShare ownShare) {
        boolean needsSave = false;
        FsShare target = ownShare;
        if (target == null) {
            target = FsShare.builder()
                    .node(node)
                    .createdBy(callerUserId)
                    .shareMode(FsShare.ShareMode.INHERITED)
                    .isPublic(false)
                    .status(FsShare.ShareStatus.ACTIVE)
                    .accessCount(0)
                    .build();
            needsSave = true;
        } else {
            if (target.getShareMode() != FsShare.ShareMode.INHERITED) {
                target.setShareMode(FsShare.ShareMode.INHERITED);
                needsSave = true;
            }
            if (Boolean.TRUE.equals(target.getIsPublic())) {
                target.setIsPublic(false);
                needsSave = true;
            }
            if (target.getStatus() != FsShare.ShareStatus.ACTIVE) {
                target.setStatus(FsShare.ShareStatus.ACTIVE);
                needsSave = true;
            }
            if (target.getPermission() != null) {
                target.setPermission(null);
                needsSave = true;
            }
            if (target.getExpiresAt() != null) {
                target.setExpiresAt(null);
                needsSave = true;
            }
            if (target.getMaxAccessCount() != null) {
                target.setMaxAccessCount(null);
                needsSave = true;
            }
        }

        if (target.getShareToken() == null || target.getShareToken().isBlank()
                || target.getSharedUrl() == null || target.getSharedUrl().isBlank()) {
            ensureShareTokenAndUrl(target);
            needsSave = true;
        }

        return needsSave ? fsShareRepository.save(target) : target;
    }

    // Tìm node tổ tiên nào mới là node tạo link chia sẻ ban đầu, không loại trừ node được duyệt chưa có link chia sẻ, duyệt toàn bộ đến root
    private Optional<FsShare> findNearestActiveExplicitAncestorShare(FsNode node) {
        // Duyệt trực tiếp bằng ltree trong database
        return fsShareRepository.findNearestActiveExplicitAncestorShare(node.getMaterializedPath(), node.getId());
    }

    private NodeShareDetailResponse buildPrivateDetailResponse(FsNode node) {
        return NodeShareDetailResponse.builder()
                .nodeId(node.getId())
                .nodeName(node.getName())
                .isFolder(node.getIsFolder())
                .shareMode(MODE_PRIVATE)
                .permission(null)
                .isInherited(false)
                .hasParentShare(false)
                .users(Collections.emptyList())
                .build();
    }

    private void ensureShareTokenAndUrl(FsShare share) {
        if (share.getShareToken() == null || share.getShareToken().isBlank()) {
            share.setShareToken(generateUniqueToken());
        }
        String host = (frontendHost != null && !frontendHost.isBlank()) ? frontendHost : "localhost";
        UriComponentsBuilder uriBuilder = UriComponentsBuilder.newInstance()
                .scheme("http")
                .host(host);
        if (frontendPort > 0 && frontendPort != 80 && frontendPort != 443) {
            uriBuilder.port(frontendPort);
        }
        URI shareUrl = uriBuilder
                .path("/")
                .queryParam("share", share.getShareToken())
                .build()
                .toUri();
        share.setSharedUrl(shareUrl.toString());
    }

    private NodeShareDetailResponse buildShareDetailResponse(FsNode node, FsShare share) {
        return buildShareDetailResponse(node, share, share, false, null);
    }

    private NodeShareDetailResponse buildShareDetailResponse(
            FsNode linkNode,
            FsShare linkShare,
            FsShare policyShare,
            boolean inherited,
            FsShare parentShare
    ) {
        String permCode = (policyShare.getPermission() != null && policyShare.getPermission().getCode() != null)
                ? policyShare.getPermission().getCode().name()
                : null;

        String modeName = (policyShare.getShareMode() != null) ? policyShare.getShareMode().name() : MODE_PRIVATE;
        if (isGroupMode(policyShare.getShareMode())) {
            modeName = MODE_USER_GROUP;
        } else if (isPublicMode(policyShare.getShareMode())) {
            modeName = MODE_PUBLIC_LINK;
        }

        List<SharedUserItemResponse> users = Collections.emptyList();
        if (isGroupMode(policyShare.getShareMode()) && policyShare.getNode() != null) {
            List<FsNodeShareUser> shareUsers = fsNodeShareUserRepository.findByNodeId(policyShare.getNode().getId());
            users = shareUsers.stream().map(u -> {
                String username = null;
                Optional<FsUser> fsUserOpt = fsUserRepository.findById(u.getUserId());
                if (fsUserOpt.isPresent() && fsUserOpt.get().getStoragePrefix() != null) {
                    username = fsUserOpt.get().getStoragePrefix()
                            .replaceFirst("^users/", "")
                            .replaceFirst("/$", "");
                }
                return SharedUserItemResponse.builder()
                        .userId(u.getUserId())
                        .username(username)
                        .permission(u.getPermission() != null ? u.getPermission().getCode().name() : permCode)
                        .createdAt(u.getCreatedAt())
                        .build();
            }).collect(Collectors.toList());
        }

        FsNode inheritedSourceNode = (inherited && parentShare != null) ? parentShare.getNode() : null;
        FsNode parentSourceNode = (parentShare != null) ? parentShare.getNode() : null;

        return NodeShareDetailResponse.builder()
                .nodeId(linkNode.getId())
                .nodeName(linkNode.getName())
                .isFolder(linkNode.getIsFolder())
                .shareMode(modeName)
                .permission(permCode)
                .sharedUrl(linkShare.getSharedUrl())
                .shareToken(linkShare.getShareToken())
                .expiresAt(policyShare.getExpiresAt())
                .maxAccessCount(policyShare.getMaxAccessCount())
                .accessCount(policyShare.getAccessCount())
                .status(policyShare.getStatus() != null ? policyShare.getStatus().name() : null)
                .isInherited(inherited)
                .inheritedFromNodeId(inheritedSourceNode != null ? inheritedSourceNode.getId() : null)
                .inheritedFromNodeName(inheritedSourceNode != null ? inheritedSourceNode.getName() : null)
                .hasParentShare(parentSourceNode != null)
                .parentShareNodeId(parentSourceNode != null ? parentSourceNode.getId() : null)
                .parentShareNodeName(parentSourceNode != null ? parentSourceNode.getName() : null)
                .users(users)
                .createdAt(linkShare.getCreatedAt())
                .updatedAt(linkShare.getUpdatedAt())
                .build();
    }

    private String generateUniqueToken() {
        int maxRetries = 5;
        for (int i = 0; i < maxRetries; i++) {
            String token = shareTokenGenerator.generateToken();
            if (!fsShareRepository.existsByShareToken(token)) {
                return token;
            }
        }
        throw new IllegalStateException("Không thể sinh token chia sẻ " + maxRetries + " lần thử.");
    }

    public FsNode getNodeAndValidateOwner(UUID callerUserId, Long nodeId) {
        if (callerUserId == null) {
            throw new AccessDeniedException("Yêu cầu xác thực danh tính người dùng");
        }
        FsNode node = fsNodeRepository.findById(nodeId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy file hoặc thư mục hoặc đã bị xóa"));

        if (node.isDeleted()) {
            throw new ResourceNotFoundException("Không tìm thấy file hoặc thư mục hoặc đã bị xóa");
        }

        if (node.getUser() == null || !callerUserId.equals(node.getUser().getId())) {
            throw new AccessDeniedException("Chỉ chủ sở hữu mới có quyền thực hiện thao tác chia sẻ trên tệp/thư mục này");
        }
        return node;
    }

    public FsShare.ShareMode parseShareMode(String rawMode) {
        if (rawMode == null || rawMode.isBlank()) {
            throw new BadRequestException("share_mode không được để trống");
        }

        try {
            return FsShare.ShareMode.valueOf(rawMode);
        } catch (IllegalArgumentException e) {
            throw new BadRequestException("share_mode không hợp lệ (" + rawMode + ").");
        }
    }

    public boolean isGroupMode(FsShare.ShareMode mode) {
        return mode == FsShare.ShareMode.GROUP || mode == FsShare.ShareMode.USER_GROUP;
    }

    public boolean isPublicMode(FsShare.ShareMode mode) {
        return mode == FsShare.ShareMode.PUBLIC || mode == FsShare.ShareMode.PUBLIC_LINK;
    }

    public boolean isNoneMode(FsShare.ShareMode mode) {
        return mode == null || mode == FsShare.ShareMode.NONE;
    }

    public FsNodePermission getValidPermission(String permission) {
        if (permission == null || permission.isBlank()) {
            throw new BadRequestException("permission không được để trống.");
        }
        return fsNodePermissionRepository.findByCodeString(permission)
                .orElseThrow(() -> new BadRequestException("Mã quyền không hợp lệ (" + permission + ")."));
    }

    public void validateNoSelfSharing(UUID callerUserId, List<UUID> userIds) {
        if (userIds.contains(callerUserId)) {
            throw new BadRequestException("Không thể chia sẻ tệp hoặc thư mục cho chính mình");
        }
    }
}
