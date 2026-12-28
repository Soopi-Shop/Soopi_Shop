package vn.soopishop.media;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.GlobalExceptionHandler;
import vn.soopishop.common.TraceIdFilter;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.security.ClerkJwtAuthenticationConverter;
import vn.soopishop.security.SecurityErrorHandler;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.verify.DatabaseVerifier;

import java.time.Instant;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(AdminImageController.class)
@Import({
        SecurityConfig.class,
        ClerkJwtAuthenticationConverter.class,
        SecurityErrorHandler.class,
        GlobalExceptionHandler.class,
        TraceIdFilter.class
})
class AdminImageControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean ImageStorageService imageStorageService;
    @MockitoBean DatabaseSeeder seeder;
    @MockitoBean DatabaseVerifier verifier;

    private static final byte[] VALID_PNG = new byte[]{
            (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00
    };

    @BeforeEach
    void setup() {
        for (User.Role role : User.Role.values()) {
            String token = role.name().toLowerCase();
            when(decoder.decode(token)).thenReturn(Jwt.withTokenValue(token)
                    .header("alg", "RS256")
                    .subject("user_" + token)
                    .issuedAt(Instant.now())
                    .expiresAt(Instant.now().plusSeconds(60))
                    .build());
            User user = new User();
            user.setId(1L);
            user.setRole(role);
            user.setStatus(User.Status.ACTIVE);
            when(accounts.loadOrProvision("user_" + token)).thenReturn(user);
        }
    }

    @Test
    void rejectsUnauthenticatedCustomerAndStaffWithoutCallingService() throws Exception {
        for (String token : List.of("", "customer", "staff")) {
            MockMultipartFile file = new MockMultipartFile("file", "cpu.png", "image/png", VALID_PNG);
            var request = multipart("/api/v1/admin/images").file(file);
            if (!token.isEmpty()) {
                request.header("Authorization", "Bearer " + token);
            }
            mvc.perform(request).andExpect(status().is(token.isEmpty() ? 401 : 403));
        }
        verifyNoInteractions(imageStorageService);
    }

    @Test
    void adminCanUploadImageAndReceivesHttpsUrl() throws Exception {
        when(imageStorageService.uploadImage(any()))
                .thenReturn("https://res.cloudinary.com/demo/image/upload/v1/soopi-shop/abc123.png");

        MockMultipartFile file = new MockMultipartFile("file", "cpu.png", "image/png", VALID_PNG);
        mvc.perform(multipart("/api/v1/admin/images")
                        .file(file)
                        .header("Authorization", "Bearer admin"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.url").value("https://res.cloudinary.com/demo/image/upload/v1/soopi-shop/abc123.png"));

        verify(imageStorageService).uploadImage(any());
    }

    @Test
    void missingFilePartReturns400ValidationError() throws Exception {
        MockMultipartFile wrongPart = new MockMultipartFile("image", "cpu.png", "image/png", VALID_PNG);
        mvc.perform(multipart("/api/v1/admin/images")
                        .file(wrongPart)
                        .header("Authorization", "Bearer admin"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        verifyNoInteractions(imageStorageService);
    }

    @Test
    void wrongContentTypeReturns400ValidationError() throws Exception {
        mvc.perform(post("/api/v1/admin/images")
                        .header("Authorization", "Bearer admin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"file\":\"not-multipart\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        verifyNoInteractions(imageStorageService);
    }

    @Test
    void mediaStorageUnavailableMapsTo503() throws Exception {
        when(imageStorageService.uploadImage(any()))
                .thenThrow(new BusinessException(ErrorCode.MEDIA_STORAGE_UNAVAILABLE));

        MockMultipartFile file = new MockMultipartFile("file", "cpu.png", "image/png", VALID_PNG);
        mvc.perform(multipart("/api/v1/admin/images")
                        .file(file)
                        .header("Authorization", "Bearer admin"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("MEDIA_STORAGE_UNAVAILABLE"))
                .andExpect(jsonPath("$.error.message").value("Chưa thể tải ảnh lên, vui lòng dùng địa chỉ ảnh hoặc thử lại sau"));
    }
}
