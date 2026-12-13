package vn.edu.hust.kat.storageservice.service;

import io.minio.*;
import io.minio.errors.ErrorResponseException;
import io.minio.messages.Item;
import io.minio.messages.ListPartsResult;
import io.minio.messages.Part;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import vn.edu.hust.kat.storageservice.config.MinioProperties;
import vn.edu.hust.kat.storageservice.dto.response.MinioObjectResponse;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

@Service

@Slf4j
public class MinioStorageService {

    private final MinioClient internalMinioClient;
    private final MinioClient publicMinioClient;
    private final MinioAsyncClient internalMinioAsyncClient;
    private final MinioProperties minioProperties;

    public MinioStorageService(
            @Qualifier("internalMinioClient")
            MinioClient internalMinioClient,

            @Qualifier("publicMinioClient")
            MinioClient publicMinioClient,

            @Qualifier("internalMinioAsyncClient")
            MinioAsyncClient internalMinioAsyncClient,

            MinioProperties minioProperties
    ) {
        this.internalMinioClient = internalMinioClient;
        this.publicMinioClient = publicMinioClient;
        this.internalMinioAsyncClient = internalMinioAsyncClient;
        this.minioProperties = minioProperties;
    }

    /**
     * Khởi tạo folder storagePrefix trên MinIO và trả về s3ObjectKey sau khi thành công.
     * @param bucketName tên của bucket đang muốn khởi tạo folder
     * @param storagePrefix tiền tố của user khi khởi tạo storage'
     */
    public MinioObjectResponse createDirectory(String bucketName, String storagePrefix) {
        // Sinh key phẳng: có dạng user/<user_id>/random_uuid
        String normalizedPrefix = (storagePrefix.endsWith("/") ? storagePrefix : storagePrefix + "/");

        String objectKey = normalizedPrefix + UUID.randomUUID() + "/";

        try {
            // Đẩy 1 object rỗng (0-byte) lên MinIO
            ObjectWriteResponse response = internalMinioClient.putObject(
                    PutObjectArgs.builder()
                            .bucket(bucketName)
                            .object(objectKey)
                            .stream(new ByteArrayInputStream(new byte[0]), 0L, -1L)
                            .contentType("application/x-directory")
                            .build()
            );

            return MinioObjectResponse.builder()
                    .bucketName(bucketName)
                    .objectKey(objectKey)
                    .etag(response.etag())
                    .build();
        } catch (Exception e) {
            throw new RuntimeException("Không thể tạo thư mục vật lý trên MinIO: " + e.getMessage(), e);
        }
    }

    public MinioObjectResponse getObjectMetadata(String bucketName, String objectKey) {
        String normalizedKey = normalizeFolderKey(objectKey);

        try {
            StatObjectResponse statObject = internalMinioClient.statObject(
                    StatObjectArgs.builder()
                            .bucket(bucketName)
                            .object(normalizedKey)
                            .build()
            );

            return MinioObjectResponse.builder()
                    .bucketName(statObject.bucket())
                    .objectKey(statObject.object())
                    .size(statObject.size())
                    .etag(statObject.etag())
                    .contentType(statObject.contentType())
                    .build();
        } catch (Exception e) {
            log.error("Lỗi khi lấy metadata trên MinIO cho bucket={}, objectKey={}", bucketName, normalizedKey, e);
            throw new RuntimeException("Không thể lây metadata của object");
        }
    }

    public String readObjectContent(String bucketName, String objectKey) {
        if (bucketName == null || bucketName.isBlank() || objectKey == null || objectKey.isBlank()) {
            throw new IllegalArgumentException("Bucket hoặc objectKey không hợp lệ");
        }
        try (InputStream stream = internalMinioClient.getObject(
                GetObjectArgs.builder()
                        .bucket(bucketName)
                        .object(objectKey)
                        .build()
        )) {
            byte[] bytes = stream.readNBytes(1024 * 1024); // Giới hạn đọc tối đa 1MB nội dung văn bản
            return new String(bytes, StandardCharsets.UTF_8);
        } catch (Exception e) {
            log.error("Lỗi khi đọc nội dung object trên MinIO cho bucket={}, objectKey={}", bucketName, objectKey, e);
            throw new RuntimeException("Không thể đọc nội dung tệp tin trên MinIO: " + e.getMessage(), e);
        }
    }

