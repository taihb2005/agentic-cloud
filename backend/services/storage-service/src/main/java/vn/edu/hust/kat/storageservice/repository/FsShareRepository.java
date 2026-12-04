package vn.edu.hust.kat.storageservice.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import vn.edu.hust.kat.storageservice.entity.FsNode;
import vn.edu.hust.kat.storageservice.entity.FsShare;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface FsShareRepository extends JpaRepository<FsShare, UUID> {

    Optional<FsShare> findByNodeId(Long nodeId);

    Optional<FsShare> findByNode(FsNode node);

    Optional<FsShare> findByShareToken(String shareToken);

    boolean existsByShareToken(String shareToken);

    void deleteByNodeId(Long nodeId);

    @Query(value = """
        SELECT s.*
        FROM fs_shares s
        JOIN fs_nodes a ON s.node_id = a.id
        WHERE a.path @> CAST(:nodePath AS ltree)
          AND a.id <> :nodeId
          AND a.deleted_at IS NULL
          AND (a.node_status IS NULL OR a.node_status <> 'DELETED')
          AND s.share_mode IN ('PUBLIC_LINK', 'PUBLIC', 'USER_GROUP', 'GROUP')
          AND s.status = 'ACTIVE'
          AND (s.expires_at IS NULL OR s.expires_at > CURRENT_TIMESTAMP)
        ORDER BY nlevel(a.path) DESC
        LIMIT 1
    """, nativeQuery = true)
    Optional<FsShare> findNearestActiveExplicitAncestorShare(
            @Param("nodePath") String nodePath,
            @Param("nodeId") Long nodeId
    );

    @Query(value = """
        SELECT s.*
        FROM fs_shares s
        JOIN fs_nodes a ON s.node_id = a.id
        WHERE a.path @> CAST(:nodePath AS ltree)
          AND a.id <> :nodeId
          AND a.deleted_at IS NULL
          AND (a.node_status IS NULL OR a.node_status <> 'DELETED')
          AND s.share_mode IN ('PUBLIC_LINK', 'PUBLIC', 'USER_GROUP', 'GROUP')
          AND s.status IN ('ACTIVE', 'EXPIRED')
        ORDER BY nlevel(a.path) DESC
        LIMIT 1
    """, nativeQuery = true)
    Optional<FsShare> findNearestExplicitAncestorShare(
            @Param("nodePath") String nodePath,
            @Param("nodeId") Long nodeId
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        UPDATE fs_shares
        SET share_mode = 'INHERITED',
            is_public = false,
            permission_id = NULL,
            expires_at = NULL,
            max_access_count = NULL,
            access_count = 0,
            status = 'ACTIVE',
            updated_at = LOCALTIMESTAMP
        WHERE node_id IN (
            SELECT id FROM fs_nodes
            WHERE path <@ CAST(:folderPath AS ltree)
              AND id <> :folderId
        )
          AND share_mode IN ('PUBLIC_LINK', 'PUBLIC', 'USER_GROUP', 'GROUP')
    """, nativeQuery = true)
    int resetDescendantExplicitSharesToInherited(
            @Param("folderPath") String folderPath,
            @Param("folderId") Long folderId
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        UPDATE fs_shares
        SET share_mode = 'NONE',
            is_public = false,
            share_token = NULL,
            shared_url = NULL,
            permission_id = NULL,
            expires_at = NULL,
            max_access_count = NULL,
            access_count = 0,
            status = 'REVOKED',
            updated_at = LOCALTIMESTAMP
        WHERE node_id IN (
            SELECT id FROM fs_nodes
            WHERE path <@ CAST(:folderPath AS ltree)
              AND id <> :folderId
        )
          AND share_mode <> 'NONE'
    """, nativeQuery = true)
    int revokeAllDescendantShares(
            @Param("folderPath") String folderPath,
            @Param("folderId") Long folderId
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        UPDATE fs_shares
        SET share_mode = 'NONE',
            is_public = false,
            share_token = NULL,
            shared_url = NULL,
            permission_id = NULL,
            expires_at = NULL,
            max_access_count = NULL,
            access_count = 0,
            status = 'REVOKED',
            updated_at = LOCALTIMESTAMP
        WHERE node_id IN (
            SELECT id FROM fs_nodes
            WHERE path <@ CAST(:nodePath AS ltree)
        )
          AND share_mode = 'INHERITED'
    """, nativeQuery = true)
    int revokeInheritedSharesInSubtree(@Param("nodePath") String nodePath);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        DELETE FROM fs_shares
        WHERE created_by = :userId
           OR node_id IN (SELECT id FROM fs_nodes WHERE user_id = :userId)
    """, nativeQuery = true)
    int deleteAllByUserIdOrNodeOwnerId(@Param("userId") UUID userId);
}
