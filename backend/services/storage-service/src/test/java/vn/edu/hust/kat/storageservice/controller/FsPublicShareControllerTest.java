package vn.edu.hust.kat.storageservice.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.storageservice.dto.internal.PublicZipDownloadScope;
import vn.edu.hust.kat.storageservice.dto.internal.ZipDownloadPlan;
import vn.edu.hust.kat.storageservice.dto.request.CreateFolderRequest;
import vn.edu.hust.kat.storageservice.dto.request.FileUploadItemRequest;
import vn.edu.hust.kat.storageservice.dto.request.PublicDownloadRequest;
import vn.edu.hust.kat.storageservice.dto.request.PublicDownloadZipRequest;
import vn.edu.hust.kat.storageservice.dto.request.UploadUrlRequest;
import vn.edu.hust.kat.storageservice.dto.response.*;
import vn.edu.hust.kat.storageservice.entity.FsUser;
import vn.edu.hust.kat.storageservice.exception.PublicShareExceptionHandler;
import vn.edu.hust.kat.storageservice.exception.ShareAuthenticationRequiredException;
import vn.edu.hust.kat.storageservice.exception.TooManyConcurrentDownloadsException;
import vn.edu.hust.kat.storageservice.exception.ZipDownloadLimitExceededException;
import vn.edu.hust.kat.storageservice.service.FolderDownloadService;
import vn.edu.hust.kat.storageservice.service.FsPublicShareService;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@ExtendWith(MockitoExtension.class)
class FsPublicShareControllerTest {

    private MockMvc mockMvc;

    @Mock
    private FsPublicShareService fsPublicShareService;

    @Mock
    private FolderDownloadService folderDownloadService;

    @InjectMocks
    private FsPublicShareController fsPublicShareController;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final String shareToken = "pub_tok_123456";
    private FsUser mockAuthUser;

