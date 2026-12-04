package vn.edu.hust.kat.storageservice.dto.internal;

import java.time.Instant;

public record ZipEntryPlan(
        Long nodeId,
        String entryPath,
        boolean directory,
        String bucketName,
        String objectKey,
        long expectedSizeBytes,
        Instant lastModified
) {
}
