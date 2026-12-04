package vn.edu.hust.kat.storageservice.dto.request;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RefreshPartUrlsRequest {

    @NotBlank(message = "node_id không được để trống")
    @JsonProperty("node_id")
    @JsonAlias({"nodeId"})
    private String nodeId;

    @NotBlank(message = "upload_id không được để trống")
    @JsonProperty("upload_id")
    @JsonAlias({"uploadId"})
    private String uploadId;

    @NotEmpty(message = "part_numbers không được để trống")
    @JsonProperty("part_numbers")
    @JsonAlias({"partNumbers"})
    private List<Integer> partNumbers;
}