    /**
     * Mở InputStream để đọc trực tiếp dữ liệu object từ MinIO theo từng chunk.
     * Người gọi phải tự đóng InputStream (try-with-resources) sau khi sử dụng.
     */
    public Optional<InputStream> openObjectStreamIfExists(String bucketName, String objectKey) {
        if (bucketName == null || bucketName.isBlank() || objectKey == null || objectKey.isBlank()) {
            return Optional.empty();
        }
        try {
            InputStream stream = internalMinioClient.getObject(
                    GetObjectArgs.builder()
                            .bucket(bucketName)
                            .object(objectKey)
                            .build()
            );
            return Optional.of(stream);
        } catch (ErrorResponseException e) {
            String code = e.errorResponse() != null ? e.errorResponse().code() : null;
            if ("NoSuchKey".equals(code) || "NoSuchBucket".equals(code)) {
                log.warn("Object không tồn tại trên MinIO khi stream ZIP: bucket={}, key={}", bucketName, objectKey);
                return Optional.empty();
            }
            log.error("Lỗi ErrorResponse từ MinIO khi mở stream cho bucket={}, objectKey={}, code={}",
                    bucketName, objectKey, code, e);
            throw new RuntimeException("Lỗi đọc object từ MinIO: " + e.getMessage(), e);
        } catch (Exception e) {
            log.error("Lỗi khi mở stream object trên MinIO cho bucket={}, objectKey={}", bucketName, objectKey, e);
            throw new RuntimeException("Không thể mở stream object từ MinIO: " + e.getMessage(), e);
        }
    }

    public void deleteObject(String bucketName, String objectKey) {
        if (bucketName == null || objectKey == null || objectKey.isBlank()) {
            return;
        }
        try {
            internalMinioClient.removeObject(
                    RemoveObjectArgs.builder()
                            .bucket(bucketName)
                            .object(objectKey)
                            .build()
            );
            log.info("Đã xóa object trên MinIO: bucket={}, key={}", bucketName, objectKey);
        } catch (Exception ex) {
            log.error("Lỗi khi xóa object '{}' trên bucket '{}'", objectKey, bucketName, ex);
            throw new RuntimeException("Lỗi khi xóa object trên MinIO: " + ex.getMessage(), ex);
        }
    }

    /**
     * Hàm dọn dẹp khi quá trình lưu metadata vào DB thất bại sau khi đã tạo trên MinIO.
     */
    public void deleteObjectSilently(String bucketName, String objectKey) {
        if (objectKey == null || objectKey.isBlank()) {
            return;
        }
        try {
            internalMinioClient.removeObject(
                    RemoveObjectArgs.builder()
                            .bucket(bucketName)
                            .object(objectKey)
                            .build()
            );
            log.info("Đã hoàn tác (xóa) object rác trên MinIO: bucket={}, key={}", bucketName, objectKey);
        } catch (Exception ex) {
            log.warn("Không thể xóa object '{}' trên bucket '{}' khi rollback", objectKey, bucketName, ex);
        }
    }

    /**
     * Liệt kê toàn bộ object keys nằm dưới một prefix trên MinIO (đệ quy).
     */
    public List<String> listObjectKeysByPrefix(String bucketName, String prefix) {
        if (bucketName == null || bucketName.isBlank() || prefix == null || prefix.isBlank()) {
            return Collections.emptyList();
        }
        String normalizedPrefix = normalizeFolderKey(prefix);
        List<String> keys = new ArrayList<>();
        try {
            Iterable<Result<Item>> results = internalMinioClient.listObjects(
                    ListObjectsArgs.builder()
                            .bucket(bucketName)
                            .prefix(normalizedPrefix)
                            .recursive(true)
                            .build()
            );
            for (Result<Item> result : results) {
                Item item = result.get();
                if (item != null && item.objectName() != null && !item.objectName().isBlank()) {
                    keys.add(item.objectName());
                }
            }
        } catch (Exception ex) {
            log.warn("Không thể liệt kê các object trên MinIO với bucket={}, prefix={}", bucketName, normalizedPrefix, ex);
        }
        return keys;
    }

    /**
     * Sinh Presigned URL với quyền PUT để client tải file trực tiếp lên MinIO.
     * @param bucketName tên bucket
     * @param objectKey đường dẫn lưu file trên MinIO
     * @param expirySeconds hạn của url
     * @return Presigned URL
     */
    public String generatePresignedUploadUrl(String bucketName, String objectKey, int expirySeconds) {
        try {
            ensureBucketExists(bucketName);

            return publicMinioClient.getPresignedObjectUrl(
                    GetPresignedObjectUrlArgs.builder()
                            .method(Http.Method.PUT)
                            .bucket(bucketName)
                            .object(objectKey)
                            .expiry(expirySeconds, TimeUnit.SECONDS)
                            .build()
            );
        } catch (Exception e) {
            log.error("Lỗi khi tạo presigned upload URL cho bucket={}, key={}", bucketName, objectKey, e);
            throw new RuntimeException("Không thể tạo URL tải lên cho file: " + e.getMessage(), e);
        }
    }

