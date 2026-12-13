package vn.edu.hust.kat.storageservice.kafka.consumer;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JavaType;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.json.JsonMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import vn.edu.hust.kat.common.kafka.event.BaseEvent;
import vn.edu.hust.kat.common.kafka.payload.UserDeletedPayload;
import vn.edu.hust.kat.common.logging.EcsLogFields;
import vn.edu.hust.kat.common.logging.LogMasker;
import vn.edu.hust.kat.storageservice.service.StorageUserService;

import java.util.UUID;

@Component
@RequiredArgsConstructor
@Slf4j
public class UserDeletedConsumer {

    private final JsonMapper jsonMapper;
    private final StorageUserService storageUserService;

    @KafkaListener(
            topics = "${app.kafka.topics.user-service.user-deleted}",
            groupId = "storage-service-group"
    )
    public void consume(String message) {
        log.debug("Received Kafka message on topic user.events.user-deleted");
        try {
            JsonNode jsonNode = jsonMapper.readTree(message);
            String eventType = jsonNode.has("eventType")
                    ? jsonNode.path("eventType").asText()
                    : jsonNode.path("event_type").asText();

            switch (eventType) {
                case "USER_DELETED" -> {
                    BaseEvent<UserDeletedPayload> event = parseFromString(message, UserDeletedPayload.class);

                    UserDeletedPayload payload = event.getPayload();
                    UUID userId = UUID.fromString(payload.getId());
                    storageUserService.deleteUserStorage(userId);
                    log.atInfo()
                            .addMarker(EcsLogFields.MARKER_AUDIT)
                            .addMarker(EcsLogFields.MARKER_INTEGRATION)
                            .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                            .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.workspace.hard_delete")
                            .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                            .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                            .addKeyValue(EcsLogFields.MESSAGING_CONSUMER_GROUP, "storage-service-group")
                            .addKeyValue(EcsLogFields.MESSAGING_MESSAGE_ID, event.getEventId())
                            .addKeyValue(EcsLogFields.MESSAGING_EVENT_TYPE, eventType)
                            .addKeyValue(EcsLogFields.USER_ID, payload.getId())
                            .addKeyValue(EcsLogFields.AUTH_IDENTIFIER_MASKED, LogMasker.maskEmail(payload.getEmail()))
                            .log("Completed hard delete of storage workspace for user {}", userId);
                }

                default -> log.atWarn()
                        .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                        .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.workspace.hard_delete")
                        .addKeyValue(EcsLogFields.MESSAGING_EVENT_TYPE, eventType)
                        .log("Ignored unsupported eventType={} on user-deleted topic", eventType);
            }

        } catch (Exception e) {
            log.atError()
                    .addMarker(EcsLogFields.MARKER_INTEGRATION)
                    .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.workspace.hard_delete")
                    .addKeyValue(EcsLogFields.EVENT_OUTCOME, "failure")
                    .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                    .addKeyValue(EcsLogFields.MESSAGING_CONSUMER_GROUP, "storage-service-group")
                    .setCause(e)
                    .log("Failed to process user-deleted Kafka event");
        }
    }

    private <T> BaseEvent<T> parseFromString(
            String json,
            Class<T> payloadClass
    ) throws JsonProcessingException {

        JavaType type = jsonMapper.getTypeFactory()
                .constructParametricType(BaseEvent.class, payloadClass);

        return jsonMapper.readValue(json, type);
    }
}
