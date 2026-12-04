package vn.edu.hust.kat.storageservice.dto.request;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.NotBlank;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AbortMultipartUploadRequest {

    @NotBlank(message = "node_id không được để trống")
    @JsonProperty("node_id")
    @JsonAlias({"nodeId"})
    private String nodeId;

    @NotBlank(message = "upload_id không được để trống")
    @JsonProperty("upload_id")
    @JsonAlias({"uploadId"})
    private String uploadId;
}
