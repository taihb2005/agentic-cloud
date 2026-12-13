package vn.edu.hust.kat.userservice.kafka;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;
import vn.edu.hust.kat.common.kafka.event.BaseEvent;
import vn.edu.hust.kat.common.kafka.payload.UserCreatedPayload;
import vn.edu.hust.kat.common.kafka.payload.UserDeletedPayload;
import vn.edu.hust.kat.common.logging.EcsLogFields;
import vn.edu.hust.kat.common.logging.MdcContextPropagator;

@Service
@RequiredArgsConstructor
@Slf4j
public class UserEventProducer {

    private final KafkaTemplate<String, Object> kafkaTemplate;

    @Value("${app.kafka.topics.user-service.user-created:user.events.user-created}")
    private String userCreatedTopic;

    @Value("${app.kafka.topics.user-service.user-deleted:user.events.user-deleted}")
    private String userDeletedTopic;

    public void publishEvent(BaseEvent<UserCreatedPayload> event) {
        UserCreatedPayload payload = event.getPayload();
        log.atInfo()
                .addMarker(EcsLogFields.MARKER_INTEGRATION)
                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "process")
                .addKeyValue(EcsLogFields.EVENT_ACTION, "kafka.user_event.publish")
                .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                .addKeyValue(EcsLogFields.MESSAGING_DESTINATION, userCreatedTopic)
                .addKeyValue(EcsLogFields.MESSAGING_MESSAGE_ID, event.getEventId())
                .addKeyValue(EcsLogFields.MESSAGING_EVENT_TYPE, event.getEventType())
                .addKeyValue(EcsLogFields.USER_TARGET_ID, payload.getId())
                .log("Publishing UserCreatedEvent to Kafka");

        kafkaTemplate.send(
                    userCreatedTopic,
                    payload.getId(),
                    event
                )
                .whenComplete(MdcContextPropagator.wrap((result, ex) -> {
                    if (ex == null) {
                        log.atInfo()
                                .addMarker(EcsLogFields.MARKER_INTEGRATION)
                                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "process")
                                .addKeyValue(EcsLogFields.EVENT_ACTION, "kafka.user_event.publish")
                                .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                                .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                                .addKeyValue(EcsLogFields.MESSAGING_DESTINATION, userCreatedTopic)
                                .addKeyValue(EcsLogFields.MESSAGING_MESSAGE_ID, event.getEventId())
                                .addKeyValue(EcsLogFields.MESSAGING_OFFSET, result.getRecordMetadata().offset())
                                .log("UserCreatedEvent published successfully");
                    } else {
                        log.atError()
                                .addMarker(EcsLogFields.MARKER_INTEGRATION)
                                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "process")
                                .addKeyValue(EcsLogFields.EVENT_ACTION, "kafka.user_event.publish")
                                .addKeyValue(EcsLogFields.EVENT_OUTCOME, "failure")
                                .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                                .addKeyValue(EcsLogFields.MESSAGING_DESTINATION, userCreatedTopic)
                                .addKeyValue(EcsLogFields.MESSAGING_MESSAGE_ID, event.getEventId())
                                .setCause(ex)
                                .log("Failed to publish UserCreatedEvent");
                    }
                }));
    }

    public void publishUserDeletedEvent(BaseEvent<UserDeletedPayload> event) {
        UserDeletedPayload payload = event.getPayload();
        log.atInfo()
                .addMarker(EcsLogFields.MARKER_INTEGRATION)
                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "process")
                .addKeyValue(EcsLogFields.EVENT_ACTION, "kafka.user_event.publish")
                .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                .addKeyValue(EcsLogFields.MESSAGING_DESTINATION, userDeletedTopic)
                .addKeyValue(EcsLogFields.MESSAGING_MESSAGE_ID, event.getEventId())
                .addKeyValue(EcsLogFields.MESSAGING_EVENT_TYPE, event.getEventType())
                .addKeyValue(EcsLogFields.USER_TARGET_ID, payload.getId())
                .log("Publishing UserDeletedEvent to Kafka");

        kafkaTemplate.send(
                    userDeletedTopic,
                    payload.getId(),
                    event
                )
                .whenComplete(MdcContextPropagator.wrap((result, ex) -> {
                    if (ex == null) {
                        log.atInfo()
                                .addMarker(EcsLogFields.MARKER_INTEGRATION)
                                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "process")
                                .addKeyValue(EcsLogFields.EVENT_ACTION, "kafka.user_event.publish")
                                .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                                .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                                .addKeyValue(EcsLogFields.MESSAGING_DESTINATION, userDeletedTopic)
                                .addKeyValue(EcsLogFields.MESSAGING_MESSAGE_ID, event.getEventId())
                                .addKeyValue(EcsLogFields.MESSAGING_OFFSET, result.getRecordMetadata().offset())
                                .log("UserDeletedEvent published successfully");
                    } else {
                        log.atError()
                                .addMarker(EcsLogFields.MARKER_INTEGRATION)
                                .addKeyValue(EcsLogFields.EVENT_CATEGORY, "process")
                                .addKeyValue(EcsLogFields.EVENT_ACTION, "kafka.user_event.publish")
                                .addKeyValue(EcsLogFields.EVENT_OUTCOME, "failure")
                                .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                                .addKeyValue(EcsLogFields.MESSAGING_DESTINATION, userDeletedTopic)
                                .addKeyValue(EcsLogFields.MESSAGING_MESSAGE_ID, event.getEventId())
                                .setCause(ex)
                                .log("Failed to publish UserDeletedEvent");
                    }
                }));
    }
}