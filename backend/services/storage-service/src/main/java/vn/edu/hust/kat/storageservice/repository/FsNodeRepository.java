package vn.edu.hust.kat.storageservice.repository;

import lombok.NonNull;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import vn.edu.hust.kat.storageservice.dto.request.UpdateNodeRequest;
import vn.edu.hust.kat.storageservice.entity.FsNode;
import vn.edu.hust.kat.storageservice.entity.FsUser;

import java.time.LocalDateTime;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

@Repository
public interface FsNodeRepository extends JpaRepository<FsNode, Long>, JpaSpecificationExecutor<FsNode> {

    // Tìm node cha của user
    Optional<FsNode> findByUserIdAndParentIsNull(UUID userId);

    boolean existsByParentAndName(FsNode parent, String name);

    @Query("""
        SELECT n FROM FsNode n
        WHERE n.user.id = :userId
          AND n.parent.id = :parentId
          AND n.name = :name
          AND n.deletedAt IS NULL
          AND (n.nodeStatus IS NULL OR n.nodeStatus != 'DELETED')
        """)
    Optional<FsNode> findActiveNodeByParentIdAndName(
            @Param("userId") UUID userId,
            @Param("parentId") Long parentId,
            @Param("name") String name
    );

    Optional<FsNode> findFirstByFileHashAndNodeStatusAndDeletedAtIsNull(String fileHash, FsNode.Status nodeStatus);

    Optional<FsNode> findByS3ObjectKeyAndNodeStatus(String s3ObjectKey, FsNode.Status nodeStatus);

    @Query("""
        SELECT n FROM FsNode n
        WHERE n.user.id = :userId
          AND n.parent.id = :parentId
          AND n.name = :name
          AND n.fileHash = :fileHash
          AND n.sizeBytes = :sizeBytes
          AND n.nodeStatus = 'PENDING'
          AND n.deletedAt IS NULL
          AND n.multipartUploadId IS NOT NULL
        """)
    Optional<FsNode> findResumableMultipartNode(
            @Param("userId") UUID userId,
            @Param("parentId") Long parentId,
            @Param("name") String name,
            @Param("fileHash") String fileHash,
            @Param("sizeBytes") Long sizeBytes
    );

    Optional<FsNode> findByIdAndUserIdAndMultipartUploadIdAndNodeStatus(
            Long id,
            UUID userId,
            String multipartUploadId,
            FsNode.Status nodeStatus
    );

    @Query(value = """
       SELECT n.* FROM fs_nodes n
       WHERE n.user_id = :userId 
          AND n.is_starred = true 
          AND n.deleted_at IS NULL 
          AND (n.node_status IS NULL OR n.node_status != 'DELETED')
       """,
            countQuery = """
        SELECT count(*) FROM fs_nodes n
        WHERE n.user_id = :userId
          AND n.is_starred = true
          AND n.deleted_at IS NULL
          AND (n.node_status IS NULL OR n.node_status != 'DELETED')
        """,
            nativeQuery = true)
    Page<FsNode> findStarredNodes(@Param("userId") UUID userId, Pageable pageable);

    void deleteById(@NonNull Long id);

    @Query("SELECT n FROM FsNode n WHERE n.user.id = :userId AND n.parent IS NULL AND n.name = :name")
    Optional<FsNode> findRootNodeByName(@Param("userId") UUID userId, @Param("name") String name);

    @Query(value = """
    SELECT EXISTS (
        SELECT 1
        FROM fs_nodes child
        JOIN fs_nodes parent
          ON parent.id = :parentNodeId
        WHERE child.id = :childNodeId
          AND child.path <@ parent.path
          AND child.id <> parent.id
    )
    """, nativeQuery = true)
    boolean isDescendant(
            @Param("childNodeId") Long childNodeId,
            @Param("parentNodeId") Long parentNodeId
    );

    @Query(value = """
    SELECT EXISTS (
        SELECT 1
        FROM fs_nodes ancestor
        JOIN fs_nodes descendant
          ON descendant.id = :descendantNodeId
        WHERE ancestor.id = :ancestorNodeId
          AND ancestor.path @> descendant.path
          AND ancestor.id <> descendant.id
    )
    """, nativeQuery = true)
    boolean isAncestor(
            @Param("ancestorNodeId") Long ancestorNodeId,
            @Param("descendantNodeId") Long descendantNodeId
    );

