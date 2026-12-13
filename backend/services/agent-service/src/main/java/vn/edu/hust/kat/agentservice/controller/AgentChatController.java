package vn.edu.hust.kat.agentservice.controller;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.slf4j.MDC;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.hust.kat.agentservice.context.ChatTurnContext;
import vn.edu.hust.kat.agentservice.context.UserContextManager;
import vn.edu.hust.kat.agentservice.core.CloudAgent;
import vn.edu.hust.kat.agentservice.dto.ActionProposalDto;
import vn.edu.hust.kat.agentservice.dto.CancelChatRequest;
import vn.edu.hust.kat.agentservice.dto.CancelChatResponse;
import vn.edu.hust.kat.agentservice.dto.ChatRequest;
import vn.edu.hust.kat.agentservice.dto.ChatResponse;
import vn.edu.hust.kat.agentservice.dto.ConfirmActionRequest;
import vn.edu.hust.kat.agentservice.dto.ConfirmActionResponse;
import vn.edu.hust.kat.agentservice.dto.conversation.AuditActionSummaryDto;
import vn.edu.hust.kat.agentservice.dto.undo.TurnUndoResponse;
import vn.edu.hust.kat.agentservice.exception.AgentExecutionCancelledException;
import vn.edu.hust.kat.agentservice.intent.IntentDecision;
import vn.edu.hust.kat.agentservice.intent.IntentRouterService;
import vn.edu.hust.kat.agentservice.security.UserPrincipal;
import vn.edu.hust.kat.agentservice.service.ActionConfirmationService;
import vn.edu.hust.kat.agentservice.service.AgentExecutionRegistry;
import vn.edu.hust.kat.agentservice.service.ChatConversationService;
import vn.edu.hust.kat.agentservice.service.UndoService;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.response.ApiResponse;
import vn.edu.hust.kat.common.i18n.I18nMessages;
import vn.edu.hust.kat.common.logging.EcsLogFields;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/agent-service/agent")
@RequiredArgsConstructor
@Slf4j
public class AgentChatController {

    private final CloudAgent cloudAgent;
    private final UserContextManager userContextManager;
    private final ActionConfirmationService actionConfirmationService;
    private final ChatConversationService chatConversationService;
    private final AgentExecutionRegistry agentExecutionRegistry;
    private final UndoService undoService;
    private final IntentRouterService intentRouterService;

    @PostMapping("/chat")
    public ResponseEntity<ApiResponse<ChatResponse>> chat(
            @AuthenticationPrincipal UserPrincipal userPrincipal,
            @Valid @RequestBody ChatRequest request
    ) {
        UUID userUuid = userPrincipal != null ? userPrincipal.getUserId() : null;
        String requestId = resolveRequestId(request.getRequestId());
        ChatTurnContext turnContext = chatConversationService.startTurn(
                userUuid,
                request.getConversationId(),
                request.getMessage()
        );
        turnContext.setRequestId(requestId);
        String conversationId = turnContext.getConversationId().toString();
        String memoryId = ChatConversationService.buildMemoryId(userUuid, turnContext.getConversationId());
        MDC.put(EcsLogFields.AGENT_CONVERSATION_ID, conversationId);
        if (turnContext.getTurnId() != null) {
            MDC.put(EcsLogFields.AGENT_TURN_ID, turnContext.getTurnId().toString());
        }
        log.atInfo()
                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "ai")
                .addKeyValue(EcsLogFields.EVENT_ACTION, "agent.chat.turn_start")
                .addKeyValue(EcsLogFields.AGENT_TURN_NUMBER, turnContext.getTurnNumber())
                .log("Started chat turn");

