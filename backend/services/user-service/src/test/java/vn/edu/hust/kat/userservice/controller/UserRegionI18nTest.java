package vn.edu.hust.kat.userservice.controller;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.edu.hust.kat.common.api.exception.BadRequestException;
import vn.edu.hust.kat.userservice.dto.response.AuthResponse;
import vn.edu.hust.kat.userservice.exception.GlobalExceptionHandler;
import vn.edu.hust.kat.userservice.service.AuthService;

import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class UserRegionI18nTest {

    private MockMvc mockMvc;

    @Mock
    private AuthService authService;

    @InjectMocks
    private AuthController authController;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(authController)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void login_LocalizesSuccessMessageByRegion() throws Exception {
        AuthResponse response = AuthResponse.builder()
                .accessToken("acc")
                .refreshToken("ref")
                .userId(UUID.randomUUID())
                .username("alice")
                .build();
        when(authService.login(any())).thenReturn(response);

        mockMvc.perform(post("/user-service/auth/login")
                        .header("CF-IPCountry", "VN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"alice\",\"password\":\"secret123\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.message").value("Đăng nhập thành công"));

        mockMvc.perform(post("/user-service/auth/login")
                        .header("CF-IPCountry", "US")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"alice\",\"password\":\"secret123\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.message").value("Login successful"));
    }

    @Test
    void refresh_LocalizesExceptionByRegion() throws Exception {
        when(authService.refresh(any())).thenThrow(new BadRequestException("user.auth.invalid_token"));

        mockMvc.perform(post("/user-service/auth/refresh")
                        .header("X-Timezone", "Asia/Ho_Chi_Minh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"refreshToken\":\"bad\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error").value("Token không hợp lệ"));

        mockMvc.perform(post("/user-service/auth/refresh")
                        .header("X-Timezone", "America/New_York")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"refreshToken\":\"bad\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error").value("Invalid token"));
    }
}
