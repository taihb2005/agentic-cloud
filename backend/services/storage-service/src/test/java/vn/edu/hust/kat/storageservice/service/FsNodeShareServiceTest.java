package vn.edu.hust.kat.storageservice.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.exception.DuplicateResourceException;
import vn.edu.hust.kat.storageservice.dto.request.ConfigureShareRequest;
import vn.edu.hust.kat.storageservice.dto.request.UpdateUserGroupShareRequest;
import vn.edu.hust.kat.storageservice.dto.response.NodeShareDetailResponse;
import vn.edu.hust.kat.storageservice.entity.*;
import vn.edu.hust.kat.storageservice.repository.*;
import vn.edu.hust.kat.storageservice.utils.ShareTokenGenerator;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class FsNodeShareServiceTest {

    @Mock
    private FsNodeRepository fsNodeRepository;

    @Mock
    private FsShareRepository fsShareRepository;

    @Mock
    private FsNodeShareUserRepository fsNodeShareUserRepository;

    @Mock
    private FsNodePermissionRepository fsNodePermissionRepository;

    @Mock
    private FsUserRepository fsUserRepository;

    @Mock
    private ShareTokenGenerator shareTokenGenerator;

    @InjectMocks
    private FsNodeShareService fsNodeShareService;

    private UUID ownerId;
    private UUID targetUserId;
    private Long nodeId;
    private FsUser ownerUser;
    private FsNode testNode;
    private FsNodePermission viewPermission;
    private FsNodePermission editPermission;

    @BeforeEach
    void setUp() {
        ownerId = UUID.randomUUID();
        targetUserId = UUID.randomUUID();
        nodeId = 100L;

        ownerUser = FsUser.builder().id(ownerId).storagePrefix("users/owner").build();
        testNode = FsNode.builder()
                .id(nodeId)
                .name("Tai-lieu-test")
                .isFolder(true)
                .user(ownerUser)
                .build();

        viewPermission = FsNodePermission.builder()
                .id(1L)
                .code(FsNodePermission.PermissionCode.VIEW)
                .description("Quyền xem")
                .build();

        editPermission = FsNodePermission.builder()
                .id(2L)
                .code(FsNodePermission.PermissionCode.EDIT)
                .description("Quyền chỉnh sửa")
                .build();
    }

    @Test
    @DisplayName("Cấu hình chia sẻ nhóm thành công, tạo share_token và shared_url để gửi người dùng")
    void testConfigureShare_UserGroup_SuccessGeneratesLink() {
        ConfigureShareRequest request = ConfigureShareRequest.builder()
                .shareMode("USER_GROUP")
                .permission("VIEW")
                .userIds(List.of(targetUserId))
                .build();

        when(fsNodeRepository.findById(nodeId)).thenReturn(Optional.of(testNode));
        when(fsNodePermissionRepository.findByCodeString("VIEW")).thenReturn(Optional.of(viewPermission));
        when(fsShareRepository.findByNodeId(nodeId)).thenReturn(Optional.empty());
        when(shareTokenGenerator.generateToken()).thenReturn("grp_tok_12345");
        when(fsShareRepository.existsByShareToken("grp_tok_12345")).thenReturn(false);
        when(fsShareRepository.save(any(FsShare.class))).thenAnswer(invocation -> invocation.getArgument(0));

        NodeShareDetailResponse response = fsNodeShareService.configureShare(ownerId, nodeId, request);

        assertNotNull(response);
        assertEquals(nodeId, response.getNodeId());
        assertEquals("USER_GROUP", response.getShareMode());
        assertEquals("VIEW", response.getPermission());
        assertEquals("grp_tok_12345", response.getShareToken());
        assertEquals("http://localhost/?share=grp_tok_12345", response.getSharedUrl());

        verify(fsNodeShareUserRepository).deleteByNodeId(nodeId);
        verify(fsNodeShareUserRepository).flush();
        verify(fsNodeShareUserRepository).save(argThat(u ->
                u.getUserId().equals(targetUserId) && u.getPermission().equals(viewPermission)
        ));
    }

    @Test
    @DisplayName("Chuyển từ PUBLIC_LINK sang USER_GROUP giữ nguyên share_token hiện có và tắt isPublic")
    void testConfigureShare_SwitchPublicToUserGroup_PreservesToken() {
        FsShare existingPublicShare = FsShare.builder()
                .node(testNode)
                .createdBy(ownerId)
                .shareMode(FsShare.ShareMode.PUBLIC_LINK)
                .isPublic(true)
                .shareToken("shared_tok_preserve")
                .permission(viewPermission)
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        ConfigureShareRequest request = ConfigureShareRequest.builder()
                .shareMode("USER_GROUP")
                .permission("EDIT")
                .userIds(List.of(targetUserId))
                .overrideExisting(true)
                .build();

        when(fsNodeRepository.findById(nodeId)).thenReturn(Optional.of(testNode));
        when(fsNodePermissionRepository.findByCodeString("EDIT")).thenReturn(Optional.of(editPermission));
        when(fsShareRepository.findByNodeId(nodeId)).thenReturn(Optional.of(existingPublicShare));
        when(fsShareRepository.save(any(FsShare.class))).thenAnswer(invocation -> invocation.getArgument(0));

        NodeShareDetailResponse response = fsNodeShareService.configureShare(ownerId, nodeId, request);

        assertEquals("USER_GROUP", response.getShareMode());
        assertEquals("EDIT", response.getPermission());
        assertEquals("shared_tok_preserve", response.getShareToken());
        assertFalse(Boolean.TRUE.equals(existingPublicShare.getIsPublic()));
        verify(shareTokenGenerator, never()).generateToken();
        verify(fsNodeShareUserRepository).deleteByNodeId(nodeId);
        verify(fsNodeShareUserRepository).flush();
    }

    @Test
    @DisplayName("Chuyển từ USER_GROUP sang PUBLIC_LINK giữ nguyên share_token hiện có và xóa danh sách user")
    void testConfigureShare_SwitchUserGroupToPublic_PreservesToken() {
        FsShare existingGroupShare = FsShare.builder()
                .node(testNode)
                .createdBy(ownerId)
                .shareMode(FsShare.ShareMode.USER_GROUP)
                .isPublic(false)
                .shareToken("shared_tok_preserve")
                .permission(viewPermission)
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        FsNodeShareUser existingUser = FsNodeShareUser.builder()
                .node(testNode)
                .userId(targetUserId)
                .permission(viewPermission)
                .build();

        ConfigureShareRequest request = ConfigureShareRequest.builder()
                .shareMode("PUBLIC_LINK")
                .permission("VIEW")
                .overrideExisting(true)
                .build();

        when(fsNodeRepository.findById(nodeId)).thenReturn(Optional.of(testNode));
        when(fsNodePermissionRepository.findByCodeString("VIEW")).thenReturn(Optional.of(viewPermission));
        when(fsShareRepository.findByNodeId(nodeId)).thenReturn(Optional.of(existingGroupShare));
        when(fsNodeShareUserRepository.findByNodeId(nodeId)).thenReturn(List.of(existingUser));
        when(fsShareRepository.save(any(FsShare.class))).thenAnswer(invocation -> invocation.getArgument(0));

        NodeShareDetailResponse response = fsNodeShareService.configureShare(ownerId, nodeId, request);

        assertEquals("PUBLIC_LINK", response.getShareMode());
        assertEquals("shared_tok_preserve", response.getShareToken());
        assertTrue(Boolean.TRUE.equals(existingGroupShare.getIsPublic()));
        verify(shareTokenGenerator, never()).generateToken();
        verify(fsNodeShareUserRepository).deleteByNodeId(nodeId);
        verify(fsNodeShareUserRepository).flush();
    }

    @Test
    @DisplayName("Từ chối khi không phải Chủ sở hữu (Owner) gọi cấu hình chia sẻ")
    void testConfigureShare_NonOwner_ThrowsAccessDenied() {
        UUID strangerId = UUID.randomUUID();
        ConfigureShareRequest request = ConfigureShareRequest.builder()
                .shareMode("USER_GROUP")
                .permission("VIEW")
                .userIds(List.of(targetUserId))
                .build();

        when(fsNodeRepository.findById(nodeId)).thenReturn(Optional.of(testNode));

        assertThrows(AccessDeniedException.class, () ->
                fsNodeShareService.configureShare(strangerId, nodeId, request)
        );
    }

    @Test
    @DisplayName("Từ chối khi chia sẻ file/folder cho chính mình")
    void testConfigureShare_ShareWithSelf_ThrowsBadRequest() {
        ConfigureShareRequest request = ConfigureShareRequest.builder()
                .shareMode("USER_GROUP")
                .permission("VIEW")
                .userIds(List.of(ownerId))
                .build();

        when(fsNodeRepository.findById(nodeId)).thenReturn(Optional.of(testNode));
        when(fsNodePermissionRepository.findByCodeString("VIEW")).thenReturn(Optional.of(viewPermission));

        assertThrows(BadRequestException.class, () ->
                fsNodeShareService.configureShare(ownerId, nodeId, request)
        );
    }

    @Test
    @DisplayName("Kiểm tra loại trừ lẫn nhau: Node đang có Public link thì không được chia sẻ nhóm nếu overrideExisting=false")
    void testConfigureShare_Conflict_PublicExists() {
        FsShare publicShare = FsShare.builder()
                .node(testNode)
                .shareMode(FsShare.ShareMode.PUBLIC_LINK)
                .isPublic(true)
                .build();

        ConfigureShareRequest request = ConfigureShareRequest.builder()
                .shareMode("USER_GROUP")
                .permission("VIEW")
                .userIds(List.of(targetUserId))
                .overrideExisting(false)
                .build();

        when(fsNodeRepository.findById(nodeId)).thenReturn(Optional.of(testNode));
        when(fsNodePermissionRepository.findByCodeString("VIEW")).thenReturn(Optional.of(viewPermission));
        when(fsShareRepository.findByNodeId(nodeId)).thenReturn(Optional.of(publicShare));

        assertThrows(DuplicateResourceException.class, () ->
                fsNodeShareService.configureShare(ownerId, nodeId, request)
        );
    }

    @Test
    @DisplayName("Hủy toàn bộ chia sẻ (revokeAllShare) đưa node về trạng thái riêng tư PRIVATE và xóa share_token")
    void testRevokeAllShare_Success() {
        FsShare existingShare = FsShare.builder()
                .node(testNode)
                .shareMode(FsShare.ShareMode.USER_GROUP)
                .shareToken("tok_to_clear")
                .sharedUrl("http://localhost:5000/?share=tok_to_clear")
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        when(fsNodeRepository.findById(nodeId)).thenReturn(Optional.of(testNode));
        when(fsShareRepository.findByNodeId(nodeId)).thenReturn(Optional.of(existingShare));

        fsNodeShareService.revokeAllShare(ownerId, nodeId);

        verify(fsNodeShareUserRepository).deleteByNodeId(nodeId);
        verify(fsShareRepository).save(argThat(s ->
                s.getShareMode() == FsShare.ShareMode.NONE &&
                s.getStatus() == FsShare.ShareStatus.REVOKED &&
                !Boolean.TRUE.equals(s.getIsPublic()) &&
                s.getShareToken() == null &&
                s.getSharedUrl() == null
        ));
    }

    @Test
    @DisplayName("Cập nhật nhóm user với action CHANGE_PERMISSION đổi đồng bộ quyền cho nhóm")
    void testUpdateUserGroup_ChangePermission() {
        FsShare share = FsShare.builder()
                .node(testNode)
                .shareMode(FsShare.ShareMode.USER_GROUP)
                .shareToken("tok_existing")
                .permission(viewPermission)
                .build();

        FsNodeShareUser shareUser = FsNodeShareUser.builder()
                .node(testNode)
                .userId(targetUserId)
                .permission(viewPermission)
                .build();

        UpdateUserGroupShareRequest request = UpdateUserGroupShareRequest.builder()
                .action("CHANGE_PERMISSION")
                .permission("EDIT")
                .build();

        when(fsNodeRepository.findById(nodeId)).thenReturn(Optional.of(testNode));
        when(fsShareRepository.findByNodeId(nodeId)).thenReturn(Optional.of(share));
        when(fsNodePermissionRepository.findByCodeString("EDIT")).thenReturn(Optional.of(editPermission));
        when(fsNodeShareUserRepository.findByNodeId(nodeId)).thenReturn(List.of(shareUser));

        NodeShareDetailResponse response = fsNodeShareService.updateUserGroupShare(ownerId, nodeId, request);

        assertNotNull(response);
        assertEquals("EDIT", response.getPermission());
        verify(fsNodeShareUserRepository).save(argThat(u -> u.getPermission().equals(editPermission)));
    }

    @Test
    @DisplayName("Lazy Traversal: getShareDetail trên node con lazy-tạo INHERITED với token riêng và lấy quyền từ tổ tiên gần nhất")
    void testGetShareDetail_ChildNode_LazyCreatesInheritedLink() {
        FsNode parentFolder = FsNode.builder()
                .id(50L)
                .name("Shared-Parent")
                .isFolder(true)
                .materializedPath("root.50")
                .nodeStatus(FsNode.Status.ACTIVE)
                .user(ownerUser)
                .build();
        FsNode childFile = FsNode.builder()
                .id(101L)
                .name("Report.pdf")
                .isFolder(false)
                .materializedPath("root.50.101")
                .parent(parentFolder)
                .nodeStatus(FsNode.Status.ACTIVE)
                .user(ownerUser)
                .build();
        FsShare parentShare = FsShare.builder()
                .node(parentFolder)
                .createdBy(ownerId)
                .shareMode(FsShare.ShareMode.USER_GROUP)
                .isPublic(false)
                .shareToken("tok_parent_50")
                .sharedUrl("http://localhost:5000/?share=tok_parent_50")
                .permission(editPermission)
                .status(FsShare.ShareStatus.ACTIVE)
                .build();
        FsNodeShareUser parentUser = FsNodeShareUser.builder()
                .node(parentFolder)
                .userId(targetUserId)
                .permission(editPermission)
                .build();

        when(fsNodeRepository.findById(101L)).thenReturn(Optional.of(childFile));
        when(fsShareRepository.findByNodeId(101L)).thenReturn(Optional.empty());
        when(fsShareRepository.findNearestActiveExplicitAncestorShare("root.50.101", 101L))
                .thenReturn(Optional.of(parentShare));
        when(shareTokenGenerator.generateToken()).thenReturn("tok_child_101");
        when(fsShareRepository.existsByShareToken("tok_child_101")).thenReturn(false);
        when(fsShareRepository.save(any(FsShare.class))).thenAnswer(inv -> inv.getArgument(0));
        when(fsNodeShareUserRepository.findByNodeId(50L)).thenReturn(List.of(parentUser));

        NodeShareDetailResponse detail = fsNodeShareService.getShareDetail(ownerId, 101L);

        assertEquals(101L, detail.getNodeId());
        assertEquals("Report.pdf", detail.getNodeName());
        assertEquals("USER_GROUP", detail.getShareMode());
        assertEquals("EDIT", detail.getPermission());
        assertEquals("tok_child_101", detail.getShareToken());
        assertNotEquals("tok_parent_50", detail.getShareToken());
        assertEquals("http://localhost/?share=tok_child_101", detail.getSharedUrl());
        assertTrue(Boolean.TRUE.equals(detail.getIsInherited()));
        assertEquals(50L, detail.getInheritedFromNodeId());
        assertEquals("Shared-Parent", detail.getInheritedFromNodeName());
        assertTrue(Boolean.TRUE.equals(detail.getHasParentShare()));
        assertEquals(1, detail.getUsers().size());
        assertEquals(targetUserId, detail.getUsers().getFirst().getUserId());

        verify(fsShareRepository).save(argThat(s ->
                s.getShareMode() == FsShare.ShareMode.INHERITED &&
                "tok_child_101".equals(s.getShareToken()) &&
                !Boolean.TRUE.equals(s.getIsPublic()) &&
                s.getStatus() == FsShare.ShareStatus.ACTIVE
        ));
    }

    @Test
    @DisplayName("Lazy Traversal: gọi lại getShareDetail tái sử dụng share_token INHERITED cũ và phản ánh quyền mới của cha")
    void testGetShareDetail_ChildNode_ReusesTokenAndReflectsUpdatedParent() {
        FsNode parentFolder = FsNode.builder()
                .id(50L)
                .name("Shared-Parent")
                .isFolder(true)
                .materializedPath("root.50")
                .user(ownerUser)
                .build();
        FsNode childFile = FsNode.builder()
                .id(101L)
                .name("Report.pdf")
                .isFolder(false)
                .materializedPath("root.50.101")
                .parent(parentFolder)
                .user(ownerUser)
                .build();
        FsShare existingInherited = FsShare.builder()
                .node(childFile)
                .createdBy(ownerId)
                .shareMode(FsShare.ShareMode.INHERITED)
                .isPublic(false)
                .shareToken("tok_child_existing")
                .sharedUrl("http://localhost:5000/?share=tok_child_existing")
                .status(FsShare.ShareStatus.ACTIVE)
                .build();
        FsShare updatedParentShare = FsShare.builder()
                .node(parentFolder)
                .shareMode(FsShare.ShareMode.PUBLIC_LINK)
                .isPublic(true)
                .shareToken("tok_parent_50")
                .permission(viewPermission)
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        when(fsNodeRepository.findById(101L)).thenReturn(Optional.of(childFile));
        when(fsShareRepository.findByNodeId(101L)).thenReturn(Optional.of(existingInherited));
        when(fsShareRepository.findNearestActiveExplicitAncestorShare("root.50.101", 101L))
                .thenReturn(Optional.of(updatedParentShare));

        NodeShareDetailResponse detail = fsNodeShareService.getShareDetail(ownerId, 101L);

        assertEquals("PUBLIC_LINK", detail.getShareMode());
        assertEquals("VIEW", detail.getPermission());
        assertEquals("tok_child_existing", detail.getShareToken());
        assertEquals("http://localhost:5000/?share=tok_child_existing", detail.getSharedUrl());
        assertTrue(Boolean.TRUE.equals(detail.getIsInherited()));
        verify(shareTokenGenerator, never()).generateToken();
        verify(fsShareRepository, never()).save(any());
    }

    @Test
    @DisplayName("getDirectShareDetail: node INHERITED trả PRIVATE và không ghi DB")
    void testGetDirectShareDetail_InheritedReturnsPrivateWithoutWrite() {
        FsShare inheritedShare = FsShare.builder()
                .node(testNode)
                .shareMode(FsShare.ShareMode.INHERITED)
                .shareToken("tok_child_100")
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        when(fsNodeRepository.findById(nodeId)).thenReturn(Optional.of(testNode));
        when(fsShareRepository.findByNodeId(nodeId)).thenReturn(Optional.of(inheritedShare));

        NodeShareDetailResponse detail = fsNodeShareService.getDirectShareDetail(ownerId, nodeId);

        assertEquals("PRIVATE", detail.getShareMode());
        assertNull(detail.getShareToken());
        assertFalse(Boolean.TRUE.equals(detail.getIsInherited()));
        verify(fsShareRepository, never()).save(any());
    }

    @Test
    @DisplayName("configureShare trên node INHERITED nâng lên explicit override và giữ nguyên share_token")
    void testConfigureShare_UpgradeInheritedToExplicit_PreservesToken() {
        FsNode childNode = FsNode.builder()
                .id(101L)
                .name("Child.pdf")
                .isFolder(false)
                .materializedPath("root.50.101")
                .user(ownerUser)
                .build();
        FsShare inheritedShare = FsShare.builder()
                .node(childNode)
                .createdBy(ownerId)
                .shareMode(FsShare.ShareMode.INHERITED)
                .isPublic(false)
                .shareToken("tok_child_keep")
                .sharedUrl("http://localhost:5000/?share=tok_child_keep")
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        ConfigureShareRequest request = ConfigureShareRequest.builder()
                .shareMode("USER_GROUP")
                .permission("VIEW")
                .userIds(List.of(targetUserId))
                .overrideExisting(false)
                .build();

        when(fsNodeRepository.findById(101L)).thenReturn(Optional.of(childNode));
        when(fsNodePermissionRepository.findByCodeString("VIEW")).thenReturn(Optional.of(viewPermission));
        when(fsShareRepository.findByNodeId(101L)).thenReturn(Optional.of(inheritedShare));
        when(fsShareRepository.save(any(FsShare.class))).thenAnswer(inv -> inv.getArgument(0));
        when(fsShareRepository.findNearestActiveExplicitAncestorShare("root.50.101", 101L))
                .thenReturn(Optional.empty());

        NodeShareDetailResponse response = fsNodeShareService.configureShare(ownerId, 101L, request);

        assertEquals("USER_GROUP", response.getShareMode());
        assertEquals("tok_child_keep", response.getShareToken());
        assertFalse(Boolean.TRUE.equals(response.getIsInherited()));
        verify(shareTokenGenerator, never()).generateToken();
    }

    @Test
    @DisplayName("Lan truyền từ thư mục cha: configureShare & updateUserGroupShare reset cấu hình riêng của con cháu về INHERITED")
    void testFolderShareUpdate_CascadesResetDescendantOverrides() {
        testNode.setMaterializedPath("root.100");
        ConfigureShareRequest request = ConfigureShareRequest.builder()
                .shareMode("PUBLIC_LINK")
                .permission("EDIT")
                .overrideExisting(true)
                .build();

        when(fsNodeRepository.findById(nodeId)).thenReturn(Optional.of(testNode));
        when(fsNodePermissionRepository.findByCodeString("EDIT")).thenReturn(Optional.of(editPermission));
        when(fsShareRepository.findByNodeId(nodeId)).thenReturn(Optional.empty());
        when(fsNodeShareUserRepository.findByNodeId(nodeId)).thenReturn(Collections.emptyList());
        when(shareTokenGenerator.generateToken()).thenReturn("tok_folder_100");
        when(fsShareRepository.existsByShareToken("tok_folder_100")).thenReturn(false);
        when(fsShareRepository.save(any(FsShare.class))).thenAnswer(inv -> inv.getArgument(0));
        when(fsShareRepository.findNearestActiveExplicitAncestorShare("root.100", nodeId))
                .thenReturn(Optional.empty());

        fsNodeShareService.configureShare(ownerId, nodeId, request);

        verify(fsNodeShareUserRepository).deleteAllByDescendantNodes("root.100", nodeId);
        verify(fsShareRepository).resetDescendantExplicitSharesToInherited("root.100", nodeId);
    }

    @Test
    @DisplayName("A1: revokeAllShare trên node đang INHERITED bị từ chối kèm thông tin thư mục nguồn")
    void testRevokeAllShare_InheritedNode_ThrowsWithSourceFolderInfo() {
        FsNode parentFolder = FsNode.builder()
                .id(50L)
                .name("Du-an-2026")
                .isFolder(true)
                .materializedPath("root.50")
                .user(ownerUser)
                .build();
        FsNode childFile = FsNode.builder()
                .id(101L)
                .name("Hop-dong.pdf")
                .isFolder(false)
                .materializedPath("root.50.101")
                .user(ownerUser)
                .build();
        FsShare inheritedShare = FsShare.builder()
                .node(childFile)
                .shareMode(FsShare.ShareMode.INHERITED)
                .shareToken("tok_child_101")
                .status(FsShare.ShareStatus.ACTIVE)
                .build();
        FsShare parentShare = FsShare.builder()
                .node(parentFolder)
                .shareMode(FsShare.ShareMode.PUBLIC_LINK)
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        when(fsNodeRepository.findById(101L)).thenReturn(Optional.of(childFile));
        when(fsShareRepository.findByNodeId(101L)).thenReturn(Optional.of(inheritedShare));
        when(fsShareRepository.findNearestActiveExplicitAncestorShare("root.50.101", 101L))
                .thenReturn(Optional.of(parentShare));

        BadRequestException ex = assertThrows(BadRequestException.class, () ->
                fsNodeShareService.revokeAllShare(ownerId, 101L));
        assertTrue(ex.getMessage().contains("Du-an-2026"));
        assertTrue(ex.getMessage().contains("50"));
        verify(fsShareRepository, never()).save(any());
    }

    @Test
    @DisplayName("A1: revokeAllShare trên node ghi đè riêng trong thư mục đang chia sẻ đặt lại node về INHERITED và giữ share_token")
    void testRevokeAllShare_OverriddenNodeInsideSharedParent_ResetsToInherited() {
        FsNode parentFolder = FsNode.builder()
                .id(50L)
                .name("Du-an-2026")
                .isFolder(true)
                .materializedPath("root.50")
                .user(ownerUser)
                .build();
        FsNode childFolder = FsNode.builder()
                .id(102L)
                .name("Sub-Tai-Lieu")
                .isFolder(true)
                .materializedPath("root.50.102")
                .user(ownerUser)
                .build();
        FsShare overrideShare = FsShare.builder()
                .node(childFolder)
                .shareMode(FsShare.ShareMode.USER_GROUP)
                .isPublic(false)
                .shareToken("tok_child_102")
                .sharedUrl("http://localhost:5000/?share=tok_child_102")
                .permission(editPermission)
                .status(FsShare.ShareStatus.ACTIVE)
                .build();
        FsShare parentShare = FsShare.builder()
                .node(parentFolder)
                .shareMode(FsShare.ShareMode.PUBLIC_LINK)
                .isPublic(true)
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        when(fsNodeRepository.findById(102L)).thenReturn(Optional.of(childFolder));
        when(fsShareRepository.findByNodeId(102L)).thenReturn(Optional.of(overrideShare));
        when(fsShareRepository.findNearestActiveExplicitAncestorShare("root.50.102", 102L))
                .thenReturn(Optional.of(parentShare));

        fsNodeShareService.revokeAllShare(ownerId, 102L);

        verify(fsNodeShareUserRepository).deleteByNodeId(102L);
        verify(fsShareRepository).save(argThat(s ->
                s.getShareMode() == FsShare.ShareMode.INHERITED &&
                s.getStatus() == FsShare.ShareStatus.ACTIVE &&
                "tok_child_102".equals(s.getShareToken()) &&
                s.getPermission() == null
        ));
        verify(fsNodeShareUserRepository).deleteAllByDescendantNodes("root.50.102", 102L);
        verify(fsShareRepository).resetDescendantExplicitSharesToInherited("root.50.102", 102L);
    }

    @Test
    @DisplayName("A3: revokeAllShare trên thư mục gốc đang chia sẻ thu hồi toàn bộ node con cháu và xóa share_token")
    void testRevokeAllShare_RootSharedFolder_RevokesAllDescendants() {
        testNode.setMaterializedPath("root.100");
        FsShare rootShare = FsShare.builder()
                .node(testNode)
                .shareMode(FsShare.ShareMode.PUBLIC_LINK)
                .isPublic(true)
                .shareToken("tok_root_100")
                .sharedUrl("http://localhost:5000/?share=tok_root_100")
                .status(FsShare.ShareStatus.ACTIVE)
                .build();

        when(fsNodeRepository.findById(nodeId)).thenReturn(Optional.of(testNode));
        when(fsShareRepository.findByNodeId(nodeId)).thenReturn(Optional.of(rootShare));
        when(fsShareRepository.findNearestActiveExplicitAncestorShare("root.100", nodeId))
                .thenReturn(Optional.empty());

        fsNodeShareService.revokeAllShare(ownerId, nodeId);

        verify(fsShareRepository).save(argThat(s ->
                s.getShareMode() == FsShare.ShareMode.NONE &&
                s.getStatus() == FsShare.ShareStatus.REVOKED &&
                s.getShareToken() == null
        ));
        verify(fsNodeShareUserRepository).deleteAllByDescendantNodes("root.100", nodeId);
        verify(fsShareRepository).revokeAllDescendantShares("root.100", nodeId);
    }
}
