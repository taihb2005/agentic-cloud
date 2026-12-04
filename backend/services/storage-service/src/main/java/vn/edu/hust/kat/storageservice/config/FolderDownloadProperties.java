package vn.edu.hust.kat.storageservice.config;

import lombok.Data;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Component;

import java.util.zip.Deflater;

@Data
@Configuration
public class FolderDownloadProperties {

    @Value("${app.download.zip.max-files}")
    private int maxFiles;

    @Value("${app.download.zip.max-total-bytes}")
    private long maxTotalBytes;

    @Value("${app.download.zip.buffer-size-bytes}")
    private int bufferSizeBytes;

    @Value("${app.download.zip.compression-level}")
    private int compressionLevel;

    @Value("${app.download.zip.stream-timeout-ms}")
    private long streamTimeoutMs;

    @Value("${app.download.zip.max-concurrent-streams}")
    private int maxConcurrentStreams;

    @Value("${app.download.zip.max-concurrent-per-user}")
    private int maxConcurrentPerUser;

    @Value("${app.download.zip.core-pool-size}")
    private int corePoolSize;

    @Value("${app.download.zip.max-pool-size}")
    private int maxPoolSize;

    @Value("${app.download.zip.queue-capacity}")
    private int queueCapacity;
}
