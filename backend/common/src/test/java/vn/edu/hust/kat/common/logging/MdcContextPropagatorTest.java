package vn.edu.hust.kat.common.logging;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

class MdcContextPropagatorTest {

    @AfterEach
    void clear() {
        MDC.clear();
    }

    @Test
    void mdcTaskDecorator_PropagatesToThreadPoolAndRestoresAfter() throws Exception {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(1);
        executor.setTaskDecorator(new MdcTaskDecorator());
        executor.initialize();

        try {
            MDC.put(EcsLogFields.TRACE_ID, "trace-pool-123");
            MDC.put(EcsLogFields.USER_ID, "user-pool-456");

            AtomicReference<String> capturedUser = new AtomicReference<>();
            AtomicReference<String> capturedTrace = new AtomicReference<>();

            executor.submit(() -> {
                capturedUser.set(MDC.get(EcsLogFields.USER_ID));
                capturedTrace.set(MDC.get(EcsLogFields.TRACE_ID));
            }).get();

            assertEquals("user-pool-456", capturedUser.get());
            assertEquals("trace-pool-123", capturedTrace.get());

            // Subsequent task without caller MDC should not see leaked user.id
            MDC.clear();
            AtomicReference<String> cleanCheck = new AtomicReference<>("leaked");
            executor.submit(() -> cleanCheck.set(MDC.get(EcsLogFields.USER_ID))).get();
            assertNull(cleanCheck.get());
        } finally {
            executor.shutdown();
        }
    }

    @Test
    void wrapSupplier_PropagatesToVirtualThreadExecutor() throws Exception {
        MDC.put(EcsLogFields.AGENT_CONVERSATION_ID, "conv-1");
        MDC.put(EcsLogFields.AGENT_TURN_ID, "turn-2");

        try (ExecutorService vtExecutor = Executors.newVirtualThreadPerTaskExecutor()) {
            String result = CompletableFuture.supplyAsync(
                    MdcContextPropagator.wrap(() ->
                            MDC.get(EcsLogFields.AGENT_CONVERSATION_ID) + ":" + MDC.get(EcsLogFields.AGENT_TURN_ID)),
                    vtExecutor
            ).get();

            assertEquals("conv-1:turn-2", result);
        }
    }
}
