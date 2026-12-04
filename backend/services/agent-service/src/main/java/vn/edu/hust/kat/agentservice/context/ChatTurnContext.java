package vn.edu.hust.kat.agentservice.context;

import lombok.Builder;
import lombok.Getter;
import lombok.Setter;
import vn.edu.hust.kat.agentservice.exception.AgentExecutionCancelledException;

import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Holds execution metadata for a single chat turn so tool calls, GuardrailAspect,
 * and AuditService can correlate tool invocations with the active conversation, turn,
 * LLM toolCallId, and LIFO execution order.
 */
@Getter
@Setter
@Builder
public class ChatTurnContext {

    private UUID userId;
    private UUID conversationId;
    private UUID turnId;
    private int turnNumber;
    private String requestId;

    @Builder.Default
    private AtomicInteger executionOrderCounter = new AtomicInteger(0);

    @Builder.Default
    private AtomicBoolean cancelled = new AtomicBoolean(false);

    @Builder.Default
    private CompletableFuture<Void> cancellationFuture = new CompletableFuture<>();

    private String currentToolCallId;
    private String lastCreatedResourceId;
    private String lastDeleteBatchId;

    public int nextExecutionOrder() {
        return executionOrderCounter.incrementAndGet();
    }

    public boolean cancel() {
        boolean transitioned = cancelled.compareAndSet(false, true);
        cancellationFuture.complete(null);
        return transitioned;
    }

    public boolean isCancelled() {
        return cancelled.get();
    }

    public void throwIfCancelled() {
        if (cancelled.get()) {
            throw new AgentExecutionCancelledException(requestId, conversationId, turnId);
        }
    }

    public void clearLastToolArtifacts() {
        this.lastCreatedResourceId = null;
        this.lastDeleteBatchId = null;
    }
}
