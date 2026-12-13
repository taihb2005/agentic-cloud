package vn.edu.hust.kat.common.logging;

import java.util.Locale;
import java.util.Set;

/**
 * Redaction and masking helpers to prevent PII or secrets from leaking into centralized logs.
 */
public final class LogMasker {

    private static final Set<String> EXACT_SENSITIVE_SUFFIXES = Set.of(
            "password",
            "passwd",
            "secret",
            "authorization",
            "access_token",
            "accesstoken",
            "refresh_token",
            "refreshtoken",
            "api_key",
            "apikey",
            "confirmation_token",
            "confirmationtoken",
            "share_token",
            "sharetoken",
            "jwt"
    );

    private LogMasker() {
    }

    public static String maskEmail(String identifier) {
        if (identifier == null || identifier.isBlank()) {
            return "unknown";
        }
        String trimmed = identifier.trim();
        int atIdx = trimmed.indexOf('@');
        if (atIdx > 0) {
            String local = trimmed.substring(0, atIdx);
            String domain = trimmed.substring(atIdx);
            if (local.length() <= 2) {
                return local.charAt(0) + "***" + domain;
            }
            return local.charAt(0) + "***" + local.charAt(local.length() - 1) + domain;
        }
        if (trimmed.length() <= 2) {
            return trimmed.charAt(0) + "***";
        }
        return trimmed.charAt(0) + "***" + trimmed.charAt(trimmed.length() - 1);
    }

    public static String maskToken(String token) {
        if (token == null || token.isBlank()) {
            return "none";
        }
        String trimmed = token.trim();
        int visible = Math.min(6, trimmed.length());
        return trimmed.substring(0, visible) + "***";
    }

    public static String stripUrlQuery(String url) {
        if (url == null || url.isBlank()) {
            return "";
        }
        int qIdx = url.indexOf('?');
        return qIdx >= 0 ? url.substring(0, qIdx) : url;
    }

    public static boolean isSensitiveKey(String key) {
        if (key == null || key.isBlank()) {
            return false;
        }
        String normalized = key.trim().toLowerCase(Locale.ROOT);
        if (EXACT_SENSITIVE_SUFFIXES.contains(normalized)) {
            return true;
        }
        int lastDot = normalized.lastIndexOf('.');
        String leaf = lastDot >= 0 ? normalized.substring(lastDot + 1) : normalized;
        return EXACT_SENSITIVE_SUFFIXES.contains(leaf)
                || normalized.contains("password")
                || normalized.contains("secret")
                || normalized.contains("authorization");
    }
}
