package vn.edu.hust.kat.storageservice.dto.request;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DownloadZipRequest {

    @NotEmpty(message = "Danh sách node_ids không được để trống")
    @Size(max = 100, message = "Tối đa 100 mục trong một yêu cầu tải nén")
    @JsonProperty("node_ids")
    @JsonAlias({"nodeIds"})
    private List<@NotBlank(message = "node_id không được để trống") String> nodeIds;

    @Size(max = 120, message = "Tên tệp nén không được vượt quá 120 ký tự")
    @JsonProperty("archive_name")
    @JsonAlias({"archiveName"})
    private String archiveName;
}
