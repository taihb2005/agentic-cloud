package vn.edu.hust.kat.common.logging;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.hust.kat.common.api.response.ApiResponse;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ServletEcsLoggingFilterTest {

    @RestController
    static class TestController {
        @GetMapping("/test/error-200")
        ResponseEntity<ApiResponse<Void>> errorInside200() {
            return ResponseEntity.ok(ApiResponse.error("Bad input", HttpStatus.BAD_REQUEST));
        }

        @GetMapping("/test/mdc-check")
        ResponseEntity<ApiResponse<Map<String, String>>> inspectMdc() {
            return ResponseEntity.ok(ApiResponse.success(Map.of(
                    "traceId", String.valueOf(MDC.get(EcsLogFields.TRACE_ID)),
                    "requestId", String.valueOf(MDC.get(EcsLogFields.HTTP_REQUEST_ID)),
                    "userId", String.valueOf(MDC.get(EcsLogFields.USER_ID))
            )));
        }
    }

    @AfterEach
    void cleanMdc() {
        MDC.clear();
    }

    @Test
    void filter_CapturesApiResponseCodeAndClearsMdcAfterRequest() throws Exception {
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(new TestController())
                .setControllerAdvice(new ApiResponseLoggingAdvice())
                .addFilters(new ServletEcsLoggingFilter())
                .build();

        MvcResult result = mockMvc.perform(get("/test/error-200")
                        .header(EcsLogFields.HEADER_REQUEST_ID, "req-test-400")
                        .header(EcsLogFields.HEADER_TRACE_ID, "0123456789abcdef0123456789abcdef")
                        .header(EcsLogFields.HEADER_USER_ID, "user-42"))
                .andExpect(status().isOk())
                .andExpect(header().string(EcsLogFields.HEADER_REQUEST_ID, "req-test-400"))
                .andExpect(header().string(EcsLogFields.HEADER_TRACE_ID, "0123456789abcdef0123456789abcdef"))
                .andReturn();

        assertEquals(400, result.getRequest().getAttribute(ApiResponseLoggingAdvice.ATTR_API_CODE));
        assertEquals(Boolean.FALSE, result.getRequest().getAttribute(ApiResponseLoggingAdvice.ATTR_API_SUCCESS));
        assertTrue(MDC.getCopyOfContextMap() == null || MDC.getCopyOfContextMap().isEmpty());
    }

    @Test
    void filter_PopulatesMdcDuringControllerExecutionAndCleansUpAfter() throws Exception {
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(new TestController())
                .setControllerAdvice(new ApiResponseLoggingAdvice())
                .addFilters(new ServletEcsLoggingFilter())
                .build();

        MvcResult result = mockMvc.perform(get("/test/mdc-check")
                        .header(EcsLogFields.HEADER_USER_ID, "user-99"))
                .andExpect(status().isOk())
                .andExpect(header().exists(EcsLogFields.HEADER_REQUEST_ID))
                .andExpect(header().exists(EcsLogFields.HEADER_TRACE_ID))
                .andReturn();

        String body = result.getResponse().getContentAsString();
        assertTrue(body.contains("\"userId\":\"user-99\""));
        assertEquals(200, result.getRequest().getAttribute(ApiResponseLoggingAdvice.ATTR_API_CODE));
        assertEquals(Boolean.TRUE, result.getRequest().getAttribute(ApiResponseLoggingAdvice.ATTR_API_SUCCESS));
        assertTrue(MDC.getCopyOfContextMap() == null || MDC.getCopyOfContextMap().isEmpty());
    }
}