        String effectiveMessage = buildEffectiveMessage(request.getMessage(), request.getConfirmationToken());
        userContextManager.setCurrentConfirmationToken(request.getConfirmationToken());
        userContextManager.setCurrentTurnContext(turnContext);
        try {
            agentExecutionRegistry.register(userUuid, requestId, turnContext, null);

            boolean hasExistingConversation = request.getConversationId() != null && !request.getConversationId().isBlank();
            IntentDecision intentDecision = intentRouterService.classify(
                    memoryId,
                    request.getMessage(),
                    request.getConfirmationToken(),
                    hasExistingConversation
            );
            if (turnContext.isCancelled()) {
                return ResponseEntity.ok(handleCancelledSyncTurn(userUuid, turnContext, request.getMessage()));
            }
            if (!intentDecision.shouldRouteToAgent()) {
                chatConversationService.recordDirectReplyTurn(
                        turnContext,
                        request.getMessage(),
                        intentDecision.getDirectReply(),
                        false
                );
                log.atInfo()
                        .addKeyValue(EcsLogFields.EVENT_CATEGORY, "ai")
                        .addKeyValue(EcsLogFields.EVENT_ACTION, "agent.chat.turn_direct_reply")
                        .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                        .addKeyValue(EcsLogFields.AGENT_TURN_NUMBER, turnContext.getTurnNumber())
                        .addKeyValue(EcsLogFields.AGENT_ROUTED, false)
                        .addKeyValue(EcsLogFields.AGENT_CANCELLED, false)
                        .addKeyValue(EcsLogFields.AGENT_INTENT_CATEGORY, intentDecision.getCategory().name())
                        .log("Completed turn via direct router reply");
                ChatResponse shortCircuitResponse = ChatResponse.builder()
                        .conversationId(conversationId)
                        .turnId(turnContext.getTurnId())
                        .reply(intentDecision.getDirectReply())
                        .pendingProposals(null)
                        .undoableActions(null)
                        .cancelled(false)
                        .intentCategory(intentDecision.getCategory().name())
                        .routedToAgent(false)
                        .build();
                return ResponseEntity.ok(ApiResponse.success(shortCircuitResponse));
            }

            String reply = cloudAgent.chat(memoryId, effectiveMessage);
            if (turnContext.isCancelled()) {
                return ResponseEntity.ok(handleCancelledSyncTurn(userUuid, turnContext, request.getMessage()));
            }
            List<ActionProposalDto> pendingProposals = actionConfirmationService.drainPendingProposals(userUuid);
            List<AuditActionSummaryDto> undoableActions =
                    chatConversationService.completeTurn(turnContext, request.getMessage(), reply);

            log.atInfo()
                    .addKeyValue(EcsLogFields.EVENT_CATEGORY, "ai")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "agent.chat.turn_complete")
                    .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                    .addKeyValue(EcsLogFields.AGENT_TURN_NUMBER, turnContext.getTurnNumber())
                    .addKeyValue(EcsLogFields.AGENT_ROUTED, true)
                    .addKeyValue(EcsLogFields.AGENT_CANCELLED, false)
                    .addKeyValue(EcsLogFields.AGENT_INTENT_CATEGORY, intentDecision.getCategory().name())
                    .log("Completed agent chat turn");

            ChatResponse response = ChatResponse.builder()
                    .conversationId(conversationId)
                    .turnId(turnContext.getTurnId())
                    .reply(reply)
                    .pendingProposals(pendingProposals.isEmpty() ? null : pendingProposals)
                    .undoableActions(undoableActions.isEmpty() ? null : undoableActions)
                    .cancelled(false)
                    .intentCategory(intentDecision.getCategory().name())
                    .routedToAgent(true)
                    .build();

