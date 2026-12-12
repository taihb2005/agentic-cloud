package vn.edu.hust.kat.storageservice.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.storageservice.dto.response.NodeResponse;
import vn.edu.hust.kat.storageservice.exception.GlobalExceptionHandler;
import vn.edu.hust.kat.storageservice.service.FsNodeFolderService;

import java.util.HashSet;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class RegionI18nApiResponseTest {

    private MockMvc mockMvc;

    @Mock
    private FsNodeFolderService fsNodeFolderService;

    @InjectMocks
    private FsNodeFolderController fsNodeFolderController;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(fsNodeFolderController)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void createFolder_VietnamRegionHeaderReturnsVietnameseAndPreservesSchema() throws Exception {
        when(fsNodeFolderService.createFolder(any(), any(), any()))
                .thenReturn(NodeResponse.builder().id(10L).name("Reports").build());

        MvcResult result = mockMvc.perform(post("/storage-service/nodes/folders")
                        .header("CF-IPCountry", "VN")
                        .header("Accept-Language", "en-US")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"parent_id\":\"root\",\"name\":\"Reports\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.message").value("Tạo thư mục thành công"))
                .andReturn();

        JsonNode root = objectMapper.readTree(result.getResponse().getContentAsString());
        assertEquals(Set.of("success", "message", "code", "data", "timestamp"), fieldNames(root));
        assertFalse(root.has("messageCode"));
        assertFalse(root.has("errorCode"));
    }

    @Test
    void createFolder_OutsideVietnamReturnsEnglishAndPreservesSchema() throws Exception {
        when(fsNodeFolderService.createFolder(any(), any(), any()))
                .thenReturn(NodeResponse.builder().id(10L).name("Reports").build());

        mockMvc.perform(post("/storage-service/nodes/folders")
                        .header("CF-IPCountry", "US")
                        .header("Accept-Language", "vi-VN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"parent_id\":\"root\",\"name\":\"Reports\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.message").value("Folder created successfully"));

        mockMvc.perform(post("/storage-service/nodes/folders")
                        .header("X-Timezone", "America/New_York")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"parent_id\":\"root\",\"name\":\"Reports\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Folder created successfully"));

        mockMvc.perform(post("/storage-service/nodes/folders?lang=en")
                        .header("CF-IPCountry", "VN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"parent_id\":\"root\",\"name\":\"Reports\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Folder created successfully"));
    }

    @Test
    void errorResponse_LocalizesByRegionWithoutChangingSchema() throws Exception {
        when(fsNodeFolderService.createFolder(any(), any(), any()))
                .thenThrow(new BadRequestException("storage.error.invalid_user_id"));

        MvcResult result = mockMvc.perform(post("/storage-service/nodes/folders")
                        .header("CF-IPCountry", "US")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"parent_id\":\"root\",\"name\":\"Reports\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error").value("Invalid User ID"))
                .andReturn();

        JsonNode root = objectMapper.readTree(result.getResponse().getContentAsString());
        assertEquals(Set.of("success", "code", "data", "error", "timestamp"), fieldNames(root));
        assertFalse(root.has("messageCode"));
        assertFalse(root.has("errorCode"));
    }

    private Set<String> fieldNames(JsonNode node) {
        Set<String> names = new HashSet<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }
}
