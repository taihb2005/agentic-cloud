package vn.edu.hust.kat.storageservice.controller;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import vn.edu.hust.kat.common.api.exception.ResourceNotFoundException;
import vn.edu.hust.kat.storageservice.dto.internal.ZipDownloadPlan;
import vn.edu.hust.kat.storageservice.dto.request.DownloadZipRequest;
import vn.edu.hust.kat.storageservice.entity.FsUser;
import vn.edu.hust.kat.storageservice.exception.DownloadExceptionHandler;
import vn.edu.hust.kat.storageservice.exception.TooManyConcurrentDownloadsException;
import vn.edu.hust.kat.storageservice.exception.ZipDownloadLimitExceededException;
import vn.edu.hust.kat.storageservice.service.FolderDownloadService;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@ExtendWith(MockitoExtension.class)
class FolderDownloadControllerTest {

    private MockMvc mockMvc;

    @Mock
    private FolderDownloadService folderDownloadService;

    @InjectMocks
    private FolderDownloadController folderDownloadController;

    private UUID userId;

    @BeforeEach
    void setUp() {
        userId = UUID.randomUUID();
        FsUser mockAuthUser = FsUser.builder().id(userId).storagePrefix("users/alice").build();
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

        mockMvc = MockMvcBuilders.standaloneSetup(folderDownloadController)
                .setCustomArgumentResolvers(authUserResolver)
                .setControllerAdvice(new DownloadExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET /storage-service/nodes/folders/{id}/download - Stream tệp ZIP hợp lệ cùng headers")
    void testDownloadFolder_Success() throws Exception {
        ZipDownloadPlan plan = new ZipDownloadPlan("Projects.zip", List.of(), 1, 5L, 0, userId.toString());
        ResponseEntity<StreamingResponseBody> zipResp = buildZipResponse("Projects.zip", "Projects/hello.txt", "hello", 1, 5L, 0);

        when(folderDownloadService.prepareSingleFolderDownload(userId, "10")).thenReturn(plan);
        when(folderDownloadService.createZipResponse(plan)).thenReturn(zipResp);

        MvcResult asyncResult = mockMvc.perform(get("/storage-service/nodes/folders/{id}/download", "10")
                        .header("X-User-Id", userId.toString()))
                .andExpect(request().asyncStarted())
                .andReturn();

        MvcResult completed = mockMvc.perform(asyncDispatch(asyncResult))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Zip-File-Count", "1"))
                .andExpect(header().string("X-Zip-Total-Bytes", "5"))
                .andReturn();

        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(completed.getResponse().getContentAsByteArray()), StandardCharsets.UTF_8)) {
            ZipEntry entry = zis.getNextEntry();
            assertNotNull(entry);
            assertEquals("Projects/hello.txt", entry.getName());
            assertEquals("hello", new String(zis.readAllBytes(), StandardCharsets.UTF_8));
        }
    }

    @Test
    @DisplayName("POST /storage-service/files/download-zip - Tải ZIP nhiều mục thành công")
    void testDownloadMultiZip_Success() throws Exception {
        ZipDownloadPlan plan = new ZipDownloadPlan("bundle.zip", List.of(), 2, 12L, 0, userId.toString());
        ResponseEntity<StreamingResponseBody> zipResp = buildZipResponse("bundle.zip", "a.txt", "abc", 2, 12L, 0);

        when(folderDownloadService.prepareMultiNodesZipDownload(eq(userId), any(DownloadZipRequest.class)))
                .thenReturn(plan);
        when(folderDownloadService.createZipResponse(plan)).thenReturn(zipResp);

        MvcResult asyncResult = mockMvc.perform(post("/storage-service/files/download-zip")
                        .header("X-User-Id", userId.toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"node_ids": ["1", "2"], "archive_name": "bundle"}
                                """))
                .andExpect(request().asyncStarted())
                .andReturn();

        mockMvc.perform(asyncDispatch(asyncResult))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Zip-File-Count", "2"))
                .andExpect(content().contentType("application/zip"));
    }

    @Test
    @DisplayName("Error Responses - Trả HTTP status thực tế dạng JSON cho lỗi 400/403/404/413/429")
    void testRealHttpErrorStatusResponses() throws Exception {
        mockMvc.perform(post("/storage-service/files/download-zip")
                        .header("X-User-Id", userId.toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"node_ids": []}
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value(400));

        when(folderDownloadService.prepareSingleFolderDownload(userId, "10"))
                .thenThrow(new AccessDeniedException("Không có quyền truy cập"));
        mockMvc.perform(get("/storage-service/nodes/folders/{id}/download", "10")
                        .header("X-User-Id", userId.toString()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value(403));

        when(folderDownloadService.prepareSingleFolderDownload(userId, "11"))
                .thenThrow(new ResourceNotFoundException("Không tìm thấy"));
        mockMvc.perform(get("/storage-service/nodes/folders/{id}/download", "11")
                        .header("X-User-Id", userId.toString()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(404));

        when(folderDownloadService.prepareSingleFolderDownload(userId, "12"))
                .thenThrow(new ZipDownloadLimitExceededException("Vượt giới hạn 500 MB"));
        mockMvc.perform(get("/storage-service/nodes/folders/{id}/download", "12")
                        .header("X-User-Id", userId.toString()))
                .andExpect(status().is(413))
                .andExpect(jsonPath("$.code").value(413));

        when(folderDownloadService.prepareSingleFolderDownload(userId, "13"))
                .thenThrow(new TooManyConcurrentDownloadsException("Quá nhiều lượt tải"));
        mockMvc.perform(get("/storage-service/nodes/folders/{id}/download", "13")
                        .header("X-User-Id", userId.toString()))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value(429));
    }

    private ResponseEntity<StreamingResponseBody> buildZipResponse(
            String archiveName,
            String entryName,
            String content,
            int fileCount,
            long totalBytes,
            int skipped
    ) throws Exception {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos, StandardCharsets.UTF_8)) {
            zos.putNextEntry(new ZipEntry(entryName));
            zos.write(content.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        byte[] bytes = baos.toByteArray();
        StreamingResponseBody body = os -> {
            os.write(bytes);
            os.flush();
        };

        ResponseEntity.BodyBuilder builder = ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("application/zip"))
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + archiveName + "\"")
                .header("X-Zip-File-Count", String.valueOf(fileCount))
                .header("X-Zip-Total-Bytes", String.valueOf(totalBytes));
        if (skipped > 0) {
            builder.header("X-Zip-Skipped-Count", String.valueOf(skipped));
        }
        return builder.body(body);
    }
}
