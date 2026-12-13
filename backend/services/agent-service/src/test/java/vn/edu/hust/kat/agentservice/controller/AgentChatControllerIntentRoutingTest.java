package vn.edu.hust.kat.agentservice.controller;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.ResponseEntity;
import vn.edu.hust.kat.agentservice.context.ChatTurnContext;
import vn.edu.hust.kat.agentservice.context.UserContextManager;
import vn.edu.hust.kat.agentservice.core.CloudAgent;
import vn.edu.hust.kat.agentservice.dto.ChatRequest;
import vn.edu.hust.kat.agentservice.dto.ChatResponse;
import vn.edu.hust.kat.agentservice.intent.IntentCategory;
import vn.edu.hust.kat.agentservice.intent.IntentDecision;
import vn.edu.hust.kat.agentservice.intent.IntentRouterService;
import vn.edu.hust.kat.agentservice.intent.RoutingAction;
import vn.edu.hust.kat.agentservice.security.UserPrincipal;
import vn.edu.hust.kat.agentservice.service.ActionConfirmationService;
import vn.edu.hust.kat.agentservice.service.AgentExecutionRegistry;
import vn.edu.hust.kat.agentservice.service.ChatConversationService;
import vn.edu.hust.kat.agentservice.service.UndoService;
import vn.edu.hust.kat.common.api.response.ApiResponse;