    @BeforeEach
    void setUp() {
        mockAuthUser = null;

        HandlerMethodArgumentResolver authUserResolver = new HandlerMethodArgumentResolver() {
            @Override
            public boolean supportsParameter(MethodParameter parameter) {
                return parameter.getParameterType().isAssignableFrom(FsUser.class);
            }

            @Override
            public Object resolveArgument(MethodParameter parameter, ModelAndViewContainer mavContainer,
                                          NativeWebRequest webRequest, WebDataBinderFactory binderFactory) {
                return mockAuthUser;
            }
        };

        mockMvc = MockMvcBuilders.standaloneSetup(fsPublicShareController)
                .setCustomArgumentResolvers(authUserResolver)
                .setControllerAdvice(new PublicShareExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET /storage-service/shares/{shareToken} - Xem thông tin link chia sẻ thành công")
    void testGetPublicShareInfo() throws Exception {
        PublicShareInfoResponse response = PublicShareInfoResponse.builder()
                .shareToken(shareToken)
                .nodeId(5L)
                .nodeName("test-folder")
                .isFolder(true)
                .shareMode("PUBLIC_LINK")
                .permission("VIEW")
                .isOwner(false)
                .ownerDisplayName("alice")
                .build();

        when(fsPublicShareService.getPublicShareInfo(shareToken, null)).thenReturn(response);

        mockMvc.perform(get("/storage-service/shares/{shareToken}", shareToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.share_token").value(shareToken))
                .andExpect(jsonPath("$.data.node_id").value(5))
                .andExpect(jsonPath("$.data.node_name").value("test-folder"))
                .andExpect(jsonPath("$.data.share_mode").value("PUBLIC_LINK"))
                .andExpect(jsonPath("$.data.is_folder").value(true));

        // Kiểm tra tương thích đường dẫn alias /shares/public/{shareToken}
        mockMvc.perform(get("/storage-service/shares/public/{shareToken}", shareToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.share_token").value(shareToken));
    }

    @Test
    @DisplayName("GET /storage-service/shares/{shareToken} - Trả về 401 khi link USER_GROUP chưa đăng nhập")
    void testGetShareInfo_RequiresAuth_Returns401() throws Exception {
        when(fsPublicShareService.getPublicShareInfo(shareToken, null))
                .thenThrow(new ShareAuthenticationRequiredException("Vui lòng đăng nhập"));

        mockMvc.perform(get("/storage-service/shares/{shareToken}", shareToken))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value(401));
    }

    @Test
    @DisplayName("GET /storage-service/shares/{shareToken}/nodes - Duyệt thư mục con kèm X-User-Id xác thực")
    void testGetChildNodes_AuthenticatedUser_Success() throws Exception {
        UUID userId = UUID.randomUUID();
        mockAuthUser = FsUser.builder().id(userId).storagePrefix("users/bob").build();

        PagedResponse<NodeResponse> response = PagedResponse.<NodeResponse>builder()
                .content(List.of(
                        NodeResponse.builder().id(9L).name("file1.pdf").isFolder(false).build(),
                        NodeResponse.builder().id(10L).name("subfolder").isFolder(true).build()
                ))
                .page(0)
                .size(20)
                .totalElements(2L)
                .totalPages(1)
                .last(true)
                .build();

        when(fsPublicShareService.getChildNodes(eq(shareToken), eq(userId), isNull(), isNull(), isNull(), isNull(), eq(0), eq(20), any()))
                .thenReturn(response);

        mockMvc.perform(get("/storage-service/shares/{shareToken}/nodes", shareToken)
                        .header("X-User-Id", userId.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.total_elements").value(2))
                .andExpect(jsonPath("$.data.content[0].id").value(9))
                .andExpect(jsonPath("$.data.content[1].id").value(10));
    }

    @Test
    @DisplayName("GET /storage-service/shares/{shareToken}/nodes - Duyệt thư mục con kèm đầy đủ query params")
    void testGetChildNodes_WithQueryParams_Success() throws Exception {
        PagedResponse<NodeResponse> response = PagedResponse.<NodeResponse>builder()
                .content(List.of(
                        NodeResponse.builder().id(11L).name("filtered-doc.pdf").isFolder(false).mimeType("application/pdf").build()
                ))
                .page(1)
                .size(10)
                .totalElements(1L)
                .totalPages(1)
                .last(true)
                .build();

        when(fsPublicShareService.getChildNodes(eq(shareToken), isNull(), eq("10"), eq("FILE"), eq("filtered"), eq("application/pdf"), eq(1), eq(10), any()))
                .thenReturn(response);

        mockMvc.perform(get("/storage-service/shares/{shareToken}/nodes", shareToken)
                        .param("parent_id", "10")
                        .param("node_type", "FILE")
                        .param("name", "filtered")
                        .param("mime_type", "application/pdf")
                        .param("page", "1")
                        .param("size", "10")
                        .param("sort", "name,desc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.content[0].name").value("filtered-doc.pdf"));
    }

    @Test
    @DisplayName("GET /storage-service/shares/{shareToken}/nodes - Không có quyền trả về 403")
    void testGetChildNodes_AccessDenied_Returns403() throws Exception {
        when(fsPublicShareService.getChildNodes(eq(shareToken), isNull(), eq("99"), isNull(), isNull(), isNull(), eq(0), eq(20), any()))
                .thenThrow(new AccessDeniedException("Thư mục yêu cầu không thuộc phạm vi thư mục được chia sẻ"));

        mockMvc.perform(get("/storage-service/shares/{shareToken}/nodes", shareToken)
                        .param("parent_id", "99"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(403));
    }

    @Test
    @DisplayName("GET /storage-service/shares/{shareToken}/nodes - Node chia sẻ là file ném 400")
    void testGetChildNodes_SharedNodeIsFile_Returns400() throws Exception {
        when(fsPublicShareService.getChildNodes(eq(shareToken), any(), any(), any(), any(), any(), anyInt(), anyInt(), any()))
                .thenThrow(new BadRequestException("Đối tượng được chia sẻ là một tệp tin, không phải thư mục"));

        mockMvc.perform(get("/storage-service/shares/{shareToken}/nodes", shareToken))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400));
    }

    @Test
    @DisplayName("POST /storage-service/shares/{shareToken}/download - Tải file thành công")
    void testDownloadFile() throws Exception {
        PublicDownloadRequest request = PublicDownloadRequest.builder()
                .nodeId(8L)
                .build();

        PresignedDownloadResponse response = PresignedDownloadResponse.builder()
                .nodeId(8L)
                .fileName("hop-dong-lao-dong.pdf")
                .downloadUrl("http://localhost:9000/download/url")
                .expiresInSeconds(900)
                .build();

        when(fsPublicShareService.downloadFile(eq(shareToken), isNull(), any(PublicDownloadRequest.class)))
                .thenReturn(response);

        mockMvc.perform(post("/storage-service/shares/{shareToken}/download", shareToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.node_id").value(8))
                .andExpect(jsonPath("$.data.file_name").value("hop-dong-lao-dong.pdf"))
                .andExpect(jsonPath("$.data.download_url").value("http://localhost:9000/download/url"))
                .andExpect(jsonPath("$.data.expires_in_seconds").value(900));
    }

    @Test
    @DisplayName("POST /storage-service/shares/{shareToken}/nodes/folders - Tạo folder con thành công khi có quyền EDIT")
    void testCreateFolder_Success() throws Exception {
        CreateFolderRequest request = CreateFolderRequest.builder()
                .name("Thu-muc-moi")
                .parentId("5")
                .build();

        NodeResponse response = NodeResponse.builder()
                .id(15L)
                .name("Thu-muc-moi")
                .parentId(5L)
                .isFolder(true)
                .build();

        when(fsPublicShareService.createFolder(eq(shareToken), isNull(), any(CreateFolderRequest.class)))
                .thenReturn(response);

        mockMvc.perform(post("/storage-service/shares/{shareToken}/nodes/folders", shareToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.code").value(201))
                .andExpect(jsonPath("$.message").value("Tạo thư mục thành công"))
                .andExpect(jsonPath("$.data.id").value(15))
                .andExpect(jsonPath("$.data.name").value("Thu-muc-moi"));
    }

    @Test
    @DisplayName("POST /storage-service/shares/{shareToken}/nodes/folders - Trả về 403 Forbidden nếu link chỉ có quyền VIEW")
    void testCreateFolder_ForbiddenWhenViewOnly() throws Exception {
        CreateFolderRequest request = CreateFolderRequest.builder()
                .name("Thu-muc-moi")
                .parentId("5")
                .build();

        when(fsPublicShareService.createFolder(eq(shareToken), isNull(), any(CreateFolderRequest.class)))
                .thenThrow(new AccessDeniedException("PERMISSION_DENIED: Link chia sẻ chỉ có quyền xem (VIEW)"));

        mockMvc.perform(post("/storage-service/shares/{shareToken}/nodes/folders", shareToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value(403));
    }

    @Test
    @DisplayName("POST /storage-service/shares/{shareToken}/files/upload-urls - Xin URL upload thành công khi có quyền EDIT")
    void testGetUploadUrls_Success() throws Exception {
        UploadUrlRequest request = UploadUrlRequest.builder()
                .files(List.of(
                        FileUploadItemRequest.builder()
                                .name("file.txt")
                                .size(100L)
                                .hash("abc123hash")
                                .parentId("5")
                                .build()
                ))
                .build();

        UploadUrlsResponse response = UploadUrlsResponse.builder()
                .presignedUrls(List.of(
                        PresignedUrlResponse.builder()
                                .nodeId("20")
                                .url("http://minio/upload/put")
                                .instantUploaded(false)
                                .expiresAt(Instant.now().plusSeconds(900))
                                .build()
                ))
                .build();

        when(fsPublicShareService.getUploadUrls(eq(shareToken), isNull(), any(UploadUrlRequest.class)))
                .thenReturn(response);

        mockMvc.perform(post("/storage-service/shares/{shareToken}/files/upload-urls", shareToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.presigned_urls[0].node_id").value("20"));
    }

    @Test
    @DisplayName("POST /storage-service/shares/{shareToken}/files/upload-urls - Trả về 403 Forbidden nếu link chỉ có quyền VIEW")
    void testGetUploadUrls_ForbiddenWhenViewOnly() throws Exception {
        UploadUrlRequest request = UploadUrlRequest.builder()
                .files(List.of(
                        FileUploadItemRequest.builder()
                                .name("file.txt")
                                .size(100L)
                                .hash("abc123hash")
                                .parentId("5")
                                .build()
                ))
                .build();

        when(fsPublicShareService.getUploadUrls(eq(shareToken), isNull(), any(UploadUrlRequest.class)))
                .thenThrow(new AccessDeniedException("PERMISSION_DENIED: Link chia sẻ chỉ có quyền xem (VIEW)"));

        mockMvc.perform(post("/storage-service/shares/{shareToken}/files/upload-urls", shareToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value(403));
    }

    @Test
    @DisplayName("GET /storage-service/shares/{shareToken}/download-folder - Stream thư mục ZIP")
    void testDownloadPublicFolderZip_Success() throws Exception {
        PublicZipDownloadScope scope = new PublicZipDownloadScope(null, List.of(), null, shareToken);
        ZipDownloadPlan plan = new ZipDownloadPlan("public-folder.zip", List.of(), 1, 4L, 0, "public:" + shareToken);

        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos, StandardCharsets.UTF_8)) {
            zos.putNextEntry(new ZipEntry("public-folder/doc.txt"));
            zos.write("test".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        byte[] bytes = baos.toByteArray();
        StreamingResponseBody body = os -> {
            os.write(bytes);
            os.flush();
        };

        when(fsPublicShareService.resolvePublicDownloadFolder(shareToken, null, 5L)).thenReturn(scope);
        when(folderDownloadService.preparePublicZipDownload(scope)).thenReturn(plan);
        when(folderDownloadService.createZipResponse(plan)).thenReturn(
                org.springframework.http.ResponseEntity.ok()
                        .contentType(MediaType.parseMediaType("application/zip"))
                        .header("X-Zip-File-Count", "1")
                        .body(body)
        );

        MvcResult asyncResult = mockMvc.perform(get("/storage-service/shares/{shareToken}/download-folder", shareToken)
                        .param("node_id", "5"))
                .andExpect(request().asyncStarted())
                .andReturn();

        mockMvc.perform(asyncDispatch(asyncResult))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Zip-File-Count", "1"))
                .andExpect(content().contentType("application/zip"));
    }

    @Test
    @DisplayName("POST /storage-service/shares/{shareToken}/download-zip - Trả về 413 và 429 khi vượt giới hạn")
    void testDownloadPublicZip_LimitsAndConcurrency() throws Exception {
        PublicDownloadZipRequest request = PublicDownloadZipRequest.builder()
                .nodeIds(List.of("10", "11"))
                .archiveName("selected")
                .build();

        PublicZipDownloadScope scope = new PublicZipDownloadScope(null, List.of(), "selected", shareToken);
        when(fsPublicShareService.resolvePublicDownloadZip(eq(shareToken), isNull(), any(PublicDownloadZipRequest.class)))
                .thenReturn(scope);
        when(folderDownloadService.preparePublicZipDownload(scope))
                .thenThrow(new ZipDownloadLimitExceededException("Vượt giới hạn 1000 tệp"));

        mockMvc.perform(post("/storage-service/shares/{shareToken}/download-zip", shareToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().is(413))
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value(413));

        doReturn(new ZipDownloadPlan("selected.zip", List.of(), 1, 10L, 0, "public:" + shareToken))
                .when(folderDownloadService).preparePublicZipDownload(scope);
        when(folderDownloadService.createZipResponse(any(ZipDownloadPlan.class)))
                .thenThrow(new TooManyConcurrentDownloadsException("Vượt quá số luồng tải đồng thời"));

        mockMvc.perform(post("/storage-service/shares/{shareToken}/download-zip", shareToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value(429));
    }
}
