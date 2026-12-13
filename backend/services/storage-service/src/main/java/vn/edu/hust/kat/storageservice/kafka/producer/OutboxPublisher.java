package vn.edu.hust.kat.storageservice.kafka.producer;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.PageRequest;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.kat.common.logging.EcsLogFields;
import vn.edu.hust.kat.common.logging.MdcContextPropagator;
import vn.edu.hust.kat.storageservice.entity.OutboxEvent;
import vn.edu.hust.kat.storageservice.repository.OutboxEventRepository;
import vn.edu.hust.kat.storageservice.service.OutboxService;

import java.time.LocalDateTime;
import java.util.List;

@Component
@RequiredArgsConstructor
@Slf4j
public class OutboxPublisher {

    private final OutboxEventRepository outboxEventRepository;
    private final OutboxService outboxService;
    private final KafkaTemplate<String, String> kafkaTemplate;

    @Scheduled(fixedDelay = 1000)
    public void publish() {

        List<OutboxEvent> events = outboxEventRepository.findPublishableEvents(
                        OutboxEvent.OutboxStatus.PENDING,
                        LocalDateTime.now(),
                        PageRequest.of(0, 100)
                );

        for (OutboxEvent event : events) {
            publish(event);
        }
    }


    private void publish(OutboxEvent event) {

        try {
            kafkaTemplate.send(
                event.getTopic(),
                event.getEventKey(),
                event.getPayload().toString()
            ).whenComplete(MdcContextPropagator.wrap((result, ex) -> {
                if (ex == null) {
                    log.atInfo()
                            .addMarker(EcsLogFields.MARKER_INTEGRATION)
                            .addKeyValue(EcsLogFields.EVENT_CATEGORY, "process")
                            .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.outbox.publish")
                            .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                            .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                            .addKeyValue(EcsLogFields.MESSAGING_DESTINATION, event.getTopic())
                            .addKeyValue(EcsLogFields.MESSAGING_OFFSET, result.getRecordMetadata().offset())
                            .addKeyValue(EcsLogFields.STORAGE_OUTBOX_ID, String.valueOf(event.getId()))
                            .addKeyValue(EcsLogFields.STORAGE_OUTBOX_RETRY_COUNT, event.getRetryCount())
                            .log("Published outbox event {}", event.getId());
                } else {
                    log.atError()
                            .addMarker(EcsLogFields.MARKER_INTEGRATION)
                            .addKeyValue(EcsLogFields.EVENT_CATEGORY, "process")
                            .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.outbox.publish")
                            .addKeyValue(EcsLogFields.EVENT_OUTCOME, "failure")
                            .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                            .addKeyValue(EcsLogFields.MESSAGING_DESTINATION, event.getTopic())
                            .addKeyValue(EcsLogFields.STORAGE_OUTBOX_ID, String.valueOf(event.getId()))
                            .addKeyValue(EcsLogFields.STORAGE_OUTBOX_RETRY_COUNT, event.getRetryCount())
                            .setCause(ex)
                            .log("Failed to publish outbox event {}", event.getId());
                }
            }));

            outboxService.markPublished(event.getId());

        } catch (Exception ex) {
            log.atError()
                    .addKeyValue(EcsLogFields.EVENT_CATEGORY, "process")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.outbox.retry_failed")
                    .addKeyValue(EcsLogFields.EVENT_OUTCOME, "failure")
                    .addKeyValue(EcsLogFields.STORAGE_OUTBOX_ID, String.valueOf(event.getId()))
                    .addKeyValue(EcsLogFields.STORAGE_OUTBOX_RETRY_COUNT, event.getRetryCount())
                    .setCause(ex)
                    .log("Outbox dispatch exception for event {}", event.getId());
            outboxService.markFailed(event.getId(), ex.getMessage());
        }
    }

    @Transactional
    protected void markPublished(OutboxEvent event) {

        event.setStatus(OutboxEvent.OutboxStatus.PUBLISHED);

        event.setPublishedAt(LocalDateTime.now());

        event.setLastError(null);

        outboxEventRepository.save(event);
    }

    @Transactional
    protected void markFailed(OutboxEvent event, Exception ex) {

        int retryCount = event.getRetryCount() + 1;

        event.setRetryCount(retryCount);

        event.setStatus(retryCount >= 10 ? OutboxEvent.OutboxStatus.FAILED : OutboxEvent.OutboxStatus.PENDING);

        event.setLastError(ex.getMessage());

        event.setNextRetryAt(LocalDateTime.now().plusSeconds(calculateBackoff(retryCount)));

        outboxEventRepository.save(event);
    }

    private long calculateBackoff(int retryCount) {
        return Math.min(60, (long) Math.pow(2, retryCount));
    }
}
