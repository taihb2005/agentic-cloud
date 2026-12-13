package vn.edu.hust.kat.storageservice.kafka.consumer;

import com.fasterxml.jackson.databind.json.JsonMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.kat.common.logging.EcsLogFields;
import vn.edu.hust.kat.storageservice.config.KafkaTopicProperties;
import vn.edu.hust.kat.storageservice.entity.InboxEvent;
import vn.edu.hust.kat.storageservice.kafka.event.NodePermanentDeleteEvent;
import vn.edu.hust.kat.storageservice.repository.InboxEventRepository;
import vn.edu.hust.kat.storageservice.service.FsNodeService;
import vn.edu.hust.kat.storageservice.service.MinioStorageService;
import vn.edu.hust.kat.storageservice.service.QuotaService;
import vn.edu.hust.kat.storageservice.utils.Constants;

import java.time.LocalDateTime;
import java.util.UUID;

@Component
@RequiredArgsConstructor
@Slf4j
public class NodePermanentDeleteConsumer {

    private static final String CONSUMER_NAME = "storage-minio-delete-worker";

    private final InboxEventRepository inboxEventRepository;
    private final FsNodeService fsNodeService;
    private final MinioStorageService minioService;
    private final JsonMapper jsonMapper;
    private final QuotaService quotaService;

    @KafkaListener(
            topics = "${app.kafka.topics.storage-service.node-permanent-delete}",
            groupId = "storage-minio-delete-worker"
    )
    @Transactional
    public void consume(String message) {

        try {
            NodePermanentDeleteEvent event =
                    jsonMapper.readValue(
                            jsonMapper.readValue(message, String.class),
                            NodePermanentDeleteEvent.class
                    );

            UUID eventId = event.getEventId();

            if (inboxEventRepository.existsByEventIdAndConsumer(eventId, CONSUMER_NAME)) {
                log.atInfo()
                        .addMarker(EcsLogFields.MARKER_INTEGRATION)
                        .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                        .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.inbox.duplicate_skipped")
                        .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                        .addKeyValue(EcsLogFields.MESSAGING_CONSUMER_GROUP, CONSUMER_NAME)
                        .addKeyValue(EcsLogFields.MESSAGING_MESSAGE_ID, eventId.toString())
                        .log("Skipped duplicate permanent-delete event {}", eventId);
                return;
            }

            inboxEventRepository.save(
                    InboxEvent.builder()
                            .eventId(eventId)
                            .eventType(Constants.NODE_DELETE_PERMANENTLY)
                            .consumer(CONSUMER_NAME)
                            .processedAt(LocalDateTime.now())
                            .build()
            );

            if (event.getObjects() == null) {
                return;
            }

            UUID userId = event.getUserId();

            // Xóa object trên Minio
            for (NodePermanentDeleteEvent.DeleteObject object : event.getObjects()) {
                minioService.deleteObject(object.getBucketName(), object.getObjectKey());
            }

            // Xóa node trên database đặt trong transaction
            for (NodePermanentDeleteEvent.DeleteObject object : event.getObjects()) {
                Long size = object.getSize();

                fsNodeService.deleteNode(object.getNodeId());
                quotaService.subtractToUserCurrentQuota(userId, size);
            }

            log.atInfo()
                    .addMarker(EcsLogFields.MARKER_AUDIT)
                    .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.node.permanent_delete")
                    .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                    .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                    .addKeyValue(EcsLogFields.MESSAGING_CONSUMER_GROUP, CONSUMER_NAME)
                    .addKeyValue(EcsLogFields.MESSAGING_MESSAGE_ID, eventId.toString())
                    .addKeyValue(EcsLogFields.USER_ID, userId != null ? userId.toString() : null)
                    .addKeyValue(EcsLogFields.STORAGE_NODE_COUNT, event.getObjects().size())
                    .log("Completed permanent delete event {}", eventId);

        } catch (DataIntegrityViolationException ex) {
            log.atInfo()
                    .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.inbox.duplicate_skipped")
                    .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                    .addKeyValue(EcsLogFields.MESSAGING_CONSUMER_GROUP, CONSUMER_NAME)
                    .log("Skipped duplicate permanent-delete event via inbox constraint");
        }
        catch (Exception ex) {
            throw new RuntimeException("Xử lý sự kiện xóa node thất bại", ex);
        }
    }
}