    /**
     * Khởi tạo phiên Multipart Upload trên MinIO và trả về uploadId.
     */
    public String createMultipartUpload(String bucketName, String objectKey, String contentType) {
        try {
            ensureBucketExists(bucketName);
            CreateMultipartUploadArgs.Builder builder = CreateMultipartUploadArgs.builder()
                    .bucket(bucketName)
                    .object(objectKey);
            if (contentType != null && !contentType.isBlank()) {
                builder.headers(new Http.Headers("Content-Type", contentType));
            }
            CreateMultipartUploadResponse response = internalMinioAsyncClient.createMultipartUpload(builder.build()).get();
            return response.result().uploadId();
        } catch (Exception e) {
            log.error("Lỗi khi khởi tạo multipart upload cho bucket={}, key={}", bucketName, objectKey, e);
            throw new RuntimeException("Không thể khởi tạo phiên tải lên phân mảnh: " + e.getMessage(), e);
        }
    }

    /**
     * Sinh Presigned PUT URL cho một part cụ thể trong phiên Multipart Upload.
     */
    public String generatePresignedPartUploadUrl(
            String bucketName,
            String objectKey,
            String uploadId,
            int partNumber,
            int expirySeconds
    ) {
        try {
            return publicMinioClient.getPresignedObjectUrl(
                    GetPresignedObjectUrlArgs.builder()
                            .method(Http.Method.PUT)
                            .bucket(bucketName)
                            .object(objectKey)
                            .expiry(expirySeconds, TimeUnit.SECONDS)
                            .extraQueryParams(Map.of(
                                    "uploadId", uploadId,
                                    "partNumber", String.valueOf(partNumber)
                            ))
                            .build()
            );
        } catch (Exception e) {
            log.error("Lỗi khi tạo presigned part URL cho bucket={}, key={}, uploadId={}, part={}",
                    bucketName, objectKey, uploadId, partNumber, e);
            throw new RuntimeException("Không thể tạo URL tải lên cho phần " + partNumber + ": " + e.getMessage(), e);
        }
    }

    /**
     * Liệt kê các part đã được tải lên MinIO cho một phiên Multipart Upload.
     * Trả về Optional.empty() nếu phiên không tồn tại hoặc đã hết hạn (NoSuchUpload).
     */
    public Optional<List<UploadedPartInfo>> listUploadedParts(String bucketName, String objectKey, String uploadId) {
        try {
            List<UploadedPartInfo> allParts = new ArrayList<>();
            Integer partNumberMarker = 0;
            while (true) {
                ListPartsArgs listArgs = ListPartsArgs.builder()
                        .bucket(bucketName)
                        .uploadId(uploadId)
                        .maxParts(1000)
                        .partNumberMarker(partNumberMarker)
                        .build();
                java.lang.reflect.Field objectNameField = ObjectArgs.class.getDeclaredField("objectName");
                objectNameField.setAccessible(true);
                objectNameField.set(listArgs, objectKey);

                ListPartsResponse response = internalMinioAsyncClient.listParts(listArgs).get();
                ListPartsResult result = response.result();
                if (result.parts() != null) {
                    for (Part part : result.parts()) {
                        allParts.add(new UploadedPartInfo(part.partNumber(), part.etag(), part.partSize()));
                    }
                }
                if (!result.isTruncated()) {
                    break;
                }
                partNumberMarker = result.nextPartNumberMarker();
            }
            return Optional.of(allParts);
        } catch (Exception e) {
            Throwable cause = e.getCause() != null ? e.getCause() : e;
            if (cause instanceof ErrorResponseException ere && ere.errorResponse() != null) {
                String code = ere.errorResponse().code();
                if ("NoSuchUpload".equals(code) || "NoSuchKey".equals(code)) {
                    log.info("Phiên multipart không còn tồn tại trên MinIO: uploadId={}, code={}", uploadId, code);
                    return Optional.empty();
                }
            }
            log.warn("Không thể liệt kê parts cho uploadId={}: {}", uploadId, e.getMessage());
            return Optional.empty();
        }
    }

    /**
     * Hoàn tất phiên Multipart Upload để MinIO ghép các part thành object hoàn chỉnh.
     */
    public String completeMultipartUpload(String bucketName, String objectKey, String uploadId, List<Part> parts) {
        try {
            Part[] partArray = parts.toArray(new Part[0]);
            ObjectWriteResponse response = internalMinioAsyncClient.completeMultipartUpload(
                    CompleteMultipartUploadArgs.builder()
                            .bucket(bucketName)
                            .object(objectKey)
                            .uploadId(uploadId)
                            .parts(partArray)
                            .build()
            ).get();
            return response.etag();
        } catch (Exception e) {
            log.error("Lỗi khi ghép mảnh multipart uploadId={} cho bucket={}, key={}", uploadId, bucketName, objectKey, e);
            throw new RuntimeException("Không thể hoàn tất ghép mảnh tệp tin: " + e.getMessage(), e);
        }
    }

