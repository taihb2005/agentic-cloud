package vn.edu.hust.kat.common.logging;

import org.springframework.core.task.TaskDecorator;
import org.springframework.lang.NonNull;

/**
 * Spring {@link TaskDecorator} that preserves SLF4J MDC fields for async thread pool executions.
 */
public class MdcTaskDecorator implements TaskDecorator {

    @Override
    @NonNull
    public Runnable decorate(@NonNull Runnable runnable) {
        return MdcContextPropagator.wrap(runnable);
    }
}
