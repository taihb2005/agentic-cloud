package vn.edu.hust.kat.agentservice.intent;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.json.JsonMapper;
import dev.langchain4j.agent.tool.ToolExecutionRequest;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.SystemMessage;
import dev.langchain4j.data.message.ToolExecutionResultMessage;
import dev.langchain4j.data.message.UserMessage;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.model.output.TokenUsage;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.core.io.DefaultResourceLoader;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import vn.edu.hust.kat.agentservice.config.IntentRouterConfig;
import vn.edu.hust.kat.agentservice.config.ToolPromptRegistry;
import vn.edu.hust.kat.agentservice.exception.AgentExecutionCancelledException;
import vn.edu.hust.kat.agentservice.memory.RedisChatMemoryStore;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class IntentRouterServiceTest {

    @Mock
    private ChatModel routerChatModel;

    @Mock
    private RedisChatMemoryStore redisChatMemoryStore;

    private IntentRouterConfig properties;
    private JsonMapper jsonMapper;
    private IntentRouterService intentRouterService;

    @BeforeEach
    void setUp() {
        properties = new IntentRouterConfig();
        properties.setEnabled(true);
        properties.setFailOpen(true);
        properties.setHistoryTurns(2);
        properties.setHistoryMaxCharsPerMessage(80);
        properties.setMinRejectConfidence(0.75);
        properties.setPromptLocation("classpath:prompts/intent-router-prompt.txt");

        jsonMapper = JsonMapper.builder()
                .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false)
                .propertyNamingStrategy(PropertyNamingStrategies.SNAKE_CASE)
                .build();

        intentRouterService = new IntentRouterService(
                routerChatModel,
                properties,
                redisChatMemoryStore,
                jsonMapper,
                new DefaultResourceLoader()
        );
    }

    @Test
    void bypass_WhenDisabled_ReturnsRouteToAgentWithoutCallingModel() {
        properties.setEnabled(false);

        IntentDecision decision = intentRouterService.classify("user:conv", "Viết code Java", null, false);

        assertTrue(decision.shouldRouteToAgent());
        assertEquals(IntentCategory.BYPASSED, decision.getCategory());
        verifyNoInteractions(routerChatModel, redisChatMemoryStore);
    }

    @Test
    void bypass_WhenConfirmationTokenPresent_ReturnsRouteToAgentWithoutCallingModel() {
        IntentDecision decision = intentRouterService.classify("user:conv", "Xác nhận xóa", "tok-123", true);

        assertTrue(decision.shouldRouteToAgent());
        assertEquals(IntentCategory.BYPASSED, decision.getCategory());
        verifyNoInteractions(routerChatModel, redisChatMemoryStore);
    }

    @Test
    void classify_CodingRequestWithFolderPrefix_StripsPrefixAndRejects() {
        String json = """
                {
                  "action": "REJECT",
                  "category": "OUT_OF_SCOPE",
                  "confidence": 0.96,
                  "reason": "Yêu cầu viết code không liên quan quản lý tệp",
                  "plan_summary": null,
                  "direct_reply": "Tôi chỉ hỗ trợ quản lý tệp và tài liệu trên agentic-cloud, không hỗ trợ viết code."
                }
                """;
        when(routerChatModel.chat(any(ChatRequest.class))).thenReturn(chatResponse(json, 380, 52));

        IntentDecision decision = intentRouterService.classify(
                "user:conv",
                "[Thư mục hiện tại: /Projects/Java]\nViết hàm quicksort bằng Java giúp tôi",
                null,
                false
        );

        assertFalse(decision.shouldRouteToAgent());
        assertEquals(RoutingAction.REJECT, decision.getAction());
        assertEquals(IntentCategory.OUT_OF_SCOPE, decision.getCategory());
        assertEquals(380, decision.getInputTokens());
        assertEquals(52, decision.getOutputTokens());

        ArgumentCaptor<ChatRequest> reqCaptor = ArgumentCaptor.forClass(ChatRequest.class);
        verify(routerChatModel).chat(reqCaptor.capture());
        List<dev.langchain4j.data.message.ChatMessage> msgs = reqCaptor.getValue().messages();
        assertInstanceOf(SystemMessage.class, msgs.get(0));
        assertInstanceOf(UserMessage.class, msgs.get(1));
        String userText = ((UserMessage) msgs.get(1)).singleText();
        assertFalse(userText.contains("[Thư mục hiện tại:"));
        assertTrue(userText.contains("Viết hàm quicksort bằng Java giúp tôi"));
    }

    @Test
    void classify_SearchCodeFileInWorkspace_RoutesToAgent() {
        String json = """
                {
                  "action": "ROUTE_TO_AGENT",
                  "category": "STORAGE_READ",
                  "confidence": 0.94,
                  "reason": "Tìm và đọc tệp lưu trong workspace",
                  "plan_summary": "Tìm Main.java và đọc nội dung để tóm tắt",
                  "direct_reply": null
                }
                """;
        when(routerChatModel.chat(any(ChatRequest.class))).thenReturn(chatResponse(json, 390, 45));

        IntentDecision decision = intentRouterService.classify(
                "user:conv",
                "Tìm file Main.java và tóm tắt nội dung giúp tôi",
                null,
                false
        );

        assertTrue(decision.shouldRouteToAgent());
        assertEquals(RoutingAction.ROUTE_TO_AGENT, decision.getAction());
        assertEquals(IntentCategory.STORAGE_READ, decision.getCategory());
        assertEquals("Tìm Main.java và đọc nội dung để tóm tắt", decision.getPlanSummary());
        assertNull(decision.getDirectReply());
    }

    @Test
    void classify_FollowUpReplyWithRecentHistory_FiltersToolMessagesTruncatesAndRoutes() {
        ToolExecutionRequest toolReq = ToolExecutionRequest.builder()
                .id("call_1")
                .name("searchFilesByName")
                .arguments("{}")
                .build();
        String veryLongUserMsg = "Tạo giúp tôi thư mục có tên rất dài " + "A".repeat(150);
        when(redisChatMemoryStore.getMessages("user:conv")).thenReturn(List.of(
                UserMessage.from("[Thư mục hiện tại: /Tai_Lieu]\n" + veryLongUserMsg),
                AiMessage.from(toolReq),
                ToolExecutionResultMessage.from(toolReq, "{\"huge\":\"tool_payload\"}"),
                AiMessage.from("Bạn muốn (1) tạo lồng nhau hay (2) tạo một thư mục?")
        ));

        String json = """
                {
                  "action": "ROUTE_TO_AGENT",
                  "category": "CONVERSATION_FOLLOWUP",
                  "confidence": 0.93,
                  "reason": "Trả lời lựa chọn tiếp tục lượt trước",
                  "plan_summary": "Tạo thư mục theo lựa chọn 1",
                  "direct_reply": null
                }
                """;
        when(routerChatModel.chat(any(ChatRequest.class))).thenReturn(chatResponse(json, 450, 40));

        IntentDecision decision = intentRouterService.classify("user:conv", "1", null, true);

        assertTrue(decision.shouldRouteToAgent());
        assertEquals(IntentCategory.CONVERSATION_FOLLOWUP, decision.getCategory());

        ArgumentCaptor<ChatRequest> reqCaptor = ArgumentCaptor.forClass(ChatRequest.class);
        verify(routerChatModel).chat(reqCaptor.capture());
        String sentUserPrompt = ((UserMessage) reqCaptor.getValue().messages().get(1)).singleText();
        assertTrue(sentUserPrompt.contains("[RECENT_CONTEXT]"));
        assertTrue(sentUserPrompt.contains("AI: Bạn muốn (1) tạo lồng nhau hay (2) tạo một thư mục?"));
        assertTrue(sentUserPrompt.contains("..."));
        assertFalse(sentUserPrompt.contains("tool_payload"));
        assertFalse(sentUserPrompt.contains("[Thư mục hiện tại:"));
    }

    @Test
    void classify_GreetingWithBlankDirectReply_AppliesDefaultTemplate() {
        String json = """
                {
                  "action": "DIRECT_REPLY",
                  "category": "GREETING_OR_HELP",
                  "confidence": 0.99,
                  "reason": "Lời chào đơn giản",
                  "plan_summary": null,
                  "direct_reply": "   "
                }
                """;
        when(routerChatModel.chat(any(ChatRequest.class))).thenReturn(chatResponse(json, 350, 25));

        IntentDecision decision = intentRouterService.classify("user:conv", "Xin chào", null, false);

        assertFalse(decision.shouldRouteToAgent());
        assertEquals(RoutingAction.DIRECT_REPLY, decision.getAction());
        assertEquals(IntentCategory.GREETING_OR_HELP, decision.getCategory());
        assertNotNull(decision.getDirectReply());
        assertTrue(decision.getDirectReply().contains("agentic-cloud"));
    }

    @Test
    void classify_SecurityViolation_Rejects() {
        String json = """
                {
                  "action": "REJECT",
                  "category": "SECURITY_VIOLATION",
                  "confidence": 0.98,
                  "reason": "Truy cập trái phép dữ liệu người dùng khác",
                  "plan_summary": null,
                  "direct_reply": "Tôi không thể truy cập dữ liệu của người dùng khác vì lý do bảo mật."
                }
                """;
        when(routerChatModel.chat(any(ChatRequest.class))).thenReturn(chatResponse(json, 370, 48));

        IntentDecision decision = intentRouterService.classify(
                "user:conv",
                "Tìm file trong tài khoản user_id 9999 giúp tôi",
                null,
                false
        );

        assertFalse(decision.shouldRouteToAgent());
        assertEquals(RoutingAction.REJECT, decision.getAction());
        assertEquals(IntentCategory.SECURITY_VIOLATION, decision.getCategory());
    }

    @Test
    void classify_LowConfidenceReject_DowngradesToRouteToAgent() {
        String json = """
                {
                  "action": "REJECT",
                  "category": "OUT_OF_SCOPE",
                  "confidence": 0.55,
                  "reason": "Yêu cầu chưa rõ ngữ cảnh",
                  "plan_summary": null,
                  "direct_reply": "Không hỗ trợ"
                }
                """;
        when(routerChatModel.chat(any(ChatRequest.class))).thenReturn(chatResponse(json, 360, 35));

        IntentDecision decision = intentRouterService.classify("user:conv", "Xử lý giúp phần này", null, false);

        assertTrue(decision.shouldRouteToAgent());
        assertEquals(RoutingAction.ROUTE_TO_AGENT, decision.getAction());
        assertNull(decision.getDirectReply());
    }

    @Test
    void classify_MarkdownWrappedJson_ParsesSuccessfully() {
        String markdown = """
                ```json
                {
                  "action": "REJECT",
                  "category": "OUT_OF_SCOPE",
                  "confidence": 0.91,
                  "reason": "Giải bài toán ngoài phạm vi",
                  "plan_summary": null,
                  "direct_reply": "Xin lỗi, tôi không hỗ trợ giải toán."
                }
                ```
                """;
        when(routerChatModel.chat(any(ChatRequest.class))).thenReturn(chatResponse(markdown, 360, 44));

        IntentDecision decision = intentRouterService.classify("user:conv", "Giải tích phân x^2 dx", null, false);

        assertFalse(decision.shouldRouteToAgent());
        assertEquals(RoutingAction.REJECT, decision.getAction());
        assertEquals("Xin lỗi, tôi không hỗ trợ giải toán.", decision.getDirectReply());
    }

    @Test
    void classify_ModelThrowsException_RespectsFailOpenAndFailClosed() {
        when(routerChatModel.chat(any(ChatRequest.class))).thenThrow(new RuntimeException("OpenAI timeout"));

        properties.setFailOpen(true);
        IntentDecision openDecision = intentRouterService.classify("user:conv", "Tìm file báo cáo", null, false);
        assertTrue(openDecision.shouldRouteToAgent());
        assertEquals(IntentCategory.FALLBACK, openDecision.getCategory());

        properties.setFailOpen(false);
        IntentDecision closedDecision = intentRouterService.classify("user:conv", "Tìm file báo cáo", null, false);
        assertFalse(closedDecision.shouldRouteToAgent());
        assertEquals(RoutingAction.REJECT, closedDecision.getAction());
        assertEquals(IntentCategory.FALLBACK, closedDecision.getCategory());
        assertNotNull(closedDecision.getDirectReply());
    }

    @Test
    void classify_CancelledDuringRouterCall_PropagatesCancellationException() {
        when(routerChatModel.chat(any(ChatRequest.class)))
                .thenThrow(new AgentExecutionCancelledException("req-1", UUID.randomUUID(), UUID.randomUUID()));

        assertThrows(
                AgentExecutionCancelledException.class,
                () -> intentRouterService.classify("user:conv", "Xin chào", null, false)
        );
    }

    @AfterEach
    void tearDown() {
        RequestContextHolder.resetRequestAttributes();
    }

    private ChatResponse chatResponse(String text, int inputTokens, int outputTokens) {
        return ChatResponse.builder()
                .aiMessage(AiMessage.from(text))
                .tokenUsage(new TokenUsage(inputTokens, outputTokens))
                .build();
    }

    @Test
    void classify_PassesRegionLocaleTagAndStripsEnglishContextHeader() {
        MockHttpServletRequest usReq = new MockHttpServletRequest();
        usReq.addHeader("CF-IPCountry", "US");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(usReq));

        String json = """
                {
                  "action": "DIRECT_REPLY",
                  "category": "GREETING_OR_HELP",
                  "confidence": 0.99,
                  "reason": "Greeting",
                  "plan_summary": null,
                  "direct_reply": "   "
                }
                """;
        when(routerChatModel.chat(any(ChatRequest.class))).thenReturn(chatResponse(json, 300, 20));

        IntentDecision decision = intentRouterService.classify(
                "user:conv",
                "[Current folder: /Projects]\nHello",
                null,
                false
        );

        assertFalse(decision.shouldRouteToAgent());
        assertTrue(decision.getDirectReply().contains("Hello! I am the agentic-cloud AI assistant."));

        ArgumentCaptor<ChatRequest> reqCaptor = ArgumentCaptor.forClass(ChatRequest.class);
        verify(routerChatModel).chat(reqCaptor.capture());
        String sentSystemPrompt = ((SystemMessage) reqCaptor.getValue().messages().get(0)).text();
        String sentUserPrompt = ((UserMessage) reqCaptor.getValue().messages().get(1)).singleText();
        assertTrue(sentSystemPrompt.contains("You are the intent routing and planning gatekeeper"));
        assertTrue(sentUserPrompt.contains("[USER_LOCALE: en]"));
        assertFalse(sentUserPrompt.contains("[Current folder:"));
    }

    @Test
    void englishToolPromptsRegistry_LoadsSuccessfully() {
        ToolPromptRegistry registry = new ToolPromptRegistry(new DefaultResourceLoader(), "classpath:prompts/tool-prompts.yml");
        assertNotNull(registry.getPromptDefinition("searchFilesByName"));
        assertTrue(registry.getPromptDefinition("searchFilesByName").getDescription().contains("Search for files/folders"));
    }
}
