package vn.edu.hust.kat.storageservice.utils;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.HashSet;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class ZipPathSanitizerTest {

    @Test
    @DisplayName("sanitizeSegment - Ngăn chặn path traversal và ký tự điều khiển")
    void testSanitizeSegment() {
        assertEquals("folder", ZipPathSanitizer.sanitizeSegment(null, "folder"));
        assertEquals("folder", ZipPathSanitizer.sanitizeSegment("   ", "folder"));
        assertEquals("folder", ZipPathSanitizer.sanitizeSegment("..", "folder"));
        assertEquals("folder", ZipPathSanitizer.sanitizeSegment(".", "folder"));
        assertEquals("a_b_c.txt", ZipPathSanitizer.sanitizeSegment("a/b\\c\0\n.txt", "file"));
    }

    @Test
    @DisplayName("buildArchiveFileName - Chuẩn hóa tên file ZIP, giữ UTF-8 và không nhân đôi .zip")
    void testBuildArchiveFileName() {
        assertEquals("Tài liệu Q3.zip", ZipPathSanitizer.buildArchiveFileName("Tài liệu Q3", "download"));
        assertEquals("archive.zip", ZipPathSanitizer.buildArchiveFileName("archive.ZIP", "download"));
        assertEquals("download.zip", ZipPathSanitizer.buildArchiveFileName("...", "download"));
        assertEquals("a_b_c_.zip", ZipPathSanitizer.buildArchiveFileName("a:b*c?", "download"));

        String overlong = "a".repeat(150);
        String result = ZipPathSanitizer.buildArchiveFileName(overlong, "download");
        assertEquals(124, result.length());
        assertTrue(result.endsWith(".zip"));
    }

    @Test
    @DisplayName("deduplicateEntryPath - Khử trùng không phân biệt hoa thường cho file và thư mục")
    void testDeduplicateEntryPath() {
        Set<String> used = new HashSet<>();

        assertEquals("docs/Report.pdf", ZipPathSanitizer.deduplicateEntryPath("docs/Report.pdf", false, used));
        assertEquals("docs/report (1).pdf", ZipPathSanitizer.deduplicateEntryPath("docs/report.pdf", false, used));
        assertEquals("docs/REPORT (2).pdf", ZipPathSanitizer.deduplicateEntryPath("docs/REPORT.pdf", false, used));

        assertEquals("README", ZipPathSanitizer.deduplicateEntryPath("README", false, used));
        assertEquals("README (1)", ZipPathSanitizer.deduplicateEntryPath("README", false, used));

        assertEquals("SubFolder/", ZipPathSanitizer.deduplicateEntryPath("/SubFolder", true, used));
        assertEquals("subfolder (1)/", ZipPathSanitizer.deduplicateEntryPath("subfolder/", true, used));
    }

    @Test
    @DisplayName("buildContentDispositionHeader - Hỗ trợ UTF-8 RFC 5987")
    void testBuildContentDispositionHeader() {
        String header = ZipPathSanitizer.buildContentDispositionHeader("Báo cáo.zip");
        assertTrue(header.startsWith("attachment;"));
        assertTrue(header.contains("filename*="));
        assertTrue(header.contains("UTF-8''"));
    }
}
