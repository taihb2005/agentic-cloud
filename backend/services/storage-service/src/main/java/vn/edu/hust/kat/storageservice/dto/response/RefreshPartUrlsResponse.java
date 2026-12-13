package vn.edu.hust.kat.storageservice.dto.response;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RefreshPartUrlsResponse {

    @JsonProperty("node_id")
    private String nodeId;

    @JsonProperty("upload_id")
    private String uploadId;

    @JsonProperty("parts")
    private List<MultipartPartUrlResponse> parts;
}
