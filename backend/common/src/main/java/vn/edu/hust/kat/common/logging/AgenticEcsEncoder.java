package vn.edu.hust.kat.common.logging;

import ch.qos.logback.classic.spi.ILoggingEvent;
import co.elastic.logging.JsonUtils;
import co.elastic.logging.logback.EcsEncoder;
import org.slf4j.event.KeyValuePair;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Custom {@link EcsEncoder} that additionally serializes SLF4J 2.0 fluent {@link KeyValuePair}s
 * with native JSON types ({@link Number}, {@link Boolean}, {@link String}) and applies automatic
 * sensitive-key redaction via {@link LogMasker}.
 */
public class AgenticEcsEncoder extends EcsEncoder {

    private static final String REDACTED_VALUE = "***REDACTED***";

    @Override
    protected void addCustomFields(ILoggingEvent event, StringBuilder builder) {
        Map<String, String> mdc = event.getMDCPropertyMap();
        Set<String> emittedKeys = new HashSet<>();

        if (mdc != null) {
            emittedKeys.addAll(mdc.keySet());
            if (!mdc.containsKey(EcsLogFields.TRACE_ID)) {
                String traceId = mdc.get("trace_id");
                if (traceId != null && !traceId.isBlank()) {
                    appendStringField(builder, EcsLogFields.TRACE_ID, traceId);
                    emittedKeys.add(EcsLogFields.TRACE_ID);
                }
            }
            if (!mdc.containsKey(EcsLogFields.SPAN_ID)) {
                String spanId = mdc.get("span_id");
                if (spanId != null && !spanId.isBlank()) {
                    appendStringField(builder, EcsLogFields.SPAN_ID, spanId);
                    emittedKeys.add(EcsLogFields.SPAN_ID);
                }
            }
        }

        List<KeyValuePair> keyValuePairs = event.getKeyValuePairs();
        if (keyValuePairs == null || keyValuePairs.isEmpty()) {
            return;
        }

        for (KeyValuePair pair : keyValuePairs) {
            if (pair == null || pair.key == null || pair.key.isBlank() || pair.value == null) {
                continue;
            }
            if (!emittedKeys.add(pair.key)) {
                continue;
            }

            if (LogMasker.isSensitiveKey(pair.key)) {
                appendStringField(builder, pair.key, REDACTED_VALUE);
            } else if (pair.value instanceof Boolean boolVal) {
                appendBooleanField(builder, pair.key, boolVal);
            } else if (pair.value instanceof Number numVal && isFiniteNumber(numVal)) {
                appendNumberField(builder, pair.key, numVal);
            } else {
                appendStringField(builder, pair.key, String.valueOf(pair.value));
            }
        }
    }

    private static boolean isFiniteNumber(Number number) {
        if (number instanceof Double d) {
            return Double.isFinite(d);
        }
        if (number instanceof Float f) {
            return Float.isFinite(f);
        }
        return true;
    }

    private static void appendStringField(StringBuilder builder, String key, String value) {
        builder.append('"');
        JsonUtils.quoteAsString(key, builder);
        builder.append("\":\"");
        JsonUtils.quoteAsString(value, builder);
        builder.append("\",");
    }

    private static void appendBooleanField(StringBuilder builder, String key, boolean value) {
        builder.append('"');
        JsonUtils.quoteAsString(key, builder);
        builder.append("\":").append(value).append(',');
    }

    private static void appendNumberField(StringBuilder builder, String key, Number value) {
        builder.append('"');
        JsonUtils.quoteAsString(key, builder);
        builder.append("\":").append(value).append(',');
    }
}
