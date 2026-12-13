package vn.edu.hust.kat.storageservice.dto.response;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MultipartCompletedPartDto {

    @NotNull(message = "part_number không được để trống")
    @Min(value = 1, message = "part_number phải >= 1")
    @JsonProperty("part_number")
    @JsonAlias({"partNumber"})
    private Integer partNumber;

    @NotBlank(message = "etag không được để trống")
    @JsonProperty("etag")
    private String etag;

    @JsonProperty("size")
    private Long size;
}
