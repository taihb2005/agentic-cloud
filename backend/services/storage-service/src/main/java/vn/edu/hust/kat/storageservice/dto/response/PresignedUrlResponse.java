package vn.edu.hust.kat.storageservice.dto.response;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonFormat;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@JsonInclude(JsonInclude.Include.NON_NULL)
public class PresignedUrlResponse {

    @JsonProperty("node_id")
    private String nodeId;

    @JsonProperty("name")
    private String name;

    @JsonProperty("original_name")
    private String originalName;

    @JsonProperty("renamed")
    private Boolean renamed;

    @JsonProperty("url")
    private String url;

    @JsonProperty("instant_uploaded")
    private Boolean instantUploaded;

    @JsonProperty("expires_at")
    @JsonFormat(shape = JsonFormat.Shape.STRING, pattern = "yyyy-MM-dd'T'HH:mm:ss'Z'", timezone = "UTC")
    private Instant expiresAt;

    @JsonProperty("is_multipart")
    private Boolean isMultipart;

    @JsonProperty("upload_id")
    private String uploadId;

    @JsonProperty("part_size")
    private Long partSize;

    @JsonProperty("total_parts")
    private Integer totalParts;

    @JsonProperty("parts")
    private List<MultipartPartUrlResponse> parts;

    @JsonProperty("uploaded_parts")
    private List<MultipartCompletedPartDto> uploadedParts;
}