    default Page<FsNode> findChildNodesWithLtree(
            UUID userId,
            String parentPath,
            Boolean isFolder,
            String name,
            String mimeType,
            Pageable pageable
    ) {
        return findChildNodesWithLtree(userId, parentPath, isFolder, name, mimeType, false, pageable);
    }

    @Query(value = """
        SELECT * FROM fs_nodes 
        WHERE user_id = :userId 
          AND path <@ CAST(:parentPath AS ltree) 
          AND (
              (CAST(:recursive AS boolean) = true AND path <> CAST(:parentPath AS ltree))
              OR (CAST(:recursive AS boolean) = false AND nlevel(path) = nlevel(CAST(:parentPath AS ltree)) + 1)
          )
          AND deleted_at IS NULL 
          AND node_status = 'ACTIVE'
          AND (CAST(:isFolder AS boolean) IS NULL OR is_folder = CAST(:isFolder AS boolean)) 
          AND (:name IS NULL OR name ILIKE CONCAT('%', CAST(:name AS text), '%')) 
          AND (:mimeType IS NULL OR mime_type = CAST(:mimeType AS varchar))
        """,
            countQuery = """
        SELECT count(*) FROM fs_nodes 
        WHERE user_id = :userId 
          AND path <@ CAST(:parentPath AS ltree) 
          AND (
              (CAST(:recursive AS boolean) = true AND path <> CAST(:parentPath AS ltree))
              OR (CAST(:recursive AS boolean) = false AND nlevel(path) = nlevel(CAST(:parentPath AS ltree)) + 1)
          )
          AND deleted_at IS NULL 
          AND node_status = 'ACTIVE'
          AND (CAST(:isFolder AS boolean) IS NULL OR is_folder = CAST(:isFolder AS boolean)) 
          AND (:name IS NULL OR name ILIKE CONCAT('%', CAST(:name AS text), '%')) 
          AND (:mimeType IS NULL OR mime_type = CAST(:mimeType AS varchar))
        """,
            nativeQuery = true)
    Page<FsNode> findChildNodesWithLtree(
            @Param("userId") UUID userId,
            @Param("parentPath") String parentPath,
            @Param("isFolder") Boolean isFolder,
            @Param("name") String name,
            @Param("mimeType") String mimeType,
            @Param("recursive") boolean recursive,
            Pageable pageable
    );

