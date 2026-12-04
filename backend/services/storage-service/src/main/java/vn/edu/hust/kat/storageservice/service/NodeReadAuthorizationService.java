package vn.edu.hust.kat.storageservice.service;

import lombok.RequiredArgsConstructor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import vn.edu.hust.kat.common.api.exception.ResourceNotFoundException;
import vn.edu.hust.kat.storageservice.entity.FsNode;
import vn.edu.hust.kat.storageservice.entity.FsNodeShareUser;
import vn.edu.hust.kat.storageservice.entity.FsShare;
import vn.edu.hust.kat.storageservice.repository.FsNodeShareUserRepository;

import java.time.LocalDateTime;
import java.util.Optional;
import java.util.UUID;

/**
 * Kiểm tra quyền đọc (Owner, Shared-with-me trực tiếp hoặc kế thừa)
 * dùng chung cho tải tệp đơn lẻ và tải thư mục / nhiều tệp dạng ZIP.
 */
@Service
@RequiredArgsConstructor
public class NodeReadAuthorizationService {

    private final FsNodeShareUserRepository fsNodeShareUserRepository;

    public record ReadAccessResult(boolean owner) {
    }

    public ReadAccessResult verifyReadAccess(UUID callerUserId, FsNode node) {
        if (callerUserId == null) {
            throw new AccessDeniedException("Người dùng chưa được xác thực");
        }
        if (node == null) {
            throw new ResourceNotFoundException("Không tìm thấy tệp hoặc thư mục");
        }
        if (node.isDeleted() || node.getDeletedAt() != null || node.getNodeStatus() == FsNode.Status.DELETED) {
            throw new ResourceNotFoundException("Tệp hoặc thư mục đã bị xóa");
        }

        if (node.getUser() != null && callerUserId.equals(node.getUser().getId())) {
            return new ReadAccessResult(true);
        }

        FsNode cur = node;
        while (cur != null) {
            FsShare curShare = cur.getShare();
            if (curShare != null && curShare.isExplicitMode()) {
                if (isShareRevokedOrExpired(curShare)) {
                    throw new AccessDeniedException("Quyền chia sẻ đã hết hạn hoặc bị thu hồi");
                }
                if (curShare.getShareMode() == FsShare.ShareMode.PUBLIC
                        || curShare.getShareMode() == FsShare.ShareMode.PUBLIC_LINK) {
                    if (Boolean.TRUE.equals(curShare.getIsPublic()) && curShare.getStatus() == FsShare.ShareStatus.ACTIVE) {
                        return new ReadAccessResult(false);
                    }
                    throw new AccessDeniedException("Bạn không có quyền truy cập tệp hoặc thư mục này");
                }

                // USER_GROUP / GROUP: dừng tại ranh giới phân quyền gần nhất
                Optional<FsNodeShareUser> groupShare = fsNodeShareUserRepository.findByNodeIdAndUserId(cur.getId(), callerUserId);
                if (groupShare.isPresent()) {
                    return new ReadAccessResult(false);
                }
                throw new AccessDeniedException("Bạn không có quyền truy cập tệp hoặc thư mục này");
            }

            Optional<FsNodeShareUser> legacyShare = fsNodeShareUserRepository.findByNodeIdAndUserId(cur.getId(), callerUserId);
            if (legacyShare.isPresent()) {
                if (curShare != null && isShareRevokedOrExpired(curShare)) {
                    throw new AccessDeniedException("Quyền chia sẻ đã hết hạn hoặc bị thu hồi");
                }
                return new ReadAccessResult(false);
            }

            cur = cur.getParent();
        }

        throw new AccessDeniedException("Bạn không có quyền truy cập tệp hoặc thư mục này");
    }

    private boolean isShareRevokedOrExpired(FsShare share) {
        if (share.getStatus() == FsShare.ShareStatus.REVOKED || share.getStatus() == FsShare.ShareStatus.EXPIRED) {
            return true;
        }
        return share.getExpiresAt() != null && LocalDateTime.now().isAfter(share.getExpiresAt());
    }
}
