package vn.edu.hust.kat.agentservice.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CancelChatResponse {

    @JsonProperty("request_id")
    private String requestId;

    @JsonProperty("conversation_id")
    private String conversationId;

    @JsonProperty("turn_id")
    private UUID turnId;

    @JsonProperty("cancelled")
    private boolean cancelled;

    @JsonProperty("status")
    private String status;

    @JsonProperty("message")
    private String message;
}
