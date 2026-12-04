package vn.edu.hust.kat.storageservice.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.exception.ResourceNotFoundException;
import vn.edu.hust.kat.storageservice.dto.response.EffectiveAccessResponse;
import vn.edu.hust.kat.storageservice.dto.response.NodeOwnerResponse;
import vn.edu.hust.kat.storageservice.dto.response.PagedResponse;
import vn.edu.hust.kat.storageservice.dto.response.SharedWithMeNodeResponse;
import vn.edu.hust.kat.storageservice.entity.FsNode;
import vn.edu.hust.kat.storageservice.entity.FsNodePermission;
import vn.edu.hust.kat.storageservice.entity.FsNodeShareUser;
import vn.edu.hust.kat.storageservice.entity.FsShare;
import vn.edu.hust.kat.storageservice.entity.FsUser;
import vn.edu.hust.kat.storageservice.repository.FsNodeRepository;
import vn.edu.hust.kat.storageservice.repository.FsNodeShareUserRepository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class SharedNodesService {

    private final FsNodeRepository fsNodeRepository;
    private final FsNodeShareUserRepository fsNodeShareUserRepository;

    /**
     * Danh sách File/Folder Được Chia Sẻ với Tôi (GET /storage-service/nodes/shared-with-me)
     */
    @Transactional(readOnly = true)
    public PagedResponse<SharedWithMeNodeResponse> getSharedWithMe(
            UUID userId,
            String nodeType,
            String permission,
            String name,
            int page,
            int size,
            String sort
    ) {
        if (userId == null) {
            throw new AccessDeniedException("Người dùng chưa được xác thực");
        }

        Boolean isFolder = null;
        if (nodeType != null && !nodeType.isBlank()) {
            String upper = nodeType.trim().toUpperCase();
            if ("FOLDER".equals(upper)) {
                isFolder = true;
            } else if ("FILE".equals(upper)) {
                isFolder = false;
            } else {
                throw new BadRequestException("node_type không hợp lệ. Chỉ chấp nhận FILE hoặc FOLDER");
            }
        }

        FsNodePermission.PermissionCode permissionCode = null;
        if (permission != null && !permission.isBlank()) {
            String upper = permission.trim().toUpperCase();
            try {
                permissionCode = FsNodePermission.PermissionCode.valueOf(upper);
            } catch (IllegalArgumentException e) {
                throw new BadRequestException("permission không hợp lệ. Chỉ chấp nhận VIEW hoặc EDIT");
            }
        }

        String searchName = (name != null && !name.isBlank()) ? name.trim() : null;

        Sort sortObj = parseSort(sort);
        int pageNumber = Math.max(0, page);
        int pageSize = (size > 0) ? size : 20;
        Pageable pageable = PageRequest.of(pageNumber, pageSize, sortObj);

        Page<FsNodeShareUser> shareUsersPage = fsNodeShareUserRepository.findSharedWithMe(
                userId,
                isFolder,
                permissionCode,
                searchName,
                pageable
        );

        List<SharedWithMeNodeResponse> content = shareUsersPage.getContent().stream().map(su -> {
            FsNode node = su.getNode();
            FsShare share = node.getShare();

            FsUser ownerUser = node.getUser();
            String ownerUsername = null;
            if (ownerUser != null && ownerUser.getStoragePrefix() != null) {
                ownerUsername = ownerUser.getStoragePrefix()
                        .replaceFirst("^users/", "")
                        .replaceFirst("/$", "");
            }

            NodeOwnerResponse owner = NodeOwnerResponse.builder()
                    .userId(ownerUser != null ? ownerUser.getId() : null)
                    .username(ownerUsername)
                    .email(null)
                    .build();

            String permStr = (su.getPermission() != null && su.getPermission().getCode() != null)
                    ? su.getPermission().getCode().name()
                    : "VIEW";

            return SharedWithMeNodeResponse.builder()
                    .nodeId(node.getId())
                    .name(node.getName())
                    .isFolder(node.getIsFolder())
                    .mimeType(node.getMimeType())
                    .sizeBytes(node.getSizeBytes() != null ? node.getSizeBytes() : 0L)
                    .permission(permStr)
                    .shareToken(share != null ? share.getShareToken() : null)
                    .sharedUrl(share != null ? share.getSharedUrl() : null)
                    .owner(owner)
                    .sharedAt(su.getCreatedAt())
                    .build();
        }).collect(Collectors.toList());

        return PagedResponse.<SharedWithMeNodeResponse>builder()
                .content(content)
                .page(shareUsersPage.getNumber())
                .size(shareUsersPage.getSize())
                .totalElements(shareUsersPage.getTotalElements())
                .totalPages(shareUsersPage.getTotalPages())
                .last(shareUsersPage.isLast())
                .build();
    }

    /**
     * Kiểm tra Quyền Hiệu dụng trên một Node (GET /storage-service/nodes/{id}/access)
     */
    @Transactional(readOnly = true)
    public EffectiveAccessResponse checkEffectiveAccess(UUID userId, Long nodeId) {
        if (userId == null) {
            throw new AccessDeniedException("Người dùng chưa được xác thực");
        }
        if (nodeId == null) {
            throw new BadRequestException("ID của node không hợp lệ");
        }

        FsNode node = fsNodeRepository.findById(nodeId)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy tệp hoặc thư mục với ID: " + nodeId));

        if (node.isDeleted() || (node.getNodeStatus() != null && node.getNodeStatus() == FsNode.Status.DELETED)) {
            throw new ResourceNotFoundException("Tệp hoặc thư mục đã bị xóa");
        }

        boolean isOwner = node.getUser() != null && userId.equals(node.getUser().getId());

        if (isOwner) {
            return EffectiveAccessResponse.builder()
                    .nodeId(node.getId())
                    .nodeName(node.getName())
                    .isOwner(true)
                    .effectivePermission("OWNER")
                    .isInherited(false)
                    .inheritedFromNodeId(null)
                    .inheritedFromNodeName(null)
                    .canView(true)
                    .canEdit(true)
                    .build();
        }

        // Duyệt từ chính node lên các tổ tiên gần nhất theo ranh giới cấu hình share chủ động
        FsNode cur = node;
        boolean inherited = false;

        while (cur != null) {
            FsShare curShare = cur.getShare();
            if (curShare != null && curShare.isExplicitMode()) {
                if (curShare.getShareMode() == FsShare.ShareMode.PUBLIC
                        || curShare.getShareMode() == FsShare.ShareMode.PUBLIC_LINK) {
                    if (curShare.getStatus() != FsShare.ShareStatus.ACTIVE || isShareRevokedOrExpired(curShare)) {
                        throw new AccessDeniedException("Quyền chia sẻ đã hết hạn hoặc bị thu hồi");
                    }
                    if (!Boolean.TRUE.equals(curShare.getIsPublic())) {
                        throw new AccessDeniedException("PERMISSION_DENIED: Bạn không có quyền truy cập tệp hoặc thư mục này");
                    }
                    String perm = (curShare.getPermission() != null && curShare.getPermission().getCode() != null)
                            ? curShare.getPermission().getCode().name()
                            : "VIEW";
                    return buildEffectiveAccessResponse(node, perm, inherited, cur);
                }

                // USER_GROUP / GROUP explicit share: đóng vai trò ranh giới phân quyền
                Optional<FsNodeShareUser> groupShareOpt = fsNodeShareUserRepository.findByNodeIdAndUserId(cur.getId(), userId);
                if (groupShareOpt.isEmpty()) {
                    throw new AccessDeniedException("PERMISSION_DENIED: Bạn không có quyền truy cập tệp hoặc thư mục này");
                }
                if (isShareRevokedOrExpired(curShare)) {
                    throw new AccessDeniedException("Quyền chia sẻ đã hết hạn hoặc bị thu hồi");
                }
                FsNodeShareUser groupShare = groupShareOpt.get();
                String perm = (groupShare.getPermission() != null && groupShare.getPermission().getCode() != null)
                        ? groupShare.getPermission().getCode().name()
                        : "VIEW";
                return buildEffectiveAccessResponse(node, perm, inherited, cur);
            }

            Optional<FsNodeShareUser> legacyShareOpt = fsNodeShareUserRepository.findByNodeIdAndUserId(cur.getId(), userId);
            if (legacyShareOpt.isPresent()) {
                if (curShare != null && isShareRevokedOrExpired(curShare)) {
                    throw new AccessDeniedException("Quyền chia sẻ đã hết hạn hoặc bị thu hồi");
                }
                FsNodeShareUser userShare = legacyShareOpt.get();
                String perm = (userShare.getPermission() != null && userShare.getPermission().getCode() != null)
                        ? userShare.getPermission().getCode().name()
                        : "VIEW";
                return buildEffectiveAccessResponse(node, perm, inherited, cur);
            }

            cur = cur.getParent();
            inherited = true;
        }

        throw new AccessDeniedException("PERMISSION_DENIED: Bạn không có quyền truy cập tệp hoặc thư mục này");
    }

    private EffectiveAccessResponse buildEffectiveAccessResponse(
            FsNode targetNode,
            String perm,
            boolean inherited,
            FsNode sourceNode
    ) {
        boolean canView = "VIEW".equals(perm) || "EDIT".equals(perm);
        boolean canEdit = "EDIT".equals(perm);
        return EffectiveAccessResponse.builder()
                .nodeId(targetNode.getId())
                .nodeName(targetNode.getName())
                .isOwner(false)
                .effectivePermission(perm)
                .isInherited(inherited)
                .inheritedFromNodeId(inherited ? sourceNode.getId() : null)
                .inheritedFromNodeName(inherited ? sourceNode.getName() : null)
                .canView(canView)
                .canEdit(canEdit)
                .build();
    }

    private boolean isShareRevokedOrExpired(FsShare share) {
        if (share.getStatus() == FsShare.ShareStatus.REVOKED || share.getStatus() == FsShare.ShareStatus.EXPIRED) {
            return true;
        }
        return share.getExpiresAt() != null && LocalDateTime.now().isAfter(share.getExpiresAt());
    }

    private Sort parseSort(String sort) {
        if (sort == null || sort.isBlank()) {
            return Sort.by(Sort.Direction.DESC, "createdAt");
        }
        String[] parts = sort.split(",");
        String field = parts[0].trim();
        Sort.Direction direction = (parts.length > 1 && parts[1].trim().equalsIgnoreCase("asc"))
                ? Sort.Direction.ASC
                : Sort.Direction.DESC;

        if ("shared_at".equalsIgnoreCase(field) || "sharedAt".equalsIgnoreCase(field) || "created_at".equalsIgnoreCase(field)) {
            field = "createdAt";
        } else if ("name".equalsIgnoreCase(field)) {
            field = "node.name";
        } else if ("size_bytes".equalsIgnoreCase(field) || "sizeBytes".equalsIgnoreCase(field)) {
            field = "node.sizeBytes";
        }
        return Sort.by(direction, field);
    }
}
