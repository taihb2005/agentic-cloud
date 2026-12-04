package vn.edu.hust.kat.storageservice.dto.internal;

import java.util.List;

public record ZipDownloadPlan(
        String archiveFileName,
        List<ZipEntryPlan> entries,
        int fileCount,
        long totalSizeBytes,
        int skippedLockedCount,
        String limiterKey
) {
}