            return ResponseEntity.ok(ApiResponse.success(response));
        } catch (AgentExecutionCancelledException ex) {
            return ResponseEntity.ok(handleCancelledSyncTurn(userUuid, turnContext, request.getMessage()));
        } finally {
            Thread.interrupted();
            agentExecutionRegistry.unregister(userUuid, requestId);
            userContextManager.clearCurrentTurnContext();
            userContextManager.clearCurrentConfirmationToken();
            MDC.remove(EcsLogFields.AGENT_CONVERSATION_ID);
            MDC.remove(EcsLogFields.AGENT_TURN_ID);
        }
    }

    @PostMapping("/chat/cancel")
    public ResponseEntity<ApiResponse<CancelChatResponse>> cancelChat(
            @AuthenticationPrincipal UserPrincipal userPrincipal,
            @RequestBody(required = false) CancelChatRequest request
    ) {
        UUID userUuid = userPrincipal != null ? userPrincipal.getUserId() : null;
        String requestId = request != null ? request.getRequestId() : null;
        UUID convUuid = parseOptionalUuid(request != null ? request.getConversationId() : null, "conversation_id");
        log.info("User {} requesting execution cancel: requestId={}, conversationId={}",
                userUuid, requestId, convUuid);

        CancelChatResponse response = agentExecutionRegistry.cancel(userUuid, requestId, convUuid);
        return ResponseEntity.ok(ApiResponse.success(response.getMessage(), response));
    }


    private ApiResponse<ChatResponse> handleCancelledSyncTurn(
            UUID userUuid,
            ChatTurnContext turnContext,
            String rawUserMessage
    ) {
        Thread.interrupted();
        ChatResponse response = finalizeCancelledTurn(userUuid, turnContext, rawUserMessage);
        return ApiResponse.success(response.getReply(), response);
    }

    private ChatResponse finalizeCancelledTurn(
            UUID userUuid,
            ChatTurnContext turnContext,
            String rawUserMessage
    ) {
        Thread.interrupted();
        actionConfirmationService.cancelPendingProposals(userUuid);

        int totalActions = 0;
        int undoneCount = 0;
        int failedCount = 0;
        try {
            TurnUndoResponse undoResponse = undoService.undoTurn(
                    userUuid,
                    turnContext.getConversationId(),
                    turnContext.getTurnId(),
                    false
            );
            totalActions = undoResponse.getTotalActions();
            undoneCount = undoResponse.getUndoneCount();
            failedCount = undoResponse.getFailedCount();
        } catch (Exception rollbackEx) {
            log.error("Failed to rollback actions for cancelled turn {}: {}",
                    turnContext.getTurnId(), rollbackEx.getMessage(), rollbackEx);
            failedCount = 1;
        }

        String cancelReply = buildCancelReplyMessage(totalActions, undoneCount, failedCount);
        chatConversationService.recordCancelledTurn(turnContext, rawUserMessage, cancelReply);

        log.atInfo()
                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "ai")
                .addKeyValue(EcsLogFields.EVENT_ACTION, "agent.chat.turn_cancelled")
                .addKeyValue(EcsLogFields.EVENT_OUTCOME, failedCount == 0 ? "success" : "failure")
                .addKeyValue(EcsLogFields.AGENT_CANCELLED, true)
                .addKeyValue(EcsLogFields.AGENT_TURN_NUMBER, turnContext.getTurnNumber())
                .log("Finalized cancelled turn: totalActions={}, undone={}, failed={}",
                        totalActions, undoneCount, failedCount);

        return ChatResponse.builder()
                .conversationId(turnContext.getConversationId().toString())
                .turnId(turnContext.getTurnId())
                .reply(cancelReply)
                .pendingProposals(null)
                .undoableActions(null)
                .cancelled(true)
                .rolledBackCount(undoneCount)
                .rollbackFailedCount(failedCount)
                .build();
    }

    private String buildCancelReplyMessage(int totalActions, int undoneCount, int failedCount) {
        if (totalActions == 0 && failedCount == 0) {
            return I18nMessages.msg("agent.chat.cancel.none");
        }
        if (failedCount == 0) {
            return I18nMessages.msg("agent.chat.cancel.undone", undoneCount);
        }
        if (totalActions == 0) {
            return I18nMessages.msg("agent.chat.cancel.rollback_error");
        }
        return I18nMessages.msg("agent.chat.cancel.partial", undoneCount, totalActions, failedCount);
    }

    private String resolveRequestId(String requestId) {
        if (requestId != null && !requestId.isBlank()) {
            return requestId.trim();
        }
        return UUID.randomUUID().toString();
    }

    private UUID parseOptionalUuid(String raw, String fieldName) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return UUID.fromString(raw.trim());
        } catch (IllegalArgumentException e) {
            throw new BadRequestException("error.invalid_uuid", fieldName, raw);
        }
    }

    @PostMapping("/actions/confirm")
    public ResponseEntity<ApiResponse<ConfirmActionResponse>> confirmAction(
            @AuthenticationPrincipal UserPrincipal userPrincipal,
            @Valid @RequestBody ConfirmActionRequest request
    ) {
        UUID userId = userPrincipal != null ? userPrincipal.getUserId() : null;
        String proposalId = request.resolveProposalId();
        log.info("User {} confirming proposal {}: approved={}", userId, proposalId, request.isApproved());

        ConfirmActionResponse response = actionConfirmationService.confirmProposal(
                userId,
                proposalId,
                request.isApproved()
        );

        return ResponseEntity.ok(ApiResponse.success(response.getMessage(), response));
    }

    private String buildEffectiveMessage(String rawMessage, String confirmationToken) {
        String localeSuffix = "\n[USER_LOCALE: " + I18nMessages.currentLanguage() + "]";
        if (confirmationToken != null && !confirmationToken.isBlank()) {
            return rawMessage + localeSuffix + "\n[CONFIRMATION_TOKEN: " + confirmationToken.trim() + "]";
        }
        return rawMessage + localeSuffix;
    }
}
