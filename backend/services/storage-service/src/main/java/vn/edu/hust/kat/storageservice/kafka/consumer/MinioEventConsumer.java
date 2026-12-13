package vn.edu.hust.kat.storageservice.kafka.consumer;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.json.JsonMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.hust.kat.common.logging.EcsLogFields;
import vn.edu.hust.kat.storageservice.entity.FsNode;
import vn.edu.hust.kat.storageservice.entity.FsUser;
import vn.edu.hust.kat.storageservice.repository.FsNodeRepository;
import vn.edu.hust.kat.storageservice.repository.FsUserRepository;
import vn.edu.hust.kat.storageservice.service.QuotaService;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.Optional;

@Component
@RequiredArgsConstructor
@Slf4j
public class MinioEventConsumer {

    private final FsNodeRepository fsNodeRepository;
    private final FsUserRepository fsUserRepository;
    private final QuotaService quotaService;
    private final JsonMapper jsonMapper;

    @KafkaListener(
            topics = "${app.kafka.topics.storage-service.minio-events}",
            groupId = "storage-service-minio-group"
    )
    @Transactional
    public void consume(String message) {
        log.debug("Received MinIO Kafka event payload length={}", message != null ? message.length() : 0);
        try {
            JsonNode root = jsonMapper.readTree(message);

            JsonNode records = root.path("Records");
            if (records.isArray() && !records.isEmpty()) {
                for (JsonNode record : records) {
                    processRecord(record);
                }
            } else {
                processRecord(root);
            }
        } catch (Exception e) {
            log.atError()
                    .addMarker(EcsLogFields.MARKER_INTEGRATION)
                    .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.upload.minio_confirmed")
                    .addKeyValue(EcsLogFields.EVENT_OUTCOME, "failure")
                    .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                    .addKeyValue(EcsLogFields.MESSAGING_CONSUMER_GROUP, "storage-service-minio-group")
                    .setCause(e)
                    .log("Failed to process MinIO Kafka event");
        }
    }

    private void processRecord(JsonNode record) {
        String eventName = record.path("eventName").asText();
        if (eventName != null && !eventName.isBlank() && !eventName.contains("ObjectCreated")) {
            log.debug("Bỏ qua event không phải ObjectCreated: {}", eventName);
            return;
        }

        JsonNode s3 = record.path("s3");
        String rawKey = s3.path("object").path("key").asText();

        if (rawKey == null || rawKey.isBlank()) {
            rawKey = record.path("Key").asText();
        }

        if (rawKey == null || rawKey.isBlank()) {
            log.warn("Không tìm thấy object key trong MinIO event");
            return;
        }

        String objectKey = URLDecoder.decode(rawKey, StandardCharsets.UTF_8);
        long size = s3.path("object").path("size").asLong(0L);
        String etag = s3.path("object").path("eTag").asText(null);

        Optional<FsNode> nodeOpt = fsNodeRepository.findByS3ObjectKeyAndNodeStatus(objectKey, FsNode.Status.PENDING);
        if (nodeOpt.isEmpty()) {
            log.atDebug()
                    .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.upload.minio_confirmed")
                    .addKeyValue(EcsLogFields.STORAGE_MINIO_OBJECT_KEY, objectKey)
                    .log("No PENDING node matched MinIO ObjectCreated event");
            return;
        }

        FsNode node = nodeOpt.get();
        node.setNodeStatus(FsNode.Status.ACTIVE);
        if (etag != null && !etag.isBlank()) {
            node.setEtag(etag);
        }
        if (size > 0) {
            node.setSizeBytes(size);
        }
        node.setUpdatedAt(LocalDateTime.now());
        fsNodeRepository.save(node);

        FsUser user = node.getUser();
        if (user != null) {
            quotaService.addToUserCurrentQuota(user.getId(), size);

            log.atInfo()
                    .addMarker(EcsLogFields.MARKER_INTEGRATION)
                    .addKeyValue(EcsLogFields.EVENT_CATEGORY, "file")
                    .addKeyValue(EcsLogFields.EVENT_ACTION, "storage.upload.minio_confirmed")
                    .addKeyValue(EcsLogFields.EVENT_OUTCOME, "success")
                    .addKeyValue(EcsLogFields.MESSAGING_SYSTEM, "kafka")
                    .addKeyValue(EcsLogFields.MESSAGING_CONSUMER_GROUP, "storage-service-minio-group")
                    .addKeyValue(EcsLogFields.MESSAGING_EVENT_TYPE, eventName)
                    .addKeyValue(EcsLogFields.USER_ID, user.getId().toString())
                    .addKeyValue(EcsLogFields.STORAGE_NODE_ID, node.getId())
                    .addKeyValue(EcsLogFields.STORAGE_NODE_STATUS, FsNode.Status.ACTIVE.name())
                    .addKeyValue(EcsLogFields.STORAGE_MINIO_BUCKET, node.getStorageBucketName())
                    .addKeyValue(EcsLogFields.STORAGE_MINIO_OBJECT_KEY, objectKey)
                    .addKeyValue(EcsLogFields.STORAGE_FILE_SIZE_BYTES, size)
                    .addKeyValue(EcsLogFields.STORAGE_QUOTA_CURRENT, user.getStorageCurrentQuotaBytes())
                    .log("Activated node {} after MinIO ObjectCreated confirmation", node.getId());
        }
    }
}