    /**
     * Hủy phiên Multipart Upload và dọn dẹp các part đã tải lên trên MinIO.
     */
    public void abortMultipartUpload(String bucketName, String objectKey, String uploadId) {
        if (uploadId == null || uploadId.isBlank()) {
            return;
        }
        try {
            internalMinioAsyncClient.abortMultipartUpload(
                    AbortMultipartUploadArgs.builder()
                            .bucket(bucketName)
                            .object(objectKey)
                            .uploadId(uploadId)
                            .build()
            ).get();
            log.info("Đã hủy phiên multipart uploadId={} trên MinIO (bucket={}, key={})", uploadId, bucketName, objectKey);
        } catch (Exception e) {
            log.warn("Không thể hủy phiên multipart uploadId={} trên MinIO: {}", uploadId, e.getMessage());
        }
    }

    /**
     * Sinh Presigned URL với quyền GET để client tải file trực tiếp từ MinIO.
     * @param bucketName tên bucket
     * @param objectKey đường dẫn object trên MinIO
     * @param expirySeconds hạn của url
     * @return Presigned URL
     */
    public String generatePresignedDownloadUrl(String bucketName, String objectKey, int expirySeconds) {
        return generatePresignedDownloadUrl(bucketName, objectKey, expirySeconds, null, false);
    }

    /**
     * Sinh Presigned URL với quyền GET và tùy chọn ép buộc Content-Disposition (attachment để tải về, inline để preview).
     */
    public String generatePresignedDownloadUrl(String bucketName, String objectKey, int expirySeconds, String fileName, boolean isAttachment) {
        try {
            GetPresignedObjectUrlArgs.Builder builder = GetPresignedObjectUrlArgs.builder()
                    .method(Http.Method.GET)
                    .bucket(bucketName)
                    .object(objectKey)
                    .expiry(expirySeconds, TimeUnit.SECONDS);

            if (fileName != null && !fileName.isBlank()) {
                java.util.Map<String, String> queryParams = new java.util.HashMap<>();
                String disposition = isAttachment ? "attachment" : "inline";
                // Đảm bảo escape dấu nháy kép trong fileName
                String safeFileName = fileName.replace("\"", "\\\"");
                queryParams.put("response-content-disposition", disposition + "; filename=\"" + safeFileName + "\"");
                builder.extraQueryParams(queryParams);
            }

            return publicMinioClient.getPresignedObjectUrl(builder.build());
        } catch (Exception e) {
            log.error("Lỗi khi tạo presigned download URL cho bucket={}, key={}", bucketName, objectKey, e);
            throw new RuntimeException("Không thể tạo URL tải xuống cho file: " + e.getMessage(), e);
        }
    }

    /**
     * Kiểm tra xem object có thực sự tồn tại trên MinIO hay không.
     */
    public boolean doesObjectExist(String bucketName, String objectKey) {
        if (bucketName == null || objectKey == null || objectKey.isBlank()) {
            return false;
        }
        try {
            internalMinioClient.statObject(
                    StatObjectArgs.builder()
                            .bucket(bucketName)
                            .object(objectKey)
                            .build()
            );
            return true;
        } catch (ErrorResponseException e) {
            String code = e.errorResponse().code();
            if ("NoSuchKey".equals(code) || "NoSuchBucket".equals(code)) {
                return false;
            }
            log.warn("Lỗi kiểm tra object trên MinIO: bucket={}, key={}, code={}", bucketName, objectKey, code);
            return false;
        } catch (Exception e) {
            log.warn("Ngoại lệ khi kiểm tra object trên MinIO: bucket={}, key={}", bucketName, objectKey, e);
            return false;
        }
    }


    private void ensureBucketExists(String bucketName) throws Exception {
        boolean found = internalMinioClient.bucketExists(
                BucketExistsArgs.builder().bucket(bucketName).build()
        );
        if (!found) {
            internalMinioClient.makeBucket(
                    MakeBucketArgs.builder().bucket(bucketName).build()
            );
            log.info("Đã tạo mới bucket '{}' trên MinIO", bucketName);
        }
    }

    private String normalizeFolderKey(String prefix) {
        String cleaned = prefix.trim();
        return cleaned.endsWith("/") ? cleaned : cleaned + "/";
    }

    public record UploadedPartInfo(int partNumber, String etag, long size) {}
}
