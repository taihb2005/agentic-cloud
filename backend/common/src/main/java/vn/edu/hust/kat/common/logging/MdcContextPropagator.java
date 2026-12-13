package vn.edu.hust.kat.common.logging;

import org.slf4j.MDC;

import java.util.Map;
import java.util.function.BiConsumer;
import java.util.function.Supplier;

/**
 * Propagates SLF4J MDC context across thread boundaries (executor pools and Java 21 virtual threads)
 * without clobbering active OpenTelemetry trace/span identifiers already bound to the worker thread.
 */
public final class MdcContextPropagator {

    private MdcContextPropagator() {
    }

    public static Runnable wrap(Runnable task) {
        Map<String, String> capturedContext = MDC.getCopyOfContextMap();
        return () -> executeWithContext(capturedContext, () -> {
            task.run();
            return null;
        });
    }

    public static <T> Supplier<T> wrap(Supplier<T> supplier) {
        Map<String, String> capturedContext = MDC.getCopyOfContextMap();
        return () -> executeWithContext(capturedContext, supplier);
    }

    public static <T, U> BiConsumer<T, U> wrap(BiConsumer<T, U> consumer) {
        Map<String, String> capturedContext = MDC.getCopyOfContextMap();
        return (t, u) -> executeWithContext(capturedContext, () -> {
            consumer.accept(t, u);
            return null;
        });
    }

    private static <T> T executeWithContext(Map<String, String> capturedContext, Supplier<T> supplier) {
        Map<String, String> previousContext = MDC.getCopyOfContextMap();
        try {
            if (capturedContext != null && !capturedContext.isEmpty()) {
                for (Map.Entry<String, String> entry : capturedContext.entrySet()) {
                    String key = entry.getKey();
                    if (isTraceKey(key) && MDC.get(key) != null) {
                        continue;
                    }
                    MDC.put(key, entry.getValue());
                }
            }
            return supplier.get();
        } finally {
            if (previousContext == null || previousContext.isEmpty()) {
                MDC.clear();
            } else {
                MDC.setContextMap(previousContext);
            }
        }
    }

    private static boolean isTraceKey(String key) {
        return EcsLogFields.TRACE_ID.equals(key)
                || EcsLogFields.SPAN_ID.equals(key)
                || "trace_id".equals(key)
                || "span_id".equals(key)
                || "trace.flags".equals(key);
    }
}
