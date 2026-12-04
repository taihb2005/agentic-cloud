package vn.edu.hust.kat.agentservice.core;

import dev.langchain4j.data.message.ChatMessage;
import dev.langchain4j.model.ModelProvider;
import dev.langchain4j.model.chat.Capability;
import dev.langchain4j.model.chat.StreamingChatModel;
import dev.langchain4j.model.chat.listener.ChatModelListener;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.request.ChatRequestParameters;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.model.chat.response.StreamingChatResponseHandler;
import lombok.RequiredArgsConstructor;
import vn.edu.hust.kat.agentservice.context.ChatTurnContext;
import vn.edu.hust.kat.agentservice.context.UserContextManager;
import vn.edu.hust.kat.agentservice.exception.AgentExecutionCancelledException;

import java.util.List;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Decorator around {@link StreamingChatModel} that suppresses tokens, immediately aborts
 * waiting streams on cancellation, and stops tool-call continuation when {@link ChatTurnContext}
 * is cancelled.
 */
@RequiredArgsConstructor
public class DelegatedStreamingChatModel implements StreamingChatModel {

    private final StreamingChatModel delegate;
    private final UserContextManager userContextManager;

    @Override
    public void chat(ChatRequest chatRequest, StreamingChatResponseHandler handler) {
        ChatTurnContext turnContext = captureAndCheckContext();
        delegate.chat(chatRequest, wrapHandler(handler, turnContext));
    }

    @Override
    public void chat(List<ChatMessage> messages, StreamingChatResponseHandler handler) {
        ChatTurnContext turnContext = captureAndCheckContext();
        delegate.chat(messages, wrapHandler(handler, turnContext));
    }

    @Override
    public void chat(String userMessage, StreamingChatResponseHandler handler) {
        ChatTurnContext turnContext = captureAndCheckContext();
        delegate.chat(userMessage, wrapHandler(handler, turnContext));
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

    private ChatTurnContext captureAndCheckContext() {
        ChatTurnContext turnContext = userContextManager != null ? userContextManager.getCurrentTurnContext() : null;
        if (turnContext != null) {
            turnContext.throwIfCancelled();
        }
        return turnContext;
    }

    private StreamingChatResponseHandler wrapHandler(
            StreamingChatResponseHandler delegateHandler,
            ChatTurnContext turnContext
    ) {
        if (turnContext == null) {
            return delegateHandler;
        }

        AtomicBoolean terminated = new AtomicBoolean(false);

        Runnable emitCancelledOnce = () -> {
            if (terminated.compareAndSet(false, true)) {
                delegateHandler.onError(new AgentExecutionCancelledException(
                        turnContext.getRequestId(),
                        turnContext.getConversationId(),
                        turnContext.getTurnId()
                ));
            }
        };

        CompletableFuture<Void> cancelWatcher = turnContext.getCancellationFuture()
                .thenRun(emitCancelledOnce);

        return new StreamingChatResponseHandler() {
            @Override
            public void onPartialResponse(String partialResponse) {
                if (terminated.get() || turnContext.isCancelled()) {
                    emitCancelledOnce.run();
                    return;
                }
                delegateHandler.onPartialResponse(partialResponse);
            }

            @Override
            public void onCompleteResponse(ChatResponse completeResponse) {
                cancelWatcher.cancel(false);
                if (turnContext.isCancelled()) {
                    emitCancelledOnce.run();
                    return;
                }
                if (!terminated.compareAndSet(false, true)) {
                    return;
                }

                ChatTurnContext previous = userContextManager.getCurrentTurnContext();
                userContextManager.setCurrentTurnContext(turnContext);
                try {
                    delegateHandler.onCompleteResponse(completeResponse);
                } finally {
                    userContextManager.setCurrentTurnContext(previous);
                }
            }

            @Override
            public void onError(Throwable error) {
                cancelWatcher.cancel(false);
                if (turnContext.isCancelled()) {
                    emitCancelledOnce.run();
                    return;
                }
                if (terminated.compareAndSet(false, true)) {
                    delegateHandler.onError(error);
                }
            }
        };
    }
}