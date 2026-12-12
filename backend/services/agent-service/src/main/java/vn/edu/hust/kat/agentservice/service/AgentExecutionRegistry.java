package vn.edu.hust.kat.agentservice.service;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.Getter;
import lombok.Setter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import vn.edu.hust.kat.agentservice.context.ChatTurnContext;
import vn.edu.hust.kat.agentservice.dto.CancelChatResponse;
import vn.edu.hust.kat.agentservice.exception.AgentExecutionCancelledException;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.common.i18n.I18nMessages;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Tracks active AI Agent chat executions per user & requestId so users can cancel
 * in-flight turns (including concurrent/race-condition cancels arriving just before registration).
 */
@Service
@Slf4j
public class AgentExecutionRegistry {

    // TTL của từng bản ghi trong map preCancelledKeys
    private static final Duration PRE_CANCEL_TTL = Duration.ofSeconds(60);

    private final Map<String, ActiveExecution> executionsByKey = new ConcurrentHashMap<>();
    private final Map<String, Instant> preCancelledKeys = new ConcurrentHashMap<>();

    public ActiveExecution register(
            UUID userId,
            String requestId,
            ChatTurnContext turnContext,
            Runnable onCancelCallback
    ) {
        if (userId == null) {
            throw new IllegalStateException("No authenticated user found");
        }
        if (requestId == null || requestId.isBlank()) {
            throw new IllegalArgumentException("requestId must not be blank");
        }
        String trimmedRequestId = requestId.trim();
        String key = buildKey(userId, trimmedRequestId);
        pruneExpiredPreCancels();

        // Nếu race condition xảy ra, hủy ngay turn đó mà không gọi đến model
        if (preCancelledKeys.remove(key) != null) {
            turnContext.cancel();
            runSafely(onCancelCallback);
            log.info("Execution already pre-cancelled before registration: user={}, requestId={}, turnId={}",
                    userId, trimmedRequestId, turnContext.getTurnId());
            throw new AgentExecutionCancelledException(
                    trimmedRequestId,
                    turnContext.getConversationId(),
                    turnContext.getTurnId()
            );
        }

        ActiveExecution execution = new ActiveExecution(
                trimmedRequestId,
                userId,
                turnContext,
                Instant.now(),
                Thread.currentThread(),
                onCancelCallback
        );
        executionsByKey.put(key, execution);
        return execution;
    }

    // Hủy thực thi hủy việc thực thi của AI agent
    public CancelChatResponse cancel(UUID userId, String requestId, UUID conversationId) {
        if (userId == null) {
            throw new BadRequestException("agent.exec.invalid_user_id");
        }
        String trimmedRequestId = requestId != null ? requestId.trim() : null;
        boolean hasRequestId = trimmedRequestId != null && !trimmedRequestId.isBlank();
        if (!hasRequestId && conversationId == null) {
            throw new BadRequestException("agent.exec.cancel.missing_identifier");
        }

        pruneExpiredPreCancels();

        if (hasRequestId) {
            String key = buildKey(userId, trimmedRequestId);
            ActiveExecution execution = executionsByKey.get(key);
            if (execution != null) {
                boolean newlyCancelled = triggerCancellation(execution);
                String status = newlyCancelled ? "CANCELLING" : "ALREADY_CANCELLED";
                String message = newlyCancelled
                        ? I18nMessages.msg("agent.exec.cancel.cancelling")
                        : I18nMessages.msg("agent.exec.cancel.already_cancelled");
                return CancelChatResponse.builder()
                        .requestId(trimmedRequestId)
                        .conversationId(execution.getTurnContext().getConversationId() != null
                                ? execution.getTurnContext().getConversationId().toString()
                                : (conversationId != null ? conversationId.toString() : null))
                        .turnId(execution.getTurnContext().getTurnId())
                        .cancelled(true)
                        .status(status)
                        .message(message)
                        .build();
            }

            preCancelledKeys.put(key, Instant.now());
            log.info("Registered pre-cancel for user={}, requestId={}", userId, trimmedRequestId);
            return CancelChatResponse.builder()
                    .requestId(trimmedRequestId)
                    .conversationId(conversationId != null ? conversationId.toString() : null)
                    .turnId(null)
                    .cancelled(true)
                    .status("NOT_FOUND_OR_COMPLETED")
                    .message(I18nMessages.msg("agent.exec.cancel.not_found"))
                    .build();
        }

        List<ActiveExecution> matches = new ArrayList<>();
        executionsByKey.values().forEach(execution -> {
            if (userId.equals(execution.getUserId())
                    && execution.getTurnContext() != null
                    && conversationId.equals(execution.getTurnContext().getConversationId())) {
                matches.add(execution);
            }
        });

        if (matches.isEmpty()) {
            return CancelChatResponse.builder()
                    .requestId(null)
                    .conversationId(conversationId.toString())
                    .turnId(null)
                    .cancelled(true)
                    .status("NOT_FOUND_OR_COMPLETED")
                    .message(I18nMessages.msg("agent.exec.cancel.not_found_in_conv"))
                    .build();
        }

        boolean anyNewlyCancelled = false;
        ActiveExecution last = matches.getLast();
        for (ActiveExecution execution : matches) {
            if (triggerCancellation(execution)) {
                anyNewlyCancelled = true;
            }
        }

        String status = anyNewlyCancelled ? "CANCELLING" : "ALREADY_CANCELLED";
        String message = anyNewlyCancelled
                ? I18nMessages.msg("agent.exec.cancel.cancelling")
                : I18nMessages.msg("agent.exec.cancel.already_cancelled");
        return CancelChatResponse.builder()
                .requestId(last.getRequestId())
                .conversationId(conversationId.toString())
                .turnId(last.getTurnContext().getTurnId())
                .cancelled(true)
                .status(status)
                .message(message)
                .build();
    }

    public void unregister(UUID userId, String requestId) {
        if (userId == null || requestId == null || requestId.isBlank()) {
            return;
        }
        executionsByKey.remove(buildKey(userId, requestId.trim()));
    }

    // Thực thi hủy thực thi của agent
    private boolean triggerCancellation(ActiveExecution execution) {
        boolean newlyCancelled = execution.getTurnContext().cancel();
        runSafely(execution.getOnCancelCallback());
        Thread worker = execution.getWorkerThread();
        if (worker != null && worker != Thread.currentThread()) {
            worker.interrupt();
        }
        log.info("Triggered cancellation for user={}, requestId={}, turnId={}, newlyCancelled={}",
                execution.getUserId(), execution.getRequestId(), execution.getTurnContext().getTurnId(), newlyCancelled);
        return newlyCancelled;
    }

    private void runSafely(Runnable callback) {
        if (callback == null) {
            return;
        }
        try {
            callback.run();
        } catch (Exception e) {
            log.warn("Cancel callback threw exception: {}", e.getMessage(), e);
        }
    }

    private void pruneExpiredPreCancels() {
        if (preCancelledKeys.isEmpty()) {
            return;
        }
        Instant cutoff = Instant.now().minus(PRE_CANCEL_TTL);
        preCancelledKeys.entrySet().removeIf(entry -> entry.getValue().isBefore(cutoff));
    }

    private static String buildKey(UUID userId, String requestId) {
        return userId + ":" + requestId;
    }

    @Data
    @AllArgsConstructor
    public static class ActiveExecution {
        private final String requestId;
        private final UUID userId;
        private final ChatTurnContext turnContext;
        private final Instant startedAt;
        private volatile Thread workerThread;
        private volatile Runnable onCancelCallback;
    }
}
