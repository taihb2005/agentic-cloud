package vn.edu.hust.kat.agentservice.service;

import com.fasterxml.jackson.databind.json.JsonMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.kat.agentservice.dto.undo.TurnUndoResponse;
import vn.edu.hust.kat.agentservice.dto.undo.UndoActionResponse;
import vn.edu.hust.kat.agentservice.entity.AgentAuditLog;
import vn.edu.hust.kat.agentservice.guardrail.snapshot.body.InverseActionType;
import vn.edu.hust.kat.agentservice.guardrail.snapshot.payload.UndoSnapshotPayload;
import vn.edu.hust.kat.agentservice.guardrail.undo.Undoable;
import vn.edu.hust.kat.agentservice.repository.AgentAuditLogRepository;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.api.exception.ResourceNotFoundException;
import vn.edu.hust.kat.common.i18n.I18nMessages;
import vn.edu.hust.kat.common.logging.EcsLogFields;

import java.time.Instant;
import java.util.*;

@Service
@Slf4j
public class UndoService {

    private final AgentAuditLogRepository auditLogRepository;
    private final ChatConversationService chatConversationService;
    private final JsonMapper jsonMapper;
    private final Map<String, Undoable> undoablesByActionType;

    public UndoService(
            AgentAuditLogRepository auditLogRepository,
            ChatConversationService chatConversationService,
            JsonMapper jsonMapper,
            List<Undoable> undoables
    ) {
        this.auditLogRepository = auditLogRepository;
        this.chatConversationService = chatConversationService;
        this.jsonMapper = jsonMapper;
        Map<String, Undoable> registry = new HashMap<>();
        if (undoables != null) {
            for (Undoable undoable : undoables) {
                for (String actionType : undoable.supportedActionTypes()) {
                    registry.put(actionType, undoable);
                }
            }
        }
        this.undoablesByActionType = Collections.unmodifiableMap(registry);
    }

    @Transactional(noRollbackFor = RuntimeException.class)
    public UndoActionResponse undoAuditLog(UUID userId, UUID auditLogId) {
        AgentAuditLog originalLog = auditLogRepository.findByIdAndUserId(auditLogId, userId)
                .orElseThrow(() -> new ResourceNotFoundException("agent.undo.audit_not_found", auditLogId));

        validateUndoable(originalLog);
        return executeSingleUndo(userId, originalLog);
    }

    @Transactional
    public TurnUndoResponse undoTurn(
            UUID userId,
            UUID conversationId,
            UUID turnId,
            boolean rewindConversation
    ) {
        chatConversationService.requireOwnedConversation(userId, conversationId);

        List<AgentAuditLog> undoableLogs = auditLogRepository
                .findByConversationIdAndTurnIdAndUserIdAndUndoStatusOrderByExecutionOrderDesc(
                        conversationId,
                        turnId,
                        userId,
                        AgentAuditLog.UndoStatus.UNDOABLE
                );

        List<UndoActionResponse> results = new ArrayList<>();
        int undoneCount = 0;
        int failedCount = 0;

        // Fail-Fast LIFO execution
        for (AgentAuditLog auditLog : undoableLogs) {
            UndoActionResponse itemResult = executeSingleUndoNoThrow(userId, auditLog);
            results.add(itemResult);
            if (AgentAuditLog.UndoStatus.UNDONE.name().equals(itemResult.getUndoStatus())) {
                undoneCount++;
            } else {
                failedCount++;
                log.warn("Fail-fast stopping turn LIFO undo for turn={} at log={}: {}",
                        turnId, auditLog.getId(), itemResult.getMessage());
                break;
            }
        }

        boolean rewound = false;
        UUID newLeafId = null;
        if (failedCount == 0 && rewindConversation) {
            newLeafId = chatConversationService.rewindBeforeTurn(userId, conversationId, turnId);
            rewound = true;
        }

        String summaryMessage;
        if (failedCount > 0) {
            summaryMessage = I18nMessages.msg("agent.undo.turn_partial", undoneCount, undoableLogs.size(), failedCount);
        } else if (undoableLogs.isEmpty()) {
            summaryMessage = I18nMessages.msg("agent.undo.none");
        } else {
            summaryMessage = I18nMessages.msg("agent.undo.success");
        }

        return TurnUndoResponse.builder()
                .conversationId(conversationId)
                .turnId(turnId)
                .totalActions(undoableLogs.size())
                .undoneCount(undoneCount)
                .failedCount(failedCount)
                .conversationRewound(rewound)
                .newActiveLeafMessageId(newLeafId)
                .results(results)
                .message(summaryMessage)
                .build();
    }

    private void validateUndoable(AgentAuditLog originalLog) {
        if (originalLog.getStatus() != AgentAuditLog.Status.SUCCESS) {
            throw new BadRequestException("agent.undo.only_success", originalLog.getStatus());
        }
        if (originalLog.getUndoStatus() == AgentAuditLog.UndoStatus.UNDONE) {
            throw new BadRequestException("agent.undo.already_undone");
        }
        if (originalLog.getUndoStatus() != AgentAuditLog.UndoStatus.UNDOABLE) {
            throw new BadRequestException("agent.undo.not_undoable", originalLog.getUndoStatus());
        }
        if (originalLog.getUndoPayload() == null || originalLog.getUndoPayload().isBlank()) {
            throw new BadRequestException("agent.undo.missing_snapshot");
        }
    }

