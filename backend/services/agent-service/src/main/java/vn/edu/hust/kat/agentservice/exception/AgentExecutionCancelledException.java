package vn.edu.hust.kat.agentservice.exception;

import lombok.Getter;

import java.util.UUID;

@Getter
public class AgentExecutionCancelledException extends RuntimeException {

    private static final String DEFAULT_MESSAGE = "Yêu cầu thực thi AI Agent đã bị hủy bởi người dùng.";

    private final String requestId;
    private final UUID conversationId;
    private final UUID turnId;

    public AgentExecutionCancelledException(String requestId, UUID conversationId, UUID turnId) {
        super(DEFAULT_MESSAGE);
        this.requestId = requestId;
        this.conversationId = conversationId;
        this.turnId = turnId;
    }

    public AgentExecutionCancelledException(String requestId, UUID conversationId, UUID turnId, String message) {
        super(message != null && !message.isBlank() ? message : DEFAULT_MESSAGE);
        this.requestId = requestId;
        this.conversationId = conversationId;
        this.turnId = turnId;
    }
}