    @Modifying
    @Query(value = """
        UPDATE fs_nodes
        SET parent_id = :dstNodeId,
            path = CAST(:dstParentPath AS ltree) || CAST(:srcNodeId AS ltree ),
            updated_at = LOCALTIMESTAMP
        WHERE id = :srcNodeId AND is_folder = false
    """, nativeQuery = true)
    int moveFile(
           @Param("srcNodeId") Long srcNodeId,
           @Param("dstNodeId") Long dstNodeId,
           @Param("dstParentPath") String dstParentPath
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        UPDATE fs_nodes
        SET parent_id = CASE
                            WHEN id = :srcNodeId THEN :dstNodeId
                            ELSE parent_id
                        END,
            path = CAST(:dstNodePath AS ltree) || subpath(path, nlevel(CAST(:srcNodePath AS ltree)) - 1),
            updated_at = LOCALTIMESTAMP
        WHERE path <@ CAST(:srcNodePath AS ltree)
    """, nativeQuery = true)
    int moveFolderAndDescendents(
            @Param("srcNodeId") Long srcNodeId,
            @Param("dstNodeId") Long dstNodeId,
            @Param("srcNodePath") String srcNodePath,
            @Param("dstNodePath") String dstNodePath
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
    UPDATE fs_nodes
        SET node_status = 'DELETED',
            delete_batch_id = :deleteBatchId,
            deleted_at = LOCALTIMESTAMP,
            updated_at = LOCALTIMESTAMP
        WHERE user_id = :userId
          AND :nodePath IS NOT NULL
          AND :nodePath <> ''
          AND path <@ CAST(:nodePath AS ltree)
          AND deleted_at IS NULL
          AND delete_batch_id IS NULL
    """, nativeQuery = true)
    int softDeleteFolderAndDescendants(
            @Param("userId") UUID userId,
            @Param("nodePath") String nodePath,
            @Param("deleteBatchId") UUID deleteBatchId
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        UPDATE fs_nodes
        SET node_status = 'DELETED',
            delete_batch_id = :deleteBatchId,
            deleted_at = LOCALTIMESTAMP,
            updated_at = LOCALTIMESTAMP
        WHERE user_id = :userId
          AND id = :nodeId
          AND is_folder = false
          AND deleted_at IS NULL
          AND delete_batch_id IS NULL
    """, nativeQuery = true)
    int softDeleteFile(
            @Param("userId") UUID userId,
            @Param("nodeId") Long nodeId,
            @Param("deleteBatchId") UUID deleteBatchId
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        UPDATE fs_nodes
        SET node_status = 'ACTIVE',
            deleted_at = NULL,
            delete_batch_id = NULL,
            updated_at = LOCALTIMESTAMP
        WHERE user_id = :userId
          AND delete_batch_id = :deleteBatchId
          AND :nodePath IS NOT NULL
          AND :nodePath <> ''
          AND path <@ CAST(:nodePath AS ltree)
    """, nativeQuery = true)
    int restoreFolderAndDescendants(
            @Param("userId") UUID userId,
            @Param("nodePath") String nodePath,
            @Param("deleteBatchId") UUID deleteBatchId
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        UPDATE fs_nodes
        SET node_status = 'ACTIVE',
            deleted_at = NULL,
            delete_batch_id = NULL,
            updated_at = LOCALTIMESTAMP
        WHERE user_id = :userId
          AND id = :nodeId
          AND is_folder = false
          AND delete_batch_id = :deleteBatchId
        """, nativeQuery = true)
    int restoreFile(
            @Param("userId") UUID userId,
            @Param("nodeId") Long nodeId,
            @Param("deleteBatchId") UUID deleteBatchId
    );

    @Query(value = """
        SELECT EXISTS (
            SELECT 1 FROM fs_nodes
            WHERE user_id = :userId
              AND ((CAST(:parentId AS bigint) IS NULL AND parent_id IS NULL) OR parent_id = CAST(:parentId AS bigint))
              AND name = CAST(:name AS varchar)
              AND id != CAST(:nodeId AS bigint)
              AND deleted_at IS NULL
              AND (node_status IS NULL OR node_status != 'DELETED')
        )
        """, nativeQuery = true)
    boolean existsActiveNodeByParentAndName(
            @Param("userId") UUID userId,
            @Param("parentId") Long parentId,
            @Param("name") String name,
            @Param("nodeId") Long nodeId
    );

    @Query(value = """
        SELECT * FROM fs_nodes
        WHERE user_id = :userId 
          AND (deleted_at IS NOT NULL OR node_status = 'DELETED') 
          AND (
              (:parentId IS NOT NULL AND parent_id = :parentId)
              OR (:parentId IS NULL AND (
                  parent_id IS NULL OR parent_id NOT IN (
                      SELECT fn.id FROM fs_nodes fn 
                      WHERE fn.user_id = :userId 
                        AND (fn.deleted_at IS NOT NULL OR fn.node_status = 'DELETED')
                  )
              ))
          )
          AND (CAST(:isFolder AS boolean) IS NULL OR is_folder = CAST(:isFolder AS boolean)) 
          AND (:name IS NULL OR name ILIKE CONCAT('%', CAST(:name AS text), '%')) 
          AND (:mimeType IS NULL OR mime_type = CAST(:mimeType AS varchar))
        """,
            countQuery = """
        SELECT count(*) FROM fs_nodes
        WHERE user_id = :userId
          AND (deleted_at IS NOT NULL OR node_status = 'DELETED')
          AND (
              (:parentId IS NOT NULL AND parent_id = :parentId)
              OR (:parentId IS NULL AND (
                  parent_id IS NULL OR parent_id NOT IN (
                      SELECT fn.id FROM fs_nodes fn
                      WHERE fn.user_id = :userId
                        AND (fn.deleted_at IS NOT NULL OR fn.node_status = 'DELETED')
                  )
              ))
          )
          AND (CAST(:isFolder AS boolean) IS NULL OR is_folder = CAST(:isFolder AS boolean))
          AND (:name IS NULL OR name ILIKE CONCAT('%', CAST(:name AS text), '%'))
          AND (:mimeType IS NULL OR mime_type = CAST(:mimeType AS varchar))
        """, nativeQuery = true)
    Page<FsNode> findTrashNodes(
            @Param("userId") UUID userId,
            @Param("parentId") Long parentId,
            @Param("isFolder") Boolean isFolder,
            @Param("name") String name,
            @Param("mimeType") String mimeType,
            Pageable pageable
    );

    @Query(value = """
        SELECT * FROM fs_nodes
        WHERE user_id = :userId 
          AND (deleted_at IS NOT NULL OR node_status = 'DELETED')
    """, nativeQuery = true)
    List<FsNode> findAllTrashByUserId(@Param("userId") UUID userId);

    @Query(value = """
        SELECT * FROM fs_nodes
        WHERE user_id = :userId 
          AND id IN (:ids)
          AND (deleted_at IS NOT NULL OR node_status = 'DELETED')
    """, nativeQuery = true)
    List<FsNode> findTrashNodesByIds(@Param("userId") UUID userId, @Param("ids") List<Long> ids);

    @Query(value = """
        SELECT * FROM fs_nodes
        WHERE user_id = :userId
          AND id = :id
          AND (deleted_at IS NOT NULL OR node_status = 'DELETED')
    """, nativeQuery = true)
    Optional<FsNode> findTrashNodeByIdAndUserId(@Param("id") Long id, @Param("userId") UUID userId);

    @Query(value = """
        SELECT * FROM fs_nodes
        WHERE user_id = :userId 
          AND path <@ CAST(:nodePath AS ltree)
          AND (deleted_at IS NOT NULL OR node_status = 'DELETED')
    """, nativeQuery = true)
    List<FsNode> findDescendantsIncludingSelfInTrash(@Param("userId") UUID userId, @Param("nodePath") String nodePath);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        DELETE FROM fs_nodes
        WHERE user_id = :userId
          AND id IN (:ids)
    """, nativeQuery = true)
    int deletePermanent(@Param("userId") UUID userId, @Param("ids") List<Long> ids);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        DELETE FROM fs_nodes 
        WHERE user_id = :userId 
          AND (deleted_at IS NOT NULL OR node_status = 'DELETED')
    """, nativeQuery = true)
    int deleteAllTrashByUserId(@Param("userId") UUID userId);

    @Query(value = """
        SELECT * FROM fs_nodes
        WHERE user_id = :userId
    """, nativeQuery = true)
    List<FsNode> findAllByUserId(@Param("userId") UUID userId);

    @Query(value = """
        SELECT * FROM fs_nodes
        WHERE user_id = :ownerId
          AND path <@ CAST(:folderPath AS ltree)
          AND deleted_at IS NULL
          AND (
              (is_folder = true AND (node_status IS NULL OR node_status = 'ACTIVE'))
              OR (is_folder = false AND node_status = 'ACTIVE')
          )
        ORDER BY nlevel(path) ASC, is_folder DESC, name ASC
        """, nativeQuery = true)
    List<FsNode> findActiveSubtreeByPath(
            @Param("ownerId") UUID ownerId,
            @Param("folderPath") String folderPath
    );

    @Query(value = """
        SELECT DISTINCT s3_object_key
        FROM fs_nodes
        WHERE user_id <> :userId
          AND s3_object_key IS NOT NULL
          AND s3_object_key IN (:objectKeys)
    """, nativeQuery = true)
    Set<String> findObjectKeysReferencedByOtherUsers(
            @Param("userId") UUID userId,
            @Param("objectKeys") Collection<String> objectKeys
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        DELETE FROM fs_nodes
        WHERE user_id = :userId
    """, nativeQuery = true)
    int deleteAllByUserId(@Param("userId") UUID userId);

    @Query(value = """
        SELECT id FROM fs_nodes
        WHERE id = :nodeId
        FOR UPDATE
        """, nativeQuery = true)
    Optional<Long> lockNodeById(@Param("nodeId") Long nodeId);

    @Query(value = """
        SELECT name FROM fs_nodes
        WHERE user_id = :userId
          AND ((CAST(:parentId AS bigint) IS NULL AND parent_id IS NULL) OR parent_id = CAST(:parentId AS bigint))
          AND name LIKE CAST(:likePattern AS varchar) ESCAPE '\\'
          AND id <> COALESCE(CAST(:excludeNodeId AS bigint), -1)
          AND deleted_at IS NULL
          AND (node_status IS NULL OR node_status <> 'DELETED')
        """, nativeQuery = true)
    List<String> findActiveSiblingNamesByPrefix(
            @Param("userId") UUID userId,
            @Param("parentId") Long parentId,
            @Param("likePattern") String likePattern,
            @Param("excludeNodeId") Long excludeNodeId
    );

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = """
        UPDATE fs_nodes
        SET name = :newName,
            updated_at = LOCALTIMESTAMP
        WHERE id = :nodeId
        """, nativeQuery = true)
    int renameNode(@Param("nodeId") Long nodeId, @Param("newName") String newName);
}