import java.util.Collections;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AgentChatControllerIntentRoutingTest {

    @Mock
    private CloudAgent cloudAgent;

    @Mock
    private ActionConfirmationService actionConfirmationService;

    @Mock
    private ChatConversationService chatConversationService;

    @Mock
    private AgentExecutionRegistry agentExecutionRegistry;

    @Mock
    private UndoService undoService;

    @Mock
    private IntentRouterService intentRouterService;

    private UserContextManager userContextManager;
    private AgentChatController controller;
    private UserPrincipal principal;
    private UUID userId;
    private UUID convId;
    private UUID turnId;

    @BeforeEach
    void setUp() {
        userContextManager = new UserContextManager();
        controller = new AgentChatController(
                cloudAgent,
                userContextManager,
                actionConfirmationService,
                chatConversationService,
                agentExecutionRegistry,
                undoService,
                intentRouterService
        );
        userId = UUID.randomUUID();
        convId = UUID.randomUUID();
        turnId = UUID.randomUUID();
        principal = new UserPrincipal(userId, Collections.emptyList());

        when(chatConversationService.startTurn(eq(userId), any(), anyString()))
                .thenReturn(ChatTurnContext.builder()
                        .userId(userId)
                        .conversationId(convId)
                        .turnId(turnId)
                        .turnNumber(1)
                        .build());
    }

    @AfterEach
    void tearDown() {
        userContextManager.clearCurrentTurnContext();
        userContextManager.clearCurrentConfirmationToken();
    }

    @Test
    void chat_WhenRouterRejectsOutOfScope_ShortCircuitsWithoutCallingCloudAgent() {
        String rejectMsg = "Xin lỗi, tôi chỉ hỗ trợ quản lý tệp trên agentic-cloud, không hỗ trợ viết code.";
        when(intentRouterService.classify(anyString(), eq("Viết code Python sort"), isNull(), eq(false)))
                .thenReturn(IntentDecision.builder()
                        .action(RoutingAction.REJECT)
                        .category(IntentCategory.OUT_OF_SCOPE)
                        .confidence(0.97)
                        .directReply(rejectMsg)
                        .build());

        ChatRequest request = ChatRequest.builder()
                .message("Viết code Python sort")
                .requestId("req-reject")
                .build();

        ResponseEntity<ApiResponse<ChatResponse>> responseEntity = controller.chat(principal, request);

        assertNotNull(responseEntity.getBody());
        ChatResponse body = responseEntity.getBody().getData();
        assertNotNull(body);
        assertEquals(rejectMsg, body.getReply());
        assertEquals("OUT_OF_SCOPE", body.getIntentCategory());
        assertEquals(Boolean.FALSE, body.getRoutedToAgent());
        assertEquals(Boolean.FALSE, body.getCancelled());

        verifyNoInteractions(cloudAgent);
        verify(chatConversationService).recordDirectReplyTurn(any(ChatTurnContext.class), eq("Viết code Python sort"), eq(rejectMsg), eq(false));
        verify(chatConversationService, never()).completeTurn(any(), any(), any());
    }

    @Test
    void chat_WhenRouterReturnsDirectReply_ShortCircuitsWithoutCallingCloudAgent() {
        String greetingReply = "Xin chào! Tôi là trợ lý AI của agentic-cloud.";
        when(intentRouterService.classify(anyString(), eq("Xin chào"), isNull(), eq(false)))
                .thenReturn(IntentDecision.builder()
                        .action(RoutingAction.DIRECT_REPLY)
                        .category(IntentCategory.GREETING_OR_HELP)
                        .confidence(0.99)
                        .directReply(greetingReply)
                        .build());

        ChatRequest request = ChatRequest.builder()
                .message("Xin chào")
                .requestId("req-hello")
                .build();

        ResponseEntity<ApiResponse<ChatResponse>> responseEntity = controller.chat(principal, request);

        assertNotNull(responseEntity.getBody());
        ChatResponse body = responseEntity.getBody().getData();
        assertNotNull(body);
        assertEquals(greetingReply, body.getReply());
        assertEquals("GREETING_OR_HELP", body.getIntentCategory());
        assertEquals(Boolean.FALSE, body.getRoutedToAgent());

        verifyNoInteractions(cloudAgent);
        verify(chatConversationService).recordDirectReplyTurn(any(ChatTurnContext.class), eq("Xin chào"), eq(greetingReply), eq(false));
        verify(chatConversationService, never()).completeTurn(any(), any(), any());
    }

    @Test
    void chat_WhenRouterRoutesToAgent_InvokesCloudAgentAndCompletesTurn() {
        when(intentRouterService.classify(anyString(), eq("Tìm file báo cáo"), isNull(), eq(true)))
                .thenReturn(IntentDecision.builder()
                        .action(RoutingAction.ROUTE_TO_AGENT)
                        .category(IntentCategory.STORAGE_READ)
                        .confidence(0.95)
                        .planSummary("Tìm tệp báo cáo trong workspace")
                        .build());
        when(cloudAgent.chat(anyString(), eq("Tìm file báo cáo\n[USER_LOCALE: vi]"))).thenReturn("Đã tìm thấy 1 tệp.");
        when(actionConfirmationService.drainPendingProposals(userId)).thenReturn(List.of());
        when(chatConversationService.completeTurn(any(ChatTurnContext.class), eq("Tìm file báo cáo"), eq("Đã tìm thấy 1 tệp.")))
                .thenReturn(List.of());

        ChatRequest request = ChatRequest.builder()
                .message("Tìm file báo cáo")
                .conversationId(convId.toString())
                .requestId("req-route")
                .build();

        ResponseEntity<ApiResponse<ChatResponse>> responseEntity = controller.chat(principal, request);

        assertNotNull(responseEntity.getBody());
        ChatResponse body = responseEntity.getBody().getData();
        assertNotNull(body);
        assertEquals("Đã tìm thấy 1 tệp.", body.getReply());
        assertEquals("STORAGE_READ", body.getIntentCategory());
        assertEquals(Boolean.TRUE, body.getRoutedToAgent());

        verify(cloudAgent).chat(userId + ":" + convId, "Tìm file báo cáo\n[USER_LOCALE: vi]");
        verify(chatConversationService).completeTurn(any(ChatTurnContext.class), eq("Tìm file báo cáo"), eq("Đã tìm thấy 1 tệp."));
        verify(chatConversationService, never()).recordDirectReplyTurn(any(), any(), any(), anyBoolean());
    }
}
