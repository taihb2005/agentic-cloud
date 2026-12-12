package vn.edu.hust.kat.storageservice.service;

import lombok.AllArgsConstructor;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.hibernate.exception.ConstraintViolationException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.hust.kat.storageservice.repository.FsNodeRepository;

import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 Đầu vào:
 <ul>
  <li>userId: Mã định danh người dùng sở hữu dữ liệu.</li>
 <li>parentId: Mã thư mục cha nơi chứa tệp/thư mục.</li>
 <li>parentId: Mã thư mục cha nơi chứa tệp/thư mục.</li>
 <li>parentId: Mã thư mục cha nơi chứa tệp/thư mục.</li>
 <li> excludeNodeId: Mã của chính đối tượng đang được đổi tên (để tránh tự báo trùng với chính nó; truyền null khi tạo mới/upload).</li>
 <li> reservedNames: Tập hợp các tên đã được giữ chỗ tạm thời trong bộ nhớ khi xử lý hàng loạt (khôi phục, di chuyển hoặc tải lên nhiều tệp cùng lúc).</li>
 </ul>
 Đầu ra: Một chuỗi tên hợp lệ, không trùng với bất kỳ đối tượng đang hoạt động nào trong cùng thư mục cha và có độ dài không vượt quá 255 ký tự.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class NodeNameResolver {

    public static final int MAX_NAME_LENGTH = 255;
    private static final int LIKE_LOOKUP_STEM_LIMIT = 220;
    private static final Pattern TRAILING_COUNTER_PATTERN = Pattern.compile("^(.*?) \\((\\d+)\\)$");

    private static final int MAX_ATTEMPTS = 5;
    private static final String NAME_UNIQUE_INDEX_PREFIX = "uq_fs_nodes_active_sibling_name";

    private final FsNodeRepository fsNodeRepository;

    /*
        Classs tách một node name, có dạng <rawBase>.<extension> <br>
        rawBase là toàn bộ tên của node trước đuôi mở rộng <br>
        stem là tên gốc khi tách bỏ bộ đếm, ví dụ report (1) (2) thì stem = report (1)
     */
    public record ParsedName(String rawBase, String stem, String extension) {
    }

    /**
     * Phân giải tên duy nhất cho một node trong {@code parentId}, không xung đột với các node đang hoạt động.
     */
    public String resolveUniqueName(
            UUID userId,
            Long parentId,
            String desiredName,
            boolean isFolder,
            Long excludeNodeId
    ) {
        return resolveUniqueName(userId, parentId, desiredName, isFolder, excludeNodeId, null);
    }

    /**
     * Phân giải tên duy nhất và đánh dấu tên đã cấp vào {@code reservedNames} (nếu được truyền)
     * để dùng cho các thao tác theo lô (restore / move / upload nhiều mục cùng lúc).
     */
    public String resolveUniqueName(
            UUID userId,
            Long parentId,
            String desiredName,
            boolean isFolder,
            Long excludeNodeId,
            Set<String> reservedNames
    ) {
        String trimmed = desiredName == null ? "" : desiredName.trim();
        ParsedName parsed = splitName(trimmed, isFolder);

        // Clip stem nếu quá dài
        String lookupStem = parsed.stem().length() > LIKE_LOOKUP_STEM_LIMIT
                ? parsed.stem().substring(0, LIKE_LOOKUP_STEM_LIMIT)
                : parsed.stem();
        String likePattern = escapeLikePrefix(lookupStem) + "%";

        // Tìm các tên tương tự có name node like lookUpStem
        List<String> dbNames = fsNodeRepository.findActiveSiblingNamesByPrefix(
                userId,
                parentId,
                likePattern,
                excludeNodeId
        );

        Set<String> takenNames = new HashSet<>();
        if (dbNames != null) {
            takenNames.addAll(dbNames);
        }
        if (reservedNames != null) {
            takenNames.addAll(reservedNames);
        }

        String resolved = pickUniqueName(trimmed, isFolder, takenNames);
        if (reservedNames != null) {
            reservedNames.add(resolved);
        }
        return resolved;
    }

    // Tách tên của node thành <rawBase>.<extension>
    static ParsedName splitName(String desiredName, boolean isFolder) {
        String trimmed = desiredName == null ? "" : desiredName.trim();
        String rawBase;
        String extension;

        if (isFolder) {
            rawBase = trimmed;
            extension = "";
        } else {
            // Tách trường hợp file có dấu chấm đầu dòng ví dụ như .env, .gitignore, .git,...
            int lastDot = trimmed.lastIndexOf('.');
            if (lastDot > 0 && lastDot < trimmed.length() - 1) {
                rawBase = trimmed.substring(0, lastDot);
                extension = trimmed.substring(lastDot);
            } else {
                rawBase = trimmed;
                extension = "";
            }
        }

        // Tách stem
        Matcher matcher = TRAILING_COUNTER_PATTERN.matcher(rawBase);
        String stem = (matcher.matches() && !matcher.group(1).isBlank())
                ? matcher.group(1)
                : rawBase;

        return new ParsedName(rawBase, stem, extension);
    }

    static String pickUniqueName(String desiredName, boolean isFolder, Collection<String> existingNames) {
        String trimmed = desiredName == null ? "" : desiredName.trim();
        Set<String> taken = existingNames != null ? new HashSet<>(existingNames) : Collections.emptySet();

        if (!taken.contains(trimmed)) {
            return trimmed;
        }

        ParsedName parsed = splitName(trimmed, isFolder);
        for (int index = 1; index < Integer.MAX_VALUE; index++) {
            String candidate = buildCandidateName(parsed.stem(), index, parsed.extension(), MAX_NAME_LENGTH);
            if (!taken.contains(candidate)) {
                return candidate;
            }
        }

        throw new IllegalStateException("Không thể cấp phát tên duy nhất cho '" + trimmed + "'");
    }

    static String buildCandidateName(String stem, int index, String extension, int maxLength) {
        String safeExtension = extension != null ? extension : "";
        String counterSuffix = " (" + index + ")";

        if (counterSuffix.length() + safeExtension.length() >= maxLength) {
            int maxExtLen = Math.max(0, maxLength - counterSuffix.length());
            String truncatedExt = safeExtension.length() > maxExtLen
                    ? safeExtension.substring(0, maxExtLen)
                    : safeExtension;
            return counterSuffix + truncatedExt;
        }

        int maxStemLen = maxLength - counterSuffix.length() - safeExtension.length();
        String safeStem = stem != null ? stem : "";
        String truncatedStem = safeStem.length() > maxStemLen
                ? safeStem.substring(0, maxStemLen)
                : safeStem;

        return truncatedStem + counterSuffix + safeExtension;
    }

    public static String escapeLikePrefix(String prefix) {
        if (prefix == null || prefix.isEmpty()) {
            return "";
        }
        return prefix
                .replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_");
    }
}
