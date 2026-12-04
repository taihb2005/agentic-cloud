package vn.edu.hust.kat.storageservice.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import vn.edu.hust.kat.storageservice.config.FolderDownloadProperties;
import vn.edu.hust.kat.storageservice.exception.TooManyConcurrentDownloadsException;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Giới hạn số luồng stream ZIP đồng thời toàn hệ thống và theo từng người dùng / share link
 */
@Component
@Slf4j
public class ZipStreamLimiter {

    private final FolderDownloadProperties properties;
    private final Semaphore globalSemaphore;
    private final ConcurrentHashMap<String, Integer> activePerKey = new ConcurrentHashMap<>();

    public ZipStreamLimiter(FolderDownloadProperties properties) {
        this.properties = properties;
        this.globalSemaphore = new Semaphore(Math.max(1, properties.getMaxConcurrentStreams()));
    }

    public Permit acquire(String limiterKey) {
        String normalizedKey = (limiterKey == null || limiterKey.isBlank()) ? "anonymous" : limiterKey.trim();
        int maxPerKey = Math.max(1, properties.getMaxConcurrentPerUser());

        AtomicBoolean perKeyAcquired = new AtomicBoolean(false);
        activePerKey.compute(normalizedKey, (k, current) -> {
            int active = current == null ? 0 : current;
            if (active >= maxPerKey) {
                return current;
            }
            perKeyAcquired.set(true);
            return active + 1;
        });

        if (!perKeyAcquired.get()) {
            throw new TooManyConcurrentDownloadsException(
                    "Hệ thống đang xử lý quá nhiều yêu cầu tải xuống tệp nén của bạn. Vui lòng thử lại sau ít phút."
            );
        }

        if (!globalSemaphore.tryAcquire()) {
            releasePerKey(normalizedKey);
            throw new TooManyConcurrentDownloadsException(
                    "Hệ thống đang xử lý quá nhiều yêu cầu tải xuống tệp nén. Vui lòng thử lại sau ít phút."
            );
        }

        return new Permit(normalizedKey);
    }

    private void releasePerKey(String normalizedKey) {
        activePerKey.computeIfPresent(normalizedKey, (k, current) -> current <= 1 ? null : current - 1);
    }

    public final class Permit implements AutoCloseable {
        private final String normalizedKey;
        private final AtomicBoolean closed = new AtomicBoolean(false);

        private Permit(String normalizedKey) {
            this.normalizedKey = normalizedKey;
        }

        @Override
        public void close() {
            if (closed.compareAndSet(false, true)) {
                try {
                    globalSemaphore.release();
                } finally {
                    releasePerKey(normalizedKey);
                }
            }
        }
    }
}
