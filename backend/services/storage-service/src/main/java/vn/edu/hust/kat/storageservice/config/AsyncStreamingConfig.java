package vn.edu.hust.kat.storageservice.config;

import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.task.AsyncTaskExecutor;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.web.servlet.config.annotation.AsyncSupportConfigurer;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import vn.edu.hust.kat.common.logging.MdcTaskDecorator;

import java.util.concurrent.ThreadPoolExecutor;

@Configuration
@RequiredArgsConstructor
public class AsyncStreamingConfig implements WebMvcConfigurer {

    private final FolderDownloadProperties folderDownloadProperties;

    @Bean(name = "zipStreamTaskExecutor")
    public AsyncTaskExecutor zipStreamTaskExecutor() {
        int cpuCores = Runtime.getRuntime().availableProcessors();
        int defaultCore = Math.max(2, cpuCores);
        int defaultMax = Math.max(4, cpuCores * 2);

        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(folderDownloadProperties.getCorePoolSize() > 0
                ? folderDownloadProperties.getCorePoolSize() : defaultCore);
        executor.setMaxPoolSize(folderDownloadProperties.getMaxPoolSize() > 0
                ? folderDownloadProperties.getMaxPoolSize() : defaultMax);
        executor.setQueueCapacity(folderDownloadProperties.getQueueCapacity() >= 0
                ? folderDownloadProperties.getQueueCapacity() : 20);
        executor.setKeepAliveSeconds(60);
        executor.setAllowCoreThreadTimeOut(true);
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.setThreadNamePrefix("zip-stream-");
        executor.setTaskDecorator(new MdcTaskDecorator());
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(60);
        executor.initialize();
        return executor;
    }

    @Override
    public void configureAsyncSupport(AsyncSupportConfigurer configurer) {
        configurer.setDefaultTimeout(folderDownloadProperties.getStreamTimeoutMs());
        configurer.setTaskExecutor(zipStreamTaskExecutor());
    }
}