    private UndoActionResponse executeSingleUndo(UUID userId, AgentAuditLog originalLog) {
        UndoSnapshotPayload payload = deserializePayload(originalLog.getUndoPayload());
        if (!payload.isSupportUndo() || payload.getInverseActionType() == InverseActionType.NONE) {
            throw new BadRequestException("agent.undo.snapshot_not_supported");
        }

        String actionType = (payload.getActionType() != null && !payload.getActionType().isBlank())
                ? payload.getActionType()
                : originalLog.getActionType();
        Undoable undoable = undoablesByActionType.get(actionType);
        if (undoable == null) {
            throw new BadRequestException("agent.undo.handler_not_found", actionType);
        }

        try {
            String undoMessage = undoable.revert(userId, payload);
            Instant now = Instant.now();

            AgentAuditLog compensatingLog = AgentAuditLog.builder()
                    .userId(userId)
                    .conversation(originalLog.getConversation())
                    .turnId(originalLog.getTurnId())
                    .message(originalLog.getMessage())
                    .toolCallId(originalLog.getToolCallId())
                    .executionOrder(originalLog.getExecutionOrder())
                    .actionType("UNDO_" + originalLog.getActionType())
                    .toolName("undo:" + originalLog.getToolName())
                    .targetNodeId(originalLog.getTargetNodeId())
                    .inputPayload("undoOf=" + originalLog.getId() + ", inverseAction=" + payload.getInverseActionType())
                    .status(AgentAuditLog.Status.SUCCESS)
                    .hitlStatus(AgentAuditLog.HitlStatus.NOT_REQUIRED)
                    .undoStatus(AgentAuditLog.UndoStatus.NOT_APPLICABLE)
                    .reason(undoMessage)
                    .build();
            compensatingLog = auditLogRepository.save(compensatingLog);

            originalLog.setUndoStatus(AgentAuditLog.UndoStatus.UNDONE);
            originalLog.setUndoneAt(now);
            originalLog.setUndoneByLog(compensatingLog);
            auditLogRepository.save(originalLog);

            log.atInfo()
                    .addMarker(EcsLogFields.MARKER_AUDIT)
                    .addKeyValue(EcsLogFields.EVENT_CATEGORY, "ai")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "agent.undo.execute")
                    .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                    .addKeyValue(EcsLogFields.AGENT_TOOL_ACTION_TYPE, originalLog.getActionType())
                    .addKeyValue(EcsLogFields.AGENT_TOOL_TARGET_NODE_ID, originalLog.getTargetNodeId())
                    .addKeyValue(EcsLogFields.AGENT_UNDO_STATUS, AgentAuditLog.UndoStatus.UNDONE.name())
                    .log("Undid auditLog={} via compensatingLog={}", originalLog.getId(), compensatingLog.getId());

            return UndoActionResponse.builder()
                    .auditLogId(originalLog.getId())
                    .compensatingLogId(compensatingLog.getId())
                    .actionType(originalLog.getActionType())
                    .inverseActionType(payload.getInverseActionType().name())
                    .undoStatus(AgentAuditLog.UndoStatus.UNDONE.name())
                    .undoneAt(now)
                    .message(undoMessage)
                    .build();
        } catch (Exception e) {
            AgentAuditLog failedCompLog = AgentAuditLog.builder()
                    .userId(userId)
                    .conversation(originalLog.getConversation())
                    .turnId(originalLog.getTurnId())
                    .message(originalLog.getMessage())
                    .toolCallId(originalLog.getToolCallId())
                    .executionOrder(originalLog.getExecutionOrder())
                    .actionType("UNDO_" + originalLog.getActionType())
                    .toolName("undo:" + originalLog.getToolName())
                    .targetNodeId(originalLog.getTargetNodeId())
                    .inputPayload("undoOf=" + originalLog.getId() + ", inverseAction=" + payload.getInverseActionType())
                    .status(AgentAuditLog.Status.FAILED)
                    .hitlStatus(AgentAuditLog.HitlStatus.NOT_REQUIRED)
                    .undoStatus(AgentAuditLog.UndoStatus.NOT_APPLICABLE)
                    .reason(e.getMessage())
                    .build();
            auditLogRepository.save(failedCompLog);

            originalLog.setUndoStatus(AgentAuditLog.UndoStatus.UNDO_FAILED);
            auditLogRepository.save(originalLog);

            log.atError()
                    .addMarker(EcsLogFields.MARKER_AUDIT)
                    .addKeyValue(EcsLogFields.EVENT_CATEGORY, "ai")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "agent.undo.execute")
                    .addKeyValue(EcsLogFields.EVENT_OUTCOME, "failure")
                    .addKeyValue(EcsLogFields.AGENT_TOOL_ACTION_TYPE, originalLog.getActionType())
                    .addKeyValue(EcsLogFields.AGENT_TOOL_TARGET_NODE_ID, originalLog.getTargetNodeId())
                    .addKeyValue(EcsLogFields.AGENT_UNDO_STATUS, AgentAuditLog.UndoStatus.UNDO_FAILED.name())
                    .setCause(e)
                    .log("Failed to undo auditLog={}", originalLog.getId());
            throw e;
        }
    }

    private UndoActionResponse executeSingleUndoNoThrow(UUID userId, AgentAuditLog originalLog) {
        try {
            return executeSingleUndo(userId, originalLog);
        } catch (Exception e) {
            return UndoActionResponse.builder()
                    .auditLogId(originalLog.getId())
                    .actionType(originalLog.getActionType())
                    .undoStatus(AgentAuditLog.UndoStatus.UNDO_FAILED.name())
                    .message(I18nMessages.msg("agent.undo.failed", e.getMessage()))
                    .build();
        }
    }

    private UndoSnapshotPayload deserializePayload(String rawJson) {
        try {
            return jsonMapper.readValue(rawJson, UndoSnapshotPayload.class);
        } catch (Exception e) {
            throw new BadRequestException("agent.undo.snapshot_parse_error", e.getMessage());
        }
    }
}
