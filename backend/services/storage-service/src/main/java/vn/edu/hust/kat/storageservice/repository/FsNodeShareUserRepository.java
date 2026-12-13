package vn.edu.hust.kat.storageservice.repository;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import vn.edu.hust.kat.storageservice.entity.FsNode;
import vn.edu.hust.kat.storageservice.entity.FsNodePermission;
import vn.edu.hust.kat.storageservice.entity.FsNodeShareUser;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface FsNodeShareUserRepository extends JpaRepository<FsNodeShareUser, UUID> {

    List<FsNodeShareUser> findByNodeId(Long nodeId);

    List<FsNodeShareUser> findByNode(FsNode node);

    Optional<FsNodeShareUser> findByNodeIdAndUserId(Long nodeId, UUID userId);

    boolean existsByNodeIdAndUserId(Long nodeId, UUID userId);

    void deleteByNodeId(Long nodeId);

    void deleteByNodeIdAndUserId(Long nodeId, UUID userId);

    List<FsNodeShareUser> findByUserId(UUID userId);

    List<FsNodeShareUser> findByUserIdAndNodeIdIn(UUID userId, Collection<Long> nodeIds);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        DELETE FROM fs_node_share_user
        WHERE node_id IN (
            SELECT id FROM fs_nodes
            WHERE path <@ CAST(:folderPath AS ltree)
              AND id <> :folderId
        )
    """, nativeQuery = true)
    int deleteAllByDescendantNodes(
            @Param("folderPath") String folderPath,
            @Param("folderId") Long folderId
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        DELETE FROM fs_node_share_user
        WHERE user_id = :userId
           OR granted_by = :userId
           OR node_id IN (SELECT id FROM fs_nodes WHERE user_id = :userId)
    """, nativeQuery = true)
    int deleteAllByUserIdOrNodeOwnerId(@Param("userId") UUID userId);

    @Query(value = """
        SELECT su FROM FsNodeShareUser su
        JOIN FETCH su.node n
        JOIN FETCH su.permission p
        LEFT JOIN FETCH n.user u
        LEFT JOIN FETCH n.share s
        WHERE su.userId = :userId
          AND n.deletedAt IS NULL
          AND (n.nodeStatus IS NULL OR n.nodeStatus != vn.edu.hust.kat.storageservice.entity.FsNode.Status.DELETED)
          AND (s IS NULL OR (
              s.status = vn.edu.hust.kat.storageservice.entity.FsShare.ShareStatus.ACTIVE
              AND (s.expiresAt IS NULL OR s.expiresAt > CURRENT_TIMESTAMP)
              AND (s.isPublic IS NULL OR s.isPublic = false)
              AND s.shareMode IN (
                  vn.edu.hust.kat.storageservice.entity.FsShare.ShareMode.USER_GROUP,
                  vn.edu.hust.kat.storageservice.entity.FsShare.ShareMode.GROUP
              )
          ))
          AND (:isFolder IS NULL OR n.isFolder = :isFolder)
          AND (:permissionCode IS NULL OR p.code = :permissionCode)
          AND (:name IS NULL OR :name = '' OR LOWER(n.name) LIKE LOWER(CONCAT('%', CAST(:name AS string), '%')))
        """,
        countQuery = """
        SELECT COUNT(su) FROM FsNodeShareUser su
        JOIN su.node n
        JOIN su.permission p
        LEFT JOIN n.share s
        WHERE su.userId = :userId
          AND n.deletedAt IS NULL
          AND (n.nodeStatus IS NULL OR n.nodeStatus != vn.edu.hust.kat.storageservice.entity.FsNode.Status.DELETED)
          AND (s IS NULL OR (
              s.status = vn.edu.hust.kat.storageservice.entity.FsShare.ShareStatus.ACTIVE
              AND (s.expiresAt IS NULL OR s.expiresAt > CURRENT_TIMESTAMP)
              AND (s.isPublic IS NULL OR s.isPublic = false)
              AND s.shareMode IN (
                  vn.edu.hust.kat.storageservice.entity.FsShare.ShareMode.USER_GROUP,
                  vn.edu.hust.kat.storageservice.entity.FsShare.ShareMode.GROUP
              )
          ))
          AND (:isFolder IS NULL OR n.isFolder = :isFolder)
          AND (:permissionCode IS NULL OR p.code = :permissionCode)
          AND (:name IS NULL OR :name = '' OR LOWER(n.name) LIKE LOWER(CONCAT('%', CAST(:name AS string), '%')))
        """)
    Page<FsNodeShareUser> findSharedWithMe(
            @Param("userId") UUID userId,
            @Param("isFolder") Boolean isFolder,
            @Param("permissionCode") FsNodePermission.PermissionCode permissionCode,
            @Param("name") String name,
            Pageable pageable
    );
}
