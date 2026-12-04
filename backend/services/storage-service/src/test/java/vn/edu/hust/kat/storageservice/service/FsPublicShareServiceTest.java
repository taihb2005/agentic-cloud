package vn.edu.hust.kat.storageservice.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.security.access.AccessDeniedException;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.exception.ResourceNotFoundException;
import vn.edu.hust.kat.storageservice.config.MinioProperties;
import vn.edu.hust.kat.storageservice.dto.internal.PublicZipDownloadScope;
import vn.edu.hust.kat.storageservice.dto.request.CreateFolderRequest;
import vn.edu.hust.kat.storageservice.dto.request.DownloadUrlRequest;
import vn.edu.hust.kat.storageservice.dto.request.FileUploadItemRequest;
import vn.edu.hust.kat.storageservice.dto.request.PublicDownloadRequest;
import vn.edu.hust.kat.storageservice.dto.request.UploadUrlRequest;
import vn.edu.hust.kat.storageservice.dto.response.*;
import vn.edu.hust.kat.storageservice.entity.FsNode;
import vn.edu.hust.kat.storageservice.entity.FsNodePermission;
import vn.edu.hust.kat.storageservice.entity.FsNodeShareUser;
import vn.edu.hust.kat.storageservice.entity.FsShare;
import vn.edu.hust.kat.storageservice.entity.FsUser;
import vn.edu.hust.kat.storageservice.exception.ShareAuthenticationRequiredException;
import vn.edu.hust.kat.storageservice.exception.ShareExpiredException;
import vn.edu.hust.kat.storageservice.repository.FsNodeRepository;
import vn.edu.hust.kat.storageservice.repository.FsNodeShareUserRepository;
import vn.edu.hust.kat.storageservice.repository.FsShareRepository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class FsPublicShareServiceTest {

    @Mock
    private FsShareRepository fsShareRepository;

    @Mock
    private FsNodeRepository fsNodeRepository;

    @Mock
    private FsNodeShareUserRepository fsNodeShareUserRepository;

    @Mock
    private FsNodeService fsNodeService;

    @Mock
    private FsNodeFolderService fsNodeFolderService;

    @Mock
    private FileUploadService fileUploadService;

    @Mock
    private FileDownloadService fileDownloadService;

    @Mock
    private MinioProperties minioProperties;

    @InjectMocks
    private FsPublicShareService fsPublicShareService;

    private String shareToken;
    private UUID allowedUserId;
    private UUID outsiderUserId;
    private FsUser owner;
    private FsNode sharedFolderNode;
    private FsNode sharedFileNode;
    private FsNodePermission viewPermission;
    private FsNodePermission editPermission;
    private FsShare publicShare;
    private FsShare userGroupShare;

    @BeforeEach
    void setUp() {
        shareToken = "tok_test_123456";
        allowedUserId = UUID.randomUUID();
        outsiderUserId = UUID.randomUUID();
        owner = FsUser.builder()
                .id(UUID.randomUUID())
                .storagePrefix("users/alice/")
                .storageBucketName("test-bucket")
                .storageCurrentQuotaBytes(1000L)
                .storageMaxQuotaBytes(1000000L)
                .build();

        viewPermission = FsNodePermission.builder()
                .id(1L)
                .code(FsNodePermission.PermissionCode.VIEW)
                .build();

        editPermission = FsNodePermission.builder()
                .id(2L)
                .code(FsNodePermission.PermissionCode.EDIT)
                .build();

        sharedFolderNode = FsNode.builder()
                .id(5L)
                .name("Tai-lieu-chia-se")
                .isFolder(true)
                .materializedPath("root.5")
                .nodeStatus(FsNode.Status.ACTIVE)
                .user(owner)
                .build();

        sharedFileNode = FsNode.builder()
                .id(8L)
                .name("hop-dong.pdf")
                .isFolder(false)
                .materializedPath("root.8")
                .nodeStatus(FsNode.Status.ACTIVE)
                .mimeType("application/pdf")
                .sizeBytes(1048576L)
                .storageBucketName("test-bucket")
                .s3ObjectKey("users/alice/uuid-key")
                .user(owner)
                .build();

        publicShare = FsShare.builder()
                .id(UUID.randomUUID())
                .shareToken(shareToken)
                .shareMode(FsShare.ShareMode.PUBLIC_LINK)
                .isPublic(true)
                .permission(viewPermission)
                .node(sharedFolderNode)
                .status(FsShare.ShareStatus.ACTIVE)
                .accessCount(0)
                .createdBy(owner.getId())
                .build();

        userGroupShare = FsShare.builder()
                .id(UUID.randomUUID())
                .shareToken("grp_tok_123")
                .shareMode(FsShare.ShareMode.USER_GROUP)
                .isPublic(false)
                .permission(viewPermission)
                .node(sharedFolderNode)
                .status(FsShare.ShareStatus.ACTIVE)
                .accessCount(0)
                .createdBy(owner.getId())
                .build();

        lenient().when(fsNodeService.parseSort(any())).thenReturn(Sort.by("name").ascending());
        lenient().when(fsNodeService.parseNodeType(any())).thenReturn(null);
    }

    @Test
    @DisplayName("PUBLIC_LINK: Xem thông tin link công khai không cần đăng nhập và không cần mật khẩu")
    void testGetPublicShareInfo_PublicLink_Success() {
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));
        when(fsShareRepository.save(any(FsShare.class))).thenReturn(publicShare);

        PublicShareInfoResponse info = fsPublicShareService.getPublicShareInfo(shareToken, null);

        assertNotNull(info);
        assertEquals(shareToken, info.getShareToken());
        assertEquals(5L, info.getNodeId());
        assertEquals("Tai-lieu-chia-se", info.getNodeName());
        assertTrue(info.getIsFolder());
        assertEquals("PUBLIC_LINK", info.getShareMode());
        assertEquals("VIEW", info.getPermission());
        assertFalse(Boolean.TRUE.equals(info.getIsOwner()));
        assertEquals("alice", info.getOwnerDisplayName());
        assertEquals(1, publicShare.getAccessCount());
    }

    @Test
    @DisplayName("PUBLIC_LINK với maxAccessCount=1 cho phép mở lần đầu + duyệt con, chặn lần mở thứ 2")
    void testPublicLink_MaxAccessCountOne_AllowsSubOpsThenExpiresOnSecondOpen() {
        publicShare.setMaxAccessCount(1);
        publicShare.setAccessCount(0);

        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));
        when(fsShareRepository.save(any(FsShare.class))).thenReturn(publicShare);
        when(fsNodeRepository.findChildNodesWithLtree(eq(owner.getId()), eq("root.5"), isNull(), isNull(), isNull(), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of()));

        // Lần mở đầu tiên thành công
        PublicShareInfoResponse info = fsPublicShareService.getPublicShareInfo(shareToken, null);
        assertEquals(1, publicShare.getAccessCount());
        assertNotNull(info);

        // Các thao tác con ngay sau lần mở đầu vẫn thành công
        PagedResponse<NodeResponse> children = fsPublicShareService.getChildNodes(
                shareToken, null, null, null, null, null, 0, 20, List.of("name,asc")
        );
        assertNotNull(children);

        // Lần mở thứ hai bị chặn (410 Gone)
        assertThrows(ShareExpiredException.class, () ->
                fsPublicShareService.getPublicShareInfo(shareToken, null));
    }

    @Test
    @DisplayName("PUBLIC_LINK: hết hạn ném ShareExpiredException")
    void testGetPublicShareInfo_Expired_ThrowsException() {
        publicShare.setExpiresAt(LocalDateTime.now().minusDays(1));
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));

        assertThrows(ShareExpiredException.class, () ->
                fsPublicShareService.getPublicShareInfo(shareToken, null));
    }

    @Test
    @DisplayName("USER_GROUP: Chưa đăng nhập (callerUserId=null) ném ShareAuthenticationRequiredException (401)")
    void testUserGroupLink_Anonymous_Throws401() {
        when(fsShareRepository.findByShareToken("grp_tok_123")).thenReturn(Optional.of(userGroupShare));

        assertThrows(ShareAuthenticationRequiredException.class, () ->
                fsPublicShareService.getPublicShareInfo("grp_tok_123", null));
    }

    @Test
    @DisplayName("USER_GROUP: Đã đăng nhập nhưng không nằm trong danh sách được chia sẻ ném AccessDeniedException (403)")
    void testUserGroupLink_UnauthorizedUser_Throws403() {
        when(fsShareRepository.findByShareToken("grp_tok_123")).thenReturn(Optional.of(userGroupShare));
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(5L, outsiderUserId)).thenReturn(Optional.empty());

        assertThrows(AccessDeniedException.class, () ->
                fsPublicShareService.getPublicShareInfo("grp_tok_123", outsiderUserId));
    }

    @Test
    @DisplayName("USER_GROUP: User được cấp quyền VIEW xem/duyệt/tải thành công, nhưng bị chặn 403 khi tạo folder/upload")
    void testUserGroupLink_AuthorizedViewUser_AllowsReadBlocksEdit() {
        FsNodeShareUser grant = FsNodeShareUser.builder()
                .node(sharedFolderNode)
                .userId(allowedUserId)
                .permission(viewPermission)
                .build();

        when(fsShareRepository.findByShareToken("grp_tok_123")).thenReturn(Optional.of(userGroupShare));
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(5L, allowedUserId)).thenReturn(Optional.of(grant));
        when(fsNodeRepository.findChildNodesWithLtree(eq(owner.getId()), eq("root.5"), isNull(), isNull(), isNull(), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of()));

        PublicShareInfoResponse info = fsPublicShareService.getPublicShareInfo("grp_tok_123", allowedUserId);
        assertEquals("USER_GROUP", info.getShareMode());
        assertEquals("VIEW", info.getPermission());
        assertFalse(Boolean.TRUE.equals(info.getIsOwner()));

        PagedResponse<NodeResponse> children = fsPublicShareService.getChildNodes(
                "grp_tok_123", allowedUserId, null, null, null, null, 0, 20, List.of("name,asc")
        );
        assertNotNull(children);

        PublicZipDownloadScope scope = fsPublicShareService.resolvePublicDownloadFolder("grp_tok_123", allowedUserId, null);
        assertEquals(5L, scope.sharedRoot().getId());

        assertThrows(AccessDeniedException.class, () ->
                fsPublicShareService.createFolder("grp_tok_123", allowedUserId, CreateFolderRequest.builder().name("Sub").build()));

        UploadUrlRequest uploadReq = UploadUrlRequest.builder()
                .files(List.of(FileUploadItemRequest.builder().name("f.txt").size(10L).hash("h").build()))
                .build();
        assertThrows(AccessDeniedException.class, () ->
                fsPublicShareService.getUploadUrls("grp_tok_123", allowedUserId, uploadReq));
    }

    @Test
    @DisplayName("USER_GROUP: User được cấp quyền EDIT tạo folder tại gốc (parent_id=null), folder con và xin upload URL thành công")
    void testUserGroupLink_AuthorizedEditUser_CanCreateFolderAndUpload() {
        userGroupShare.setPermission(editPermission);
        FsNodeShareUser grant = FsNodeShareUser.builder()
                .node(sharedFolderNode)
                .userId(allowedUserId)
                .permission(editPermission)
                .build();

        when(fsShareRepository.findByShareToken("grp_tok_123")).thenReturn(Optional.of(userGroupShare));
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(5L, allowedUserId)).thenReturn(Optional.of(grant));

        NodeResponse createdAtRoot = NodeResponse.builder().id(20L).name("RootSub").isFolder(true).build();
        when(fsNodeFolderService.createFolder(eq(owner.getId()), eq("5"), eq("RootSub"))).thenReturn(createdAtRoot);

        NodeResponse resRoot = fsPublicShareService.createFolder(
                "grp_tok_123",
                allowedUserId,
                CreateFolderRequest.builder().name("RootSub").parentId(null).build()
        );
        assertEquals(20L, resRoot.getId());

        FsNode subFolder = FsNode.builder()
                .id(20L)
                .name("RootSub")
                .isFolder(true)
                .user(owner)
                .nodeStatus(FsNode.Status.ACTIVE)
                .build();
        when(fsNodeRepository.findById(20L)).thenReturn(Optional.of(subFolder));
        when(fsNodeRepository.isDescendant(20L, 5L)).thenReturn(true);
        when(fsNodeFolderService.createFolder(eq(owner.getId()), eq("20"), eq("Nested"))).thenReturn(
                NodeResponse.builder().id(21L).name("Nested").isFolder(true).build()
        );

        NodeResponse resNested = fsPublicShareService.createFolder(
                "grp_tok_123",
                allowedUserId,
                CreateFolderRequest.builder().name("Nested").parentId("20").build()
        );
        assertEquals(21L, resNested.getId());

        UploadUrlsResponse expectedUpload = UploadUrlsResponse.builder()
                .presignedUrls(List.of(PresignedUrlResponse.builder().nodeId("30").url("http://minio/put").instantUploaded(false).build()))
                .build();
        when(fileUploadService.getUploadUrls(eq(owner.getId()), any(UploadUrlRequest.class))).thenReturn(expectedUpload);

        UploadUrlsResponse uploadRes = fsPublicShareService.getUploadUrls(
                "grp_tok_123",
                allowedUserId,
                UploadUrlRequest.builder()
                        .files(List.of(FileUploadItemRequest.builder().name("doc.txt").size(100L).hash("abc").build()))
                        .build()
        );
        assertEquals(1, uploadRes.getPresignedUrls().size());
    }

    @Test
    @DisplayName("USER_GROUP: Chủ sở hữu mở link của chính mình thành công với isOwner=true và quyền EDIT")
    void testUserGroupLink_Owner_SucceedsWithEditAndIsOwner() {
        when(fsShareRepository.findByShareToken("grp_tok_123")).thenReturn(Optional.of(userGroupShare));

        PublicShareInfoResponse info = fsPublicShareService.getPublicShareInfo("grp_tok_123", owner.getId());

        assertTrue(Boolean.TRUE.equals(info.getIsOwner()));
        assertEquals("EDIT", info.getPermission());
        assertEquals("USER_GROUP", info.getShareMode());
    }

    @Test
    @DisplayName("Duyệt thư mục con qua link tại thư mục gốc thành công")
    void testGetChildNodes_RootFolder_Success() {
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));
        when(fsNodeService.parseNodeType(isNull())).thenReturn(null);
        when(fsNodeService.parseSort(any())).thenReturn(Sort.by("name").ascending());

        FsNode childFile = FsNode.builder()
                .id(10L)
                .name("child.pdf")
                .isFolder(false)
                .parent(sharedFolderNode)
                .user(owner)
                .materializedPath("root.5.10")
                .nodeStatus(FsNode.Status.ACTIVE)
                .build();

        when(fsNodeRepository.findChildNodesWithLtree(eq(owner.getId()), eq("root.5"), isNull(), isNull(), isNull(), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(childFile)));

        PagedResponse<NodeResponse> response = fsPublicShareService.getChildNodes(
                shareToken, null, null, null, null, null, 0, 20, List.of("name,asc")
        );

        assertNotNull(response);
        assertEquals(1, response.getContent().size());
        assertEquals("child.pdf", response.getContent().get(0).getName());
    }

    @Test
    @DisplayName("Duyệt thư mục con hợp lệ bên trong thư mục được chia sẻ thành công")
    void testGetChildNodes_ValidSubFolder_Success() {
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));
        when(fsNodeService.parseNodeType(isNull())).thenReturn(null);
        when(fsNodeService.parseSort(any())).thenReturn(Sort.by("name").ascending());

        FsNode subFolder = FsNode.builder()
                .id(10L)
                .name("sub-folder")
                .isFolder(true)
                .parent(sharedFolderNode)
                .user(owner)
                .materializedPath("root.5.10")
                .nodeStatus(FsNode.Status.ACTIVE)
                .build();

        FsNode grandChild = FsNode.builder()
                .id(20L)
                .name("nested-file.txt")
                .isFolder(false)
                .parent(subFolder)
                .user(owner)
                .materializedPath("root.5.10.20")
                .nodeStatus(FsNode.Status.ACTIVE)
                .build();

        when(fsNodeRepository.findById(10L)).thenReturn(Optional.of(subFolder));
        when(fsNodeRepository.isDescendant(10L, 5L)).thenReturn(true);
        when(fsNodeRepository.findChildNodesWithLtree(eq(owner.getId()), eq("root.5.10"), isNull(), isNull(), isNull(), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(grandChild)));

        PagedResponse<NodeResponse> response = fsPublicShareService.getChildNodes(
                shareToken, null, "10", null, null, null, 0, 20, List.of("name,asc")
        );

        assertNotNull(response);
        assertEquals(1, response.getContent().size());
        assertEquals("nested-file.txt", response.getContent().get(0).getName());
    }

    @Test
    @DisplayName("Duyệt thư mục con: parent_id không phải hậu duệ ném AccessDeniedException")
    void testGetChildNodes_NonDescendantParentId_ThrowsAccessDenied() {
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));

        FsNode outsideFolder = FsNode.builder()
                .id(99L)
                .name("outside")
                .isFolder(true)
                .user(owner)
                .build();

        when(fsNodeRepository.findById(99L)).thenReturn(Optional.of(outsideFolder));
        when(fsNodeRepository.isDescendant(99L, 5L)).thenReturn(false);

        assertThrows(AccessDeniedException.class, () ->
                fsPublicShareService.getChildNodes(shareToken, null, "99", null, null, null, 0, 20, List.of("name,asc")));
    }

    @Test
    @DisplayName("Duyệt thư mục con: parent_id không tồn tại ném ResourceNotFoundException")
    void testGetChildNodes_SubFolderNotFound_ThrowsResourceNotFound() {
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));
        when(fsNodeRepository.findById(999L)).thenReturn(Optional.empty());

        assertThrows(ResourceNotFoundException.class, () ->
                fsPublicShareService.getChildNodes(shareToken, null, "999", null, null, null, 0, 20, List.of("name,asc")));
    }

    @Test
    @DisplayName("Duyệt thư mục con: target không phải là thư mục ném BadRequestException")
    void testGetChildNodes_SubFolderNotFolder_ThrowsBadRequest() {
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));

        FsNode fileNodeAsTarget = FsNode.builder()
                .id(10L)
                .name("not-a-folder.pdf")
                .isFolder(false)
                .user(owner)
                .nodeStatus(FsNode.Status.ACTIVE)
                .build();

        when(fsNodeRepository.findById(10L)).thenReturn(Optional.of(fileNodeAsTarget));
        when(fsNodeRepository.isDescendant(10L, 5L)).thenReturn(true);

        assertThrows(BadRequestException.class, () ->
                fsPublicShareService.getChildNodes(shareToken, null, "10", null, null, null, 0, 20, List.of("name,asc")));
    }

    @Test
    @DisplayName("Tải tệp tin: link chia sẻ là file duy nhất thành công")
    void testDownloadFile_SingleFileShare_Success() {
        publicShare.setNode(sharedFileNode);
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));
        when(minioProperties.getPresignedUrlExpirySeconds()).thenReturn(900);

        DownloadUrlsResponse downloadUrlsResponse = DownloadUrlsResponse.builder()
                .downloadUrls(List.of(
                        DownloadUrlItemResponse.builder()
                                .nodeId(String.valueOf(sharedFileNode.getId()))
                                .fileName(sharedFileNode.getName())
                                .url("http://minio/download/presigned")
                                .build()
                ))
                .build();

        when(fileDownloadService.getDownloadUrls(eq(owner.getId()), any(DownloadUrlRequest.class)))
                .thenReturn(downloadUrlsResponse);

        PresignedDownloadResponse res = fsPublicShareService.downloadFile(shareToken, null, null);

        assertNotNull(res);
        assertEquals(8L, res.getNodeId());
        assertEquals("hop-dong.pdf", res.getFileName());
        assertEquals("http://minio/download/presigned", res.getDownloadUrl());
        assertEquals(900, res.getExpiresInSeconds());
    }

    @Test
    @DisplayName("Tải tệp tin trong shared folder: truyền nodeId thành công")
    void testDownloadFile_InSharedFolder_Success() {
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));

        FsNode childFile = FsNode.builder()
                .id(12L)
                .name("tailieu.pdf")
                .isFolder(false)
                .user(owner)
                .nodeStatus(FsNode.Status.ACTIVE)
                .build();

        when(fsNodeRepository.findById(12L)).thenReturn(Optional.of(childFile));
        when(fsNodeRepository.isDescendant(12L, 5L)).thenReturn(true);
        when(minioProperties.getPresignedUrlExpirySeconds()).thenReturn(900);

        DownloadUrlsResponse downloadUrlsResponse = DownloadUrlsResponse.builder()
                .downloadUrls(List.of(
                        DownloadUrlItemResponse.builder()
                                .nodeId("12")
                                .fileName("tailieu.pdf")
                                .url("http://minio/download/child12")
                                .build()
                ))
                .build();

        when(fileDownloadService.getDownloadUrls(eq(owner.getId()), any(DownloadUrlRequest.class)))
                .thenReturn(downloadUrlsResponse);

        PublicDownloadRequest req = PublicDownloadRequest.builder().nodeId(12L).build();
        PresignedDownloadResponse res = fsPublicShareService.downloadFile(shareToken, null, req);

        assertNotNull(res);
        assertEquals(12L, res.getNodeId());
        assertEquals("tailieu.pdf", res.getFileName());
        assertEquals("http://minio/download/child12", res.getDownloadUrl());
    }

    @Test
    @DisplayName("Tạo folder con: thành công khi PUBLIC_LINK có quyền EDIT")
    void testCreateFolder_SuccessWhenEditPermission() {
        publicShare.setPermission(editPermission);
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));

        NodeResponse nodeResponse = NodeResponse.builder()
                .id(20L)
                .name("Thu-muc-moi")
                .isFolder(true)
                .build();

        when(fsNodeFolderService.createFolder(eq(owner.getId()), eq("5"), eq("Thu-muc-moi")))
                .thenReturn(nodeResponse);

        CreateFolderRequest req = CreateFolderRequest.builder().name("Thu-muc-moi").parentId("5").build();
        NodeResponse res = fsPublicShareService.createFolder(shareToken, null, req);

        assertNotNull(res);
        assertEquals(20L, res.getId());
        assertEquals("Thu-muc-moi", res.getName());
    }

    @Test
    @DisplayName("Tạo folder con: ném AccessDeniedException khi link chỉ có quyền VIEW")
    void testCreateFolder_ThrowsWhenViewOnly() {
        publicShare.setPermission(viewPermission);
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));

        CreateFolderRequest req = CreateFolderRequest.builder().name("Thu-muc-moi").build();
        assertThrows(AccessDeniedException.class, () ->
                fsPublicShareService.createFolder(shareToken, null, req));
    }

    @Test
    @DisplayName("Xin URL upload: ném AccessDeniedException khi link chỉ có quyền VIEW")
    void testGetUploadUrls_ThrowsWhenViewOnly() {
        publicShare.setPermission(viewPermission);
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));

        UploadUrlRequest req = UploadUrlRequest.builder()
                .files(List.of(FileUploadItemRequest.builder().name("f.txt").size(10L).hash("h").build()))
                .build();

        assertThrows(AccessDeniedException.class, () ->
                fsPublicShareService.getUploadUrls(shareToken, null, req));
    }

    @Test
    @DisplayName("Xin URL upload: thành công khi link có quyền EDIT")
    void testGetUploadUrls_SuccessWhenEditPermission() {
        publicShare.setPermission(editPermission);
        when(fsShareRepository.findByShareToken(shareToken)).thenReturn(Optional.of(publicShare));

        UploadUrlsResponse expectedResponse = UploadUrlsResponse.builder()
                .presignedUrls(List.of(
                        PresignedUrlResponse.builder()
                                .nodeId("30")
                                .url("http://minio/upload/put")
                                .instantUploaded(false)
                                .build()
                ))
                .build();

        when(fileUploadService.getUploadUrls(eq(owner.getId()), any(UploadUrlRequest.class)))
                .thenReturn(expectedResponse);

        UploadUrlRequest req = UploadUrlRequest.builder()
                .files(List.of(
                        FileUploadItemRequest.builder()
                                .name("file.txt")
                                .size(500L)
                                .hash("hash123")
                                .build()
                ))
                .build();

        UploadUrlsResponse res = fsPublicShareService.getUploadUrls(shareToken, null, req);

        assertNotNull(res);
        assertEquals(1, res.getPresignedUrls().size());
        assertEquals("30", res.getPresignedUrls().get(0).getNodeId());
        assertEquals("http://minio/upload/put", res.getPresignedUrls().get(0).getUrl());
        assertFalse(res.getPresignedUrls().get(0).getInstantUploaded());
    }

    @Test
    @DisplayName("Inherited Link (PUBLIC_LINK): mở token của file con trả về chính file con và tăng accessCount của thư mục cha")
    void testGetPublicShareInfo_InheritedFromPublicLink_TargetsChildNode() {
        sharedFolderNode.setMaterializedPath("root.5");
        sharedFileNode.setMaterializedPath("root.5.8");
        sharedFileNode.setParent(sharedFolderNode);

        FsShare childInheritedShare = FsShare.builder()
                .node(sharedFileNode)
                .shareMode(FsShare.ShareMode.INHERITED)
                .isPublic(false)
                .shareToken("tok_child_8")
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        publicShare.setAccessCount(1);
        when(fsShareRepository.findByShareToken("tok_child_8")).thenReturn(Optional.of(childInheritedShare));
        when(fsShareRepository.findNearestActiveExplicitAncestorShare("root.5.8", 8L))
                .thenReturn(Optional.of(publicShare));

        PublicShareInfoResponse res = fsPublicShareService.getPublicShareInfo("tok_child_8", null);

        assertEquals("tok_child_8", res.getShareToken());
        assertEquals(8L, res.getNodeId());
        assertEquals("hop-dong.pdf", res.getNodeName());
        assertFalse(res.getIsFolder());
        assertEquals("PUBLIC_LINK", res.getShareMode());
        assertEquals("VIEW", res.getPermission());
        assertEquals(2, publicShare.getAccessCount());
    }

    @Test
    @DisplayName("Inherited Link (USER_GROUP): kiểm tra quyền theo danh sách user của thư mục cha nhưng trỏ phạm vi tới node con")
    void testInheritedLink_UserGroup_ChecksParentMembership() {
        sharedFolderNode.setMaterializedPath("root.5");
        FsNode subFolder = FsNode.builder()
                .id(15L)
                .name("Sub-Docs")
                .isFolder(true)
                .materializedPath("root.5.15")
                .parent(sharedFolderNode)
                .nodeStatus(FsNode.Status.ACTIVE)
                .user(owner)
                .build();
        FsShare subInheritedShare = FsShare.builder()
                .node(subFolder)
                .shareMode(FsShare.ShareMode.INHERITED)
                .isPublic(false)
                .shareToken("tok_sub_15")
                .status(FsShare.ShareStatus.ACTIVE)
                .build();
        FsNodeShareUser memberGrant = FsNodeShareUser.builder()
                .node(sharedFolderNode)
                .userId(allowedUserId)
                .permission(editPermission)
                .build();

        when(fsShareRepository.findByShareToken("tok_sub_15")).thenReturn(Optional.of(subInheritedShare));
        when(fsShareRepository.findNearestActiveExplicitAncestorShare("root.5.15", 15L))
                .thenReturn(Optional.of(userGroupShare));

        // 1. Ẩn danh -> 401
        assertThrows(ShareAuthenticationRequiredException.class, () ->
                fsPublicShareService.getPublicShareInfo("tok_sub_15", null));

        // 2. Người ngoài -> 403
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(5L, outsiderUserId)).thenReturn(Optional.empty());
        assertThrows(AccessDeniedException.class, () ->
                fsPublicShareService.getPublicShareInfo("tok_sub_15", outsiderUserId));

        // 3. Thành viên trong nhóm của thư mục cha -> 200 với quyền EDIT và phạm vi node 15
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(5L, allowedUserId)).thenReturn(Optional.of(memberGrant));
        PublicShareInfoResponse info = fsPublicShareService.getPublicShareInfo("tok_sub_15", allowedUserId);
        assertEquals("tok_sub_15", info.getShareToken());
        assertEquals(15L, info.getNodeId());
        assertEquals("Sub-Docs", info.getNodeName());
        assertEquals("USER_GROUP", info.getShareMode());
        assertEquals("EDIT", info.getPermission());
    }

    @Test
    @DisplayName("Inherited Link: tổ tiên hết hạn -> 410 ShareExpiredException; tổ tiên bị thu hồi -> 404 ShareNotFoundException")
    void testInheritedLink_ExpiredAndRevokedAncestor() {
        sharedFileNode.setMaterializedPath("root.5.8");
        FsShare childInheritedShare = FsShare.builder()
                .node(sharedFileNode)
                .shareMode(FsShare.ShareMode.INHERITED)
                .shareToken("tok_child_8")
                .status(FsShare.ShareStatus.ACTIVE)
                .build();
        FsShare expiredAncestor = FsShare.builder()
                .node(sharedFolderNode)
                .shareMode(FsShare.ShareMode.PUBLIC_LINK)
                .isPublic(true)
                .expiresAt(LocalDateTime.now().minusHours(1))
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        when(fsShareRepository.findByShareToken("tok_child_8")).thenReturn(Optional.of(childInheritedShare));
        when(fsShareRepository.findNearestActiveExplicitAncestorShare("root.5.8", 8L)).thenReturn(Optional.empty());
        when(fsShareRepository.findNearestExplicitAncestorShare("root.5.8", 8L)).thenReturn(Optional.of(expiredAncestor));

        assertThrows(ShareExpiredException.class, () ->
                fsPublicShareService.getPublicShareInfo("tok_child_8", null));

        // Thu hồi (hoặc di chuyển khỏi thư mục chia sẻ)
        when(fsShareRepository.findNearestExplicitAncestorShare("root.5.8", 8L)).thenReturn(Optional.empty());
        assertThrows(vn.edu.hust.kat.storageservice.exception.ShareNotFoundException.class, () ->
                fsPublicShareService.getPublicShareInfo("tok_child_8", null));
    }
}
