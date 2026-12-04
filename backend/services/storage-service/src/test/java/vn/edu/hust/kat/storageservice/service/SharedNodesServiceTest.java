package vn.edu.hust.kat.storageservice.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.security.access.AccessDeniedException;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.storageservice.dto.response.EffectiveAccessResponse;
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

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SharedNodesServiceTest {

    @Mock
    private FsNodeRepository fsNodeRepository;

    @Mock
    private FsNodeShareUserRepository fsNodeShareUserRepository;

    @InjectMocks
    private SharedNodesService sharedNodesService;

    private UUID ownerId;
    private UUID bobUserId;
    private FsUser ownerUser;
    private FsNodePermission viewPermission;
    private FsNodePermission editPermission;

    @BeforeEach
    void setUp() {
        ownerId = UUID.randomUUID();
        bobUserId = UUID.randomUUID();
        ownerUser = FsUser.builder().id(ownerId).storagePrefix("users/alice").build();

        viewPermission = FsNodePermission.builder()
                .id(1L)
                .code(FsNodePermission.PermissionCode.VIEW)
                .build();

        editPermission = FsNodePermission.builder()
                .id(2L)
                .code(FsNodePermission.PermissionCode.EDIT)
                .build();
    }

    @Test
    @DisplayName("getSharedWithMe - Lấy danh sách chia sẻ kèm share_token và shared_url thành công")
    void testGetSharedWithMe_Success() {
        FsShare share1 = FsShare.builder()
                .shareToken("tok_folder_5")
                .sharedUrl("http://localhost:5000/?share=tok_folder_5")
                .status(FsShare.ShareStatus.ACTIVE)
                .build();
        FsShare share2 = FsShare.builder()
                .shareToken("tok_file_14")
                .sharedUrl("http://localhost:5000/?share=tok_file_14")
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        FsNode folderNode = FsNode.builder()
                .id(5L)
                .name("Tai-lieu-du-an-2026")
                .isFolder(true)
                .user(ownerUser)
                .share(share1)
                .build();

        FsNode fileNode = FsNode.builder()
                .id(14L)
                .name("Thiet-ke-kien-truc.docx")
                .isFolder(false)
                .user(ownerUser)
                .share(share2)
                .mimeType("application/vnd.openxmlformats-officedocument.wordprocessingml.document")
                .sizeBytes(524288L)
                .build();

        FsNodeShareUser su1 = FsNodeShareUser.builder()
                .node(folderNode)
                .userId(bobUserId)
                .permission(viewPermission)
                .createdAt(LocalDateTime.now())
                .build();

        FsNodeShareUser su2 = FsNodeShareUser.builder()
                .node(fileNode)
                .userId(bobUserId)
                .permission(editPermission)
                .createdAt(LocalDateTime.now())
                .build();

        Page<FsNodeShareUser> page = new PageImpl<>(List.of(su1, su2));
        when(fsNodeShareUserRepository.findSharedWithMe(eq(bobUserId), isNull(), isNull(), isNull(), any(Pageable.class)))
                .thenReturn(page);

        PagedResponse<SharedWithMeNodeResponse> result = sharedNodesService.getSharedWithMe(
                bobUserId, null, null, null, 0, 20, "shared_at,desc"
        );

        assertNotNull(result);
        assertEquals(2, result.getContent().size());

        SharedWithMeNodeResponse r1 = result.getContent().get(0);
        assertEquals(5L, r1.getNodeId());
        assertEquals("Tai-lieu-du-an-2026", r1.getName());
        assertTrue(r1.getIsFolder());
        assertEquals("tok_folder_5", r1.getShareToken());
        assertEquals("http://localhost:5000/?share=tok_folder_5", r1.getSharedUrl());

        SharedWithMeNodeResponse r2 = result.getContent().get(1);
        assertEquals(14L, r2.getNodeId());
        assertFalse(r2.getIsFolder());
        assertEquals("EDIT", r2.getPermission());
        assertEquals("tok_file_14", r2.getShareToken());
    }

    @Test
    @DisplayName("getSharedWithMe - node_type không hợp lệ ném BadRequestException")
    void testGetSharedWithMe_InvalidNodeType() {
        assertThrows(BadRequestException.class, () ->
                sharedNodesService.getSharedWithMe(bobUserId, "INVALID", null, null, 0, 20, null)
        );
    }

    @Test
    @DisplayName("getSharedWithMe - permission không hợp lệ ném BadRequestException")
    void testGetSharedWithMe_InvalidPermission() {
        assertThrows(BadRequestException.class, () ->
                sharedNodesService.getSharedWithMe(bobUserId, null, "ADMIN", null, 0, 20, null)
        );
    }

    @Test
    @DisplayName("checkEffectiveAccess - Quyền Chủ sở hữu (Owner)")
    void testCheckEffectiveAccess_Owner() {
        FsNode node = FsNode.builder()
                .id(10L)
                .name("MyProjectFolder")
                .isFolder(true)
                .user(ownerUser)
                .build();

        when(fsNodeRepository.findById(10L)).thenReturn(Optional.of(node));

        EffectiveAccessResponse response = sharedNodesService.checkEffectiveAccess(ownerId, 10L);

        assertNotNull(response);
        assertEquals(10L, response.getNodeId());
        assertTrue(response.getIsOwner());
        assertEquals("OWNER", response.getEffectivePermission());
        assertFalse(response.getIsInherited());
        assertTrue(response.getCanView());
        assertTrue(response.getCanEdit());
    }

    @Test
    @DisplayName("checkEffectiveAccess - Quyền trực tiếp (Direct Share)")
    void testCheckEffectiveAccess_DirectShare() {
        FsNode node = FsNode.builder()
                .id(5L)
                .name("SharedFolder")
                .isFolder(true)
                .user(ownerUser)
                .share(FsShare.builder().status(FsShare.ShareStatus.ACTIVE).build())
                .build();

        FsNodeShareUser directShare = FsNodeShareUser.builder()
                .node(node)
                .userId(bobUserId)
                .permission(viewPermission)
                .build();

        when(fsNodeRepository.findById(5L)).thenReturn(Optional.of(node));
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(5L, bobUserId)).thenReturn(Optional.of(directShare));

        EffectiveAccessResponse response = sharedNodesService.checkEffectiveAccess(bobUserId, 5L);

        assertNotNull(response);
        assertFalse(response.getIsOwner());
        assertEquals("VIEW", response.getEffectivePermission());
        assertFalse(response.getIsInherited());
        assertTrue(response.getCanView());
        assertFalse(response.getCanEdit());
    }

    @Test
    @DisplayName("checkEffectiveAccess - Quyền kế thừa từ thư mục cha (Inherited Share)")
    void testCheckEffectiveAccess_InheritedShare() {
        FsShare folderShare = FsShare.builder()
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        FsNode parentFolder = FsNode.builder()
                .id(5L)
                .name("Tai-lieu-du-an-2026")
                .isFolder(true)
                .user(ownerUser)
                .share(folderShare)
                .build();

        FsNode childFile = FsNode.builder()
                .id(12L)
                .name("Ban-ve-CAD.dwg")
                .isFolder(false)
                .user(ownerUser)
                .parent(parentFolder)
                .build();

        FsNodeShareUser ancestorShare = FsNodeShareUser.builder()
                .node(parentFolder)
                .userId(bobUserId)
                .permission(viewPermission)
                .build();

        when(fsNodeRepository.findById(12L)).thenReturn(Optional.of(childFile));
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(12L, bobUserId)).thenReturn(Optional.empty());
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(5L, bobUserId)).thenReturn(Optional.of(ancestorShare));

        EffectiveAccessResponse response = sharedNodesService.checkEffectiveAccess(bobUserId, 12L);

        assertNotNull(response);
        assertEquals(12L, response.getNodeId());
        assertEquals("Ban-ve-CAD.dwg", response.getNodeName());
        assertFalse(response.getIsOwner());
        assertEquals("VIEW", response.getEffectivePermission());
        assertTrue(response.getIsInherited());
        assertEquals(5L, response.getInheritedFromNodeId());
        assertEquals("Tai-lieu-du-an-2026", response.getInheritedFromNodeName());
        assertTrue(response.getCanView());
        assertFalse(response.getCanEdit());
    }

    @Test
    @DisplayName("checkEffectiveAccess - Không có quyền truy cập ném AccessDeniedException")
    void testCheckEffectiveAccess_PermissionDenied() {
        FsNode node = FsNode.builder()
                .id(10L)
                .name("PrivateFolder")
                .isFolder(true)
                .user(ownerUser)
                .build();

        when(fsNodeRepository.findById(10L)).thenReturn(Optional.of(node));
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(10L, bobUserId)).thenReturn(Optional.empty());

        assertThrows(AccessDeniedException.class, () ->
                sharedNodesService.checkEffectiveAccess(bobUserId, 10L)
        );
    }

    @Test
    @DisplayName("checkEffectiveAccess - Ranh giới tổ tiên gần nhất: thư mục con ghi đè USER_GROUP chặn user chỉ có quyền ở thư mục ông")
    void testCheckEffectiveAccess_StopsAtNearestExplicitOverrideBoundary() {
        FsNode grandParent = FsNode.builder()
                .id(5L)
                .name("Company")
                .isFolder(true)
                .user(ownerUser)
                .share(FsShare.builder().id(UUID.randomUUID()).shareMode(FsShare.ShareMode.USER_GROUP).status(FsShare.ShareStatus.ACTIVE).build())
                .build();
        FsNode overriddenParent = FsNode.builder()
                .id(6L)
                .name("Finance-Secret")
                .isFolder(true)
                .user(ownerUser)
                .parent(grandParent)
                .share(FsShare.builder().id(UUID.randomUUID()).shareMode(FsShare.ShareMode.USER_GROUP).status(FsShare.ShareStatus.ACTIVE).build())
                .build();
        FsNode leafFile = FsNode.builder()
                .id(7L)
                .name("salary.xlsx")
                .isFolder(false)
                .user(ownerUser)
                .parent(overriddenParent)
                .build();

        when(fsNodeRepository.findById(7L)).thenReturn(Optional.of(leafFile));
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(7L, bobUserId)).thenReturn(Optional.empty());
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(6L, bobUserId)).thenReturn(Optional.empty());

        assertThrows(AccessDeniedException.class, () ->
                sharedNodesService.checkEffectiveAccess(bobUserId, 7L)
        );
    }

    @Test
    @DisplayName("checkEffectiveAccess - Thừa kế quyền từ tổ tiên đang bật PUBLIC_LINK")
    void testCheckEffectiveAccess_InheritedFromPublicLink() {
        FsShare publicParentShare = FsShare.builder()
                .shareMode(FsShare.ShareMode.PUBLIC_LINK)
                .isPublic(true)
                .permission(editPermission)
                .status(FsShare.ShareStatus.ACTIVE)
                .build();
        FsNode parentFolder = FsNode.builder()
                .id(5L)
                .name("PublicWorkspace")
                .isFolder(true)
                .user(ownerUser)
                .share(publicParentShare)
                .build();
        FsNode childFile = FsNode.builder()
                .id(8L)
                .name("guide.md")
                .isFolder(false)
                .user(ownerUser)
                .parent(parentFolder)
                .build();

        when(fsNodeRepository.findById(8L)).thenReturn(Optional.of(childFile));
        when(fsNodeShareUserRepository.findByNodeIdAndUserId(8L, bobUserId)).thenReturn(Optional.empty());

        EffectiveAccessResponse response = sharedNodesService.checkEffectiveAccess(bobUserId, 8L);

        assertFalse(response.getIsOwner());
        assertEquals("EDIT", response.getEffectivePermission());
        assertTrue(response.getIsInherited());
        assertEquals(5L, response.getInheritedFromNodeId());
        assertEquals("PublicWorkspace", response.getInheritedFromNodeName());
        assertTrue(response.getCanView());
        assertTrue(response.getCanEdit());
    }
}
