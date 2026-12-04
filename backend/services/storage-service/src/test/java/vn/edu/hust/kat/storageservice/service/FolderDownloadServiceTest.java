package vn.edu.hust.kat.storageservice.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.exception.ResourceNotFoundException;
import vn.edu.hust.kat.storageservice.config.FolderDownloadProperties;
import vn.edu.hust.kat.storageservice.dto.internal.PublicZipDownloadScope;
import vn.edu.hust.kat.storageservice.dto.internal.ZipDownloadPlan;
import vn.edu.hust.kat.storageservice.dto.request.DownloadZipRequest;
import vn.edu.hust.kat.storageservice.entity.FsNode;
import vn.edu.hust.kat.storageservice.entity.FsNodePermission;
import vn.edu.hust.kat.storageservice.entity.FsNodeShareUser;
import vn.edu.hust.kat.storageservice.entity.FsShare;
import vn.edu.hust.kat.storageservice.entity.FsUser;
import vn.edu.hust.kat.storageservice.exception.TooManyConcurrentDownloadsException;
import vn.edu.hust.kat.storageservice.exception.ZipDownloadLimitExceededException;
import vn.edu.hust.kat.storageservice.repository.FsNodeRepository;
import vn.edu.hust.kat.storageservice.repository.FsNodeShareUserRepository;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class FolderDownloadServiceTest {

    @Mock
    private FsNodeRepository fsNodeRepository;

    @Mock
    private MinioStorageService minioStorageService;

    @Mock
    private FsNodeShareUserRepository fsNodeShareUserRepository;

    private FolderDownloadProperties properties;
    private ZipStreamLimiter zipStreamLimiter;
    private NodeReadAuthorizationService nodeReadAuthorizationService;
    private FolderDownloadService folderDownloadService;

    private UUID ownerId;
    private UUID guestId;
    private FsUser ownerUser;

    @BeforeEach
    void setUp() {
        properties = new FolderDownloadProperties();
        properties.setMaxFiles(10);
        properties.setMaxTotalBytes(1024L * 1024L);
        properties.setBufferSizeBytes(8192);
        properties.setMaxConcurrentStreams(5);
        properties.setMaxConcurrentPerUser(2);

        zipStreamLimiter = new ZipStreamLimiter(properties);
        nodeReadAuthorizationService = new NodeReadAuthorizationService(fsNodeShareUserRepository);
        folderDownloadService = new FolderDownloadService(
                fsNodeRepository,
                minioStorageService,
                nodeReadAuthorizationService,
                zipStreamLimiter,
                properties
        );

        ownerId = UUID.randomUUID();
        guestId = UUID.randomUUID();
        ownerUser = FsUser.builder().id(ownerId).storagePrefix("users/alice").build();
    }

    @Test
    @DisplayName("prepareSingleFolderDownload + createZipResponse - Owner tải cây thư mục lồng nhau, thư mục rỗng và khử trùng tên")
    void testOwnerFolderDownload_SuccessWithEmptyFolderAndDedup() throws IOException {
        FsNode root = folderNode(10L, "Projects", "root.10", null, ownerUser, null);
        FsNode subEmpty = folderNode(11L, "EmptyDir", "root.10.11", root, ownerUser, null);
        FsNode subDocs = folderNode(12L, "Docs", "root.10.12", root, ownerUser, null);
        FsNode file1 = fileNode(13L, "Readme.txt", "root.10.12.13", subDocs, ownerUser, 5L, "key-1");
        FsNode file2 = fileNode(14L, "readme.txt", "root.10.12.14", subDocs, ownerUser, 6L, "key-2");

        when(fsNodeRepository.findById(10L)).thenReturn(Optional.of(root));
        when(fsNodeRepository.findActiveSubtreeByPath(ownerId, "root.10"))
                .thenReturn(List.of(root, subEmpty, subDocs, file1, file2));
        when(minioStorageService.openObjectStreamIfExists("bucket", "key-1"))
                .thenReturn(Optional.of(new ByteArrayInputStream("hello".getBytes(StandardCharsets.UTF_8))));
        when(minioStorageService.openObjectStreamIfExists("bucket", "key-2"))
                .thenReturn(Optional.of(new ByteArrayInputStream("world!".getBytes(StandardCharsets.UTF_8))));

        ZipDownloadPlan plan = folderDownloadService.prepareSingleFolderDownload(ownerId, "10");
        assertEquals("Projects.zip", plan.archiveFileName());
        assertEquals(2, plan.fileCount());
        assertEquals(11L, plan.totalSizeBytes());
        assertEquals(0, plan.skippedLockedCount());

        ResponseEntity<StreamingResponseBody> response = folderDownloadService.createZipResponse(plan);
        assertEquals("2", response.getHeaders().getFirst("X-Zip-File-Count"));
        assertEquals("11", response.getHeaders().getFirst("X-Zip-Total-Bytes"));

        Map<String, String> zipContents = readZipEntries(response);
        assertTrue(zipContents.containsKey("Projects/EmptyDir/"));
        assertEquals("hello", zipContents.get("Projects/Docs/Readme.txt"));
        assertEquals("world!", zipContents.get("Projects/Docs/readme (1).txt"));
    }

    @Test
    @DisplayName("prepareMultiNodesZipDownload - Tự động gộp node con đã nằm trong folder được chọn")
    void testMultiNodesZip_CollapsesNestedTargets() throws IOException {
        FsNode folder = folderNode(20L, "Bundle", "root.20", null, ownerUser, null);
        FsNode childFile = fileNode(21L, "inside.txt", "root.20.21", folder, ownerUser, 4L, "k-inside");
        FsNode standalone = fileNode(22L, "outside.txt", "root.22", null, ownerUser, 7L, "k-outside");

        when(fsNodeRepository.findById(20L)).thenReturn(Optional.of(folder));
        when(fsNodeRepository.findById(21L)).thenReturn(Optional.of(childFile));
        when(fsNodeRepository.findById(22L)).thenReturn(Optional.of(standalone));
        when(fsNodeRepository.findActiveSubtreeByPath(ownerId, "root.20")).thenReturn(List.of(folder, childFile));
        when(minioStorageService.openObjectStreamIfExists("bucket", "k-inside"))
                .thenReturn(Optional.of(new ByteArrayInputStream("in!".getBytes(StandardCharsets.UTF_8))));
        when(minioStorageService.openObjectStreamIfExists("bucket", "k-outside"))
                .thenReturn(Optional.of(new ByteArrayInputStream("outside".getBytes(StandardCharsets.UTF_8))));

        DownloadZipRequest req = DownloadZipRequest.builder()
                .nodeIds(List.of("20", "21", "22"))
                .archiveName("custom-archive")
                .build();

        ZipDownloadPlan plan = folderDownloadService.prepareMultiNodesZipDownload(ownerId, req);
        assertEquals("custom-archive.zip", plan.archiveFileName());
        assertEquals(2, plan.fileCount());

        Map<String, String> zipContents = readZipEntries(folderDownloadService.createZipResponse(plan));
        assertEquals("in!", zipContents.get("Bundle/inside.txt"));
        assertEquals("outside", zipContents.get("outside.txt"));
        assertFalse(zipContents.containsKey("inside.txt"));
    }

    @Test
    @DisplayName("Shared-with-me - Tải toàn bộ cây thư mục được chia sẻ thành công không cần mật khẩu")
    void testSharedWithMe_DownloadsFullSubtree() throws IOException {
        FsShare activeShare = FsShare.builder()
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        FsNode sharedRoot = folderNode(30L, "TeamDrive", "root.30", null, ownerUser, activeShare);
        FsNode publicFile = fileNode(31L, "notes.txt", "root.30.31", sharedRoot, ownerUser, 3L, "k-notes");

        FsNodeShareUser shareGrant = FsNodeShareUser.builder()
                .node(sharedRoot)
                .permission(FsNodePermission.builder().code(FsNodePermission.PermissionCode.VIEW).build())
                .build();

        when(fsNodeRepository.findById(30L)).thenReturn(Optional.of(sharedRoot));
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(30L, guestId)).thenReturn(Optional.of(shareGrant));
        when(fsNodeRepository.findActiveSubtreeByPath(ownerId, "root.30"))
                .thenReturn(List.of(sharedRoot, publicFile));
        when(minioStorageService.openObjectStreamIfExists("bucket", "k-notes"))
                .thenReturn(Optional.of(new ByteArrayInputStream("abc".getBytes(StandardCharsets.UTF_8))));

        ZipDownloadPlan plan = folderDownloadService.prepareSingleFolderDownload(guestId, "30");
        assertEquals(1, plan.fileCount());
        assertEquals(0, plan.skippedLockedCount());

        Map<String, String> zipContents = readZipEntries(folderDownloadService.createZipResponse(plan));
        assertEquals("abc", zipContents.get("TeamDrive/notes.txt"));
    }

    @Test
    @DisplayName("Shared-with-me - Kế thừa quyền từ thư mục cha và chặn khi hết hạn")
    void testSharedWithMe_InheritedAndExpired() throws IOException {
        FsNode parentFolder = folderNode(40L, "SharedParent", "root.40", null, ownerUser,
                FsShare.builder().status(FsShare.ShareStatus.ACTIVE).build());
        FsNode subFolder = folderNode(41L, "Sub", "root.40.41", parentFolder, ownerUser, null);
        FsNode childFile = fileNode(43L, "plan.txt", "root.40.41.43", subFolder, ownerUser, 4L, "k-plan");

        when(fsNodeRepository.findById(41L)).thenReturn(Optional.of(subFolder));
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(41L, guestId)).thenReturn(Optional.empty());
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(40L, guestId)).thenReturn(Optional.of(
                FsNodeShareUser.builder().node(parentFolder).build()
        ));
        when(fsNodeRepository.findActiveSubtreeByPath(ownerId, "root.40.41"))
                .thenReturn(List.of(subFolder, childFile));
        when(minioStorageService.openObjectStreamIfExists("bucket", "k-plan"))
                .thenReturn(Optional.of(new ByteArrayInputStream("plan".getBytes(StandardCharsets.UTF_8))));

        ZipDownloadPlan plan = folderDownloadService.prepareSingleFolderDownload(guestId, "41");
        assertEquals(1, plan.fileCount());
        Map<String, String> zipContents = readZipEntries(folderDownloadService.createZipResponse(plan));
        assertEquals("plan", zipContents.get("Sub/plan.txt"));

        // Trường hợp chia sẻ hết hạn
        FsNode expiredRoot = folderNode(42L, "Expired", "root.42", null, ownerUser,
                FsShare.builder().expiresAt(LocalDateTime.now().minusMinutes(5)).status(FsShare.ShareStatus.ACTIVE).build());
        when(fsNodeRepository.findById(42L)).thenReturn(Optional.of(expiredRoot));
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(42L, guestId)).thenReturn(Optional.of(
                FsNodeShareUser.builder().node(expiredRoot).build()
        ));

        assertThrows(AccessDeniedException.class,
                () -> folderDownloadService.prepareSingleFolderDownload(guestId, "42"));
    }

    @Test
    @DisplayName("preparePublicZipDownload - Đóng gói phạm vi liên kết chia sẻ")
    void testPublicZipDownload_Success() throws IOException {
        FsNode root = folderNode(50L, "PublicRoot", "root.50", null, ownerUser,
                FsShare.builder().status(FsShare.ShareStatus.ACTIVE).build());
        FsNode childFile = fileNode(51L, "guide.pdf", "root.50.51", root, ownerUser, 5L, "k-guide");

        when(fsNodeRepository.findActiveSubtreeByPath(ownerId, "root.50"))
                .thenReturn(List.of(root, childFile));
        when(minioStorageService.openObjectStreamIfExists("bucket", "k-guide"))
                .thenReturn(Optional.of(new ByteArrayInputStream("guide".getBytes(StandardCharsets.UTF_8))));

        PublicZipDownloadScope scope = new PublicZipDownloadScope(root, List.of(root), null, "pub_123");
        ZipDownloadPlan plan = folderDownloadService.preparePublicZipDownload(scope);

        assertEquals("PublicRoot.zip", plan.archiveFileName());
        assertEquals("public:pub_123", plan.limiterKey());
        assertEquals(1, plan.fileCount());
        assertEquals(0, plan.skippedLockedCount());

        Map<String, String> zipContents = readZipEntries(folderDownloadService.createZipResponse(plan));
        assertEquals("guide", zipContents.get("PublicRoot/guide.pdf"));
    }

    @Test
    @DisplayName("Guardrails - Từ chối vượt quá giới hạn số file hoặc tổng dung lượng (413)")
    void testGuardrails_FileCountAndTotalBytes() {
        properties.setMaxFiles(1);
        FsNode f1 = fileNode(60L, "a.txt", "root.60", null, ownerUser, 10L, "k1");
        FsNode f2 = fileNode(61L, "b.txt", "root.61", null, ownerUser, 10L, "k2");
        when(fsNodeRepository.findById(60L)).thenReturn(Optional.of(f1));
        when(fsNodeRepository.findById(61L)).thenReturn(Optional.of(f2));

        DownloadZipRequest reqCount = DownloadZipRequest.builder().nodeIds(List.of("60", "61")).build();
        assertThrows(ZipDownloadLimitExceededException.class,
                () -> folderDownloadService.prepareMultiNodesZipDownload(ownerId, reqCount));

        properties.setMaxFiles(10);
        properties.setMaxTotalBytes(15L);
        assertThrows(ZipDownloadLimitExceededException.class,
                () -> folderDownloadService.prepareMultiNodesZipDownload(ownerId, reqCount));
    }

    @Test
    @DisplayName("Guardrails - Giới hạn luồng đồng thời per-user (429) và giải phóng permit sau khi stream xong")
    void testGuardrails_ConcurrencyLimiter() throws IOException {
        properties.setMaxConcurrentPerUser(1);
        zipStreamLimiter = new ZipStreamLimiter(properties);
        folderDownloadService = new FolderDownloadService(
                fsNodeRepository, minioStorageService,
                nodeReadAuthorizationService, zipStreamLimiter, properties
        );

        FsNode file = fileNode(70L, "doc.txt", "root.70", null, ownerUser, 2L, "k-doc");
        when(fsNodeRepository.findById(70L)).thenReturn(Optional.of(file));
        when(minioStorageService.openObjectStreamIfExists("bucket", "k-doc"))
                .thenReturn(Optional.of(new ByteArrayInputStream("ok".getBytes(StandardCharsets.UTF_8))));

        DownloadZipRequest req = DownloadZipRequest.builder().nodeIds(List.of("70")).build();
        ZipDownloadPlan plan1 = folderDownloadService.prepareMultiNodesZipDownload(ownerId, req);
        ZipDownloadPlan plan2 = folderDownloadService.prepareMultiNodesZipDownload(ownerId, req);

        ResponseEntity<StreamingResponseBody> resp1 = folderDownloadService.createZipResponse(plan1);
        assertThrows(TooManyConcurrentDownloadsException.class,
                () -> folderDownloadService.createZipResponse(plan2));

        readZipEntries(resp1);
        assertDoesNotThrow(() -> readZipEntries(folderDownloadService.createZipResponse(plan2)));
    }

    @Test
    @DisplayName("Missing MinIO object - Vẫn trả về ZIP hợp lệ và đính kèm _MISSING_FILES.txt")
    void testMissingMinioObject_CreatesManifest() throws IOException {
        FsNode fOk = fileNode(80L, "ok.txt", "root.80", null, ownerUser, 2L, "k-ok");
        FsNode fMissing = fileNode(81L, "lost.txt", "root.81", null, ownerUser, 5L, "k-lost");

        when(fsNodeRepository.findById(80L)).thenReturn(Optional.of(fOk));
        when(fsNodeRepository.findById(81L)).thenReturn(Optional.of(fMissing));
        when(minioStorageService.openObjectStreamIfExists("bucket", "k-ok"))
                .thenReturn(Optional.of(new ByteArrayInputStream("ok".getBytes(StandardCharsets.UTF_8))));
        when(minioStorageService.openObjectStreamIfExists("bucket", "k-lost"))
                .thenReturn(Optional.empty());

        DownloadZipRequest req = DownloadZipRequest.builder().nodeIds(List.of("80", "81")).build();
        ZipDownloadPlan plan = folderDownloadService.prepareMultiNodesZipDownload(ownerId, req);

        Map<String, String> zipContents = readZipEntries(folderDownloadService.createZipResponse(plan));
        assertEquals("ok", zipContents.get("ok.txt"));
        assertTrue(zipContents.containsKey("_MISSING_FILES.txt"));
        assertTrue(zipContents.get("_MISSING_FILES.txt").contains("lost.txt"));
    }

    @Test
    @DisplayName("Validation - Từ chối node không phải thư mục, đã xóa, hoặc chưa ACTIVE")
    void testValidationErrors() {
        FsNode deletedFolder = folderNode(90L, "Trash", "root.90", null, ownerUser, null);
        deletedFolder.setNodeStatus(FsNode.Status.DELETED);
        when(fsNodeRepository.findById(90L)).thenReturn(Optional.of(deletedFolder));
        assertThrows(ResourceNotFoundException.class,
                () -> folderDownloadService.prepareSingleFolderDownload(ownerId, "90"));

        FsNode pendingFile = fileNode(91L, "uploading.bin", "root.91", null, ownerUser, 10L, "k-up");
        pendingFile.setNodeStatus(FsNode.Status.PENDING);
        when(fsNodeRepository.findById(91L)).thenReturn(Optional.of(pendingFile));
        assertThrows(BadRequestException.class,
                () -> folderDownloadService.prepareSingleFolderDownload(ownerId, "91"));

        DownloadZipRequest reqPending = DownloadZipRequest.builder().nodeIds(List.of("91")).build();
        assertThrows(BadRequestException.class,
                () -> folderDownloadService.prepareMultiNodesZipDownload(ownerId, reqPending));
    }

    private FsNode folderNode(Long id, String name, String path, FsNode parent, FsUser user, FsShare share) {
        return FsNode.builder()
                .id(id)
                .name(name)
                .isFolder(true)
                .nodeStatus(FsNode.Status.ACTIVE)
                .materializedPath(path)
                .parent(parent)
                .user(user)
                .share(share)
                .isStarred(false)
                .createdAt(LocalDateTime.now())
                .updatedAt(LocalDateTime.now())
                .build();
    }

    private FsNode fileNode(Long id, String name, String path, FsNode parent, FsUser user, long size, String key) {
        return FsNode.builder()
                .id(id)
                .name(name)
                .isFolder(false)
                .nodeStatus(FsNode.Status.ACTIVE)
                .materializedPath(path)
                .parent(parent)
                .user(user)
                .sizeBytes(size)
                .storageBucketName("bucket")
                .s3ObjectKey(key)
                .isStarred(false)
                .createdAt(LocalDateTime.now())
                .updatedAt(LocalDateTime.now())
                .build();
    }

    private Map<String, String> readZipEntries(ResponseEntity<StreamingResponseBody> response) throws IOException {
        assertNotNull(response.getBody());
        assertEquals("application/zip", response.getHeaders().getFirst(HttpHeaders.CONTENT_TYPE));
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        response.getBody().writeTo(out);

        Map<String, String> result = new LinkedHashMap<>();
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(out.toByteArray()), StandardCharsets.UTF_8)) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                byte[] bytes = zis.readAllBytes();
                result.put(entry.getName(), new String(bytes, StandardCharsets.UTF_8));
                zis.closeEntry();
            }
        }
        return result;
    }
}
