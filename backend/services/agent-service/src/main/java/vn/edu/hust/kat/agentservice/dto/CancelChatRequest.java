package vn.edu.hust.kat.agentservice.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CancelChatRequest {

    @JsonProperty("request_id")
    @JsonAlias({"requestId"})
    private String requestId;

    @JsonProperty("conversation_id")
    @JsonAlias({"conversationId"})
    private String conversationId;
}
