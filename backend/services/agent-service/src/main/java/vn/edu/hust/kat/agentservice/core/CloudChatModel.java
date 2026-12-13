package vn.edu.hust.kat.agentservice.core;

import dev.langchain4j.data.message.ChatMessage;
import dev.langchain4j.model.ModelProvider;
import dev.langchain4j.model.chat.Capability;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.model.chat.listener.ChatModelListener;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.request.ChatRequestParameters;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.model.output.TokenUsage;
import lombok.AllArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import vn.edu.hust.kat.agentservice.context.ChatTurnContext;
import vn.edu.hust.kat.agentservice.context.UserContextManager;
import vn.edu.hust.kat.agentservice.exception.AgentExecutionCancelledException;
import vn.edu.hust.kat.common.logging.EcsLogFields;
import vn.edu.hust.kat.common.logging.MdcContextPropagator;

import java.util.List;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Supplier;

/**
 * Decorator around {@link ChatModel} that races blocking LLM HTTP calls against
 * {@link ChatTurnContext#getCancellationFuture()} so an in-flight turn aborts immediately
 * when the user cancels, without leaving the calling thread interrupted for rollback.
 */
@AllArgsConstructor
@Slf4j
public class CloudChatModel implements ChatModel {

    private final ChatModel delegate;
    private final UserContextManager userContextManager;
    private final ExecutorService executor;

    public CloudChatModel(
            ChatModel delegate,
            @Autowired UserContextManager userContextManager
    ) {
        this(delegate, userContextManager, Executors.newVirtualThreadPerTaskExecutor());
    }

    @Override
    public ChatResponse chat(ChatRequest chatRequest) {
        return executeCancellable(() -> delegate.chat(chatRequest));
    }

    @Override
    public ChatResponse chat(List<ChatMessage> messages) {
        return executeCancellable(() -> delegate.chat(messages));
    }

    @Override
    public ChatResponse chat(ChatMessage... messages) {
        return executeCancellable(() -> delegate.chat(messages));
    }

    @Override
    public String chat(String userMessage) {
        return executeCancellable(() -> delegate.chat(userMessage));
    }

    @Override
    public ChatRequestParameters defaultRequestParameters() {
        return delegate.defaultRequestParameters();
    }

    @Override
    public List<ChatModelListener> listeners() {
        return delegate.listeners();
    }

    @Override
    public ModelProvider provider() {
        return delegate.provider();
    }

    @Override
    public Set<Capability> supportedCapabilities() {
        return delegate.supportedCapabilities();
    }

    // Thực thi hủy
    private <T> T executeCancellable(Supplier<T> call) {
        ChatTurnContext turnContext = userContextManager != null ? userContextManager.getCurrentTurnContext() : null;
        if (turnContext == null) {
            return executeWithTelemetry(call);
        }
        turnContext.throwIfCancelled();

        long startNanos = System.nanoTime();
        CompletableFuture<T> llmFuture = CompletableFuture.supplyAsync(MdcContextPropagator.wrap(call), executor);
        try {
            CompletableFuture.anyOf(llmFuture, turnContext.getCancellationFuture()).get();
        } catch (InterruptedException e) {
            Thread.interrupted();
            llmFuture.cancel(true);
            if (turnContext.isCancelled()) {
                throw new AgentExecutionCancelledException(
                        turnContext.getRequestId(),
                        turnContext.getConversationId(),
                        turnContext.getTurnId()
                );
            }
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while waiting for LLM response", e);
        } catch (ExecutionException e) {
            Throwable cause = e.getCause();
            if (turnContext.isCancelled()) {
                llmFuture.cancel(true);
                Thread.interrupted();
                throw new AgentExecutionCancelledException(
                        turnContext.getRequestId(),
                        turnContext.getConversationId(),
                        turnContext.getTurnId()
                );
            }
            rethrowCause(cause);
        }

        if (turnContext.isCancelled()) {
            llmFuture.cancel(true);
            Thread.interrupted();
            throw new AgentExecutionCancelledException(
                    turnContext.getRequestId(),
                    turnContext.getConversationId(),
                    turnContext.getTurnId()
            );
        }

        try {
            T result = llmFuture.join();
            logLlmTelemetry(result, (System.nanoTime() - startNanos) / 1_000_000L);
            return result;
        } catch (CompletionException e) {
            if (turnContext.isCancelled()) {
                Thread.interrupted();
                throw new AgentExecutionCancelledException(
                        turnContext.getRequestId(),
                        turnContext.getConversationId(),
                        turnContext.getTurnId()
                );
            }
            rethrowCause(e.getCause());
            throw e;
        }
    }

    private <T> T executeWithTelemetry(Supplier<T> call) {
        long startNanos = System.nanoTime();
        T result = call.get();
        logLlmTelemetry(result, (System.nanoTime() - startNanos) / 1_000_000L);
        return result;
    }

    private <T> void logLlmTelemetry(T result, long latencyMs) {
        if (result instanceof ChatResponse chatResponse) {
            TokenUsage usage = chatResponse.tokenUsage();
            var event = log.atInfo()
                    .addMarker(EcsLogFields.MARKER_PERFORMANCE)
                    .addKeyValue(EcsLogFields.EVENT_CATEGORY, "ai")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "agent.llm.invoke")
                    .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                    .addKeyValue(EcsLogFields.AGENT_LLM_LATENCY_MS, latencyMs);
            if (chatResponse.modelName() != null && !chatResponse.modelName().isBlank()) {
                event.addKeyValue(EcsLogFields.AGENT_LLM_MODEL, chatResponse.modelName());
            }
            if (usage != null) {
                if (usage.inputTokenCount() != null) {
                    event.addKeyValue(EcsLogFields.AGENT_LLM_INPUT_TOKENS, usage.inputTokenCount());
                }
                if (usage.outputTokenCount() != null) {
                    event.addKeyValue(EcsLogFields.AGENT_LLM_OUTPUT_TOKENS, usage.outputTokenCount());
                }
                if (usage.totalTokenCount() != null) {
                    event.addKeyValue(EcsLogFields.AGENT_LLM_TOTAL_TOKENS, usage.totalTokenCount());
                }
            }
            event.log("Completed LLM call in {}ms", latencyMs);
        }
    }

    private void rethrowCause(Throwable cause) {
        if (cause instanceof RuntimeException runtimeException) {
            throw runtimeException;
        }
        if (cause instanceof Error error) {
            throw error;
        }
        throw new RuntimeException(cause);
    }
}