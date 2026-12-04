package vn.edu.hust.kat.storageservice.utils;

import org.springframework.http.ContentDisposition;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Tiện ích chuẩn hóa tên tệp/đường dẫn bên trong tệp nén ZIP, chống Zip Slip
 * và xử lý xung đột tên tệp không phân biệt hoa/thường.
 */
public final class ZipPathSanitizer {

    private static final Pattern CONTROL_CHARS = Pattern.compile("[\\p{Cntrl}]");
    private static final Pattern ARCHIVE_INVALID_CHARS = Pattern.compile("[<>:\"/\\\\|?*\\p{Cntrl}]");
    private static final String DEFAULT_SEGMENT_NAME = "item";
    private static final String DEFAULT_ARCHIVE_BASE = "download";

    private ZipPathSanitizer() {
    }

    /**
     * Làm sạch 1 segment tên thư mục/tệp tin để đưa vào ZIP entry, ngăn chặn traversal (., .., /, \).
     */
    public static String sanitizeSegment(String rawName, String fallback) {
        String safeFallback = (fallback == null || fallback.isBlank()) ? DEFAULT_SEGMENT_NAME : fallback.trim();
        if (rawName == null) {
            return safeFallback;
        }

        String cleaned = CONTROL_CHARS.matcher(rawName).replaceAll("");
        cleaned = cleaned.replace('/', '_').replace('\\', '_').trim();

        if (cleaned.isEmpty() || ".".equals(cleaned) || "..".equals(cleaned)) {
            return safeFallback;
        }
        return cleaned;
    }

    /**
     * Xây dựng tên tệp .zip hợp lệ trên đa hệ điều hành và giữ nguyên ký tự UTF-8 tiếng Việt.
     */
    public static String buildArchiveFileName(String rawBaseName, String fallbackBaseName) {
        String safeFallback = sanitizeArchiveBase(fallbackBaseName, DEFAULT_ARCHIVE_BASE);
        String base = sanitizeArchiveBase(rawBaseName, safeFallback);

        if (base.toLowerCase(Locale.ROOT).endsWith(".zip") && base.length() > 4) {
            base = base.substring(0, base.length() - 4).trim();
            if (base.isEmpty() || ".".equals(base) || "..".equals(base)) {
                base = safeFallback;
            }
        }
        return base + ".zip";
    }

    private static String sanitizeArchiveBase(String rawName, String fallback) {
        if (rawName == null) {
            return fallback;
        }
        String cleaned = ARCHIVE_INVALID_CHARS.matcher(rawName).replaceAll("_").trim();
        while (cleaned.endsWith(".")) {
            cleaned = cleaned.substring(0, cleaned.length() - 1).trim();
        }
        if (cleaned.isEmpty() || "..".equals(cleaned)) {
            return fallback;
        }
        if (cleaned.length() > 120) {
            cleaned = cleaned.substring(0, 120).trim();
        }
        return cleaned.isEmpty() ? fallback : cleaned;
    }

    /**
     * Khử trùng lặp đường dẫn entry trong ZIP (so sánh không phân biệt hoa/thường để tương thích Windows/macOS)
     * và ghi nhận đường dẫn đã dùng vào tập {@code usedLowercasePaths}.
     */
    public static String deduplicateEntryPath(
            String candidatePath,
            boolean isDirectory,
            Set<String> usedLowercasePaths
    ) {
        String normalized = normalizeEntryPath(candidatePath, isDirectory);
        String lower = normalized.toLowerCase(Locale.ROOT);
        if (usedLowercasePaths.add(lower)) {
            return normalized;
        }

        if (isDirectory) {
            String withoutTrailingSlash = normalized.substring(0, normalized.length() - 1);
            int lastSlash = withoutTrailingSlash.lastIndexOf('/');
            String parentPrefix = lastSlash >= 0 ? withoutTrailingSlash.substring(0, lastSlash + 1) : "";
            String folderName = lastSlash >= 0 ? withoutTrailingSlash.substring(lastSlash + 1) : withoutTrailingSlash;

            for (int index = 1; index < Integer.MAX_VALUE; index++) {
                String candidate = parentPrefix + folderName + " (" + index + ")/";
                if (usedLowercasePaths.add(candidate.toLowerCase(Locale.ROOT))) {
                    return candidate;
                }
            }
        } else {
            int lastSlash = normalized.lastIndexOf('/');
            String parentPrefix = lastSlash >= 0 ? normalized.substring(0, lastSlash + 1) : "";
            String fileName = lastSlash >= 0 ? normalized.substring(lastSlash + 1) : normalized;

            int lastDot = fileName.lastIndexOf('.');
            boolean hasExtension = lastDot > 0;
            String stem = hasExtension ? fileName.substring(0, lastDot) : fileName;
            String extension = hasExtension ? fileName.substring(lastDot) : "";

            for (int index = 1; index < Integer.MAX_VALUE; index++) {
                String candidate = parentPrefix + stem + " (" + index + ")" + extension;
                if (usedLowercasePaths.add(candidate.toLowerCase(Locale.ROOT))) {
                    return candidate;
                }
            }
        }

        throw new IllegalStateException("Không thể cấp phát đường dẫn entry duy nhất trong ZIP cho: " + candidatePath);
    }

    private static String normalizeEntryPath(String path, boolean isDirectory) {
        String cleaned = path == null ? DEFAULT_SEGMENT_NAME : path.trim();
        while (cleaned.startsWith("/")) {
            cleaned = cleaned.substring(1);
        }
        if (isDirectory && !cleaned.endsWith("/")) {
            cleaned = cleaned + "/";
        } else if (!isDirectory && cleaned.endsWith("/")) {
            cleaned = cleaned.substring(0, cleaned.length() - 1);
        }
        return cleaned.isEmpty() ? DEFAULT_SEGMENT_NAME : cleaned;
    }

    /**
     * Tạo header Content-Disposition theo chuẩn RFC 5987 (hỗ trợ tên UTF-8 tiếng Việt).
     */
    public static String buildContentDispositionHeader(String archiveFileName) {
        return ContentDisposition.attachment()
                .filename(archiveFileName, StandardCharsets.UTF_8)
                .build()
                .toString();
    }
}
