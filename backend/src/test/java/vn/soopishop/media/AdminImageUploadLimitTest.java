package vn.soopishop.media;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.ImportAutoConfiguration;
import org.springframework.boot.autoconfigure.context.PropertyPlaceholderAutoConfiguration;
import org.springframework.boot.autoconfigure.http.HttpMessageConvertersAutoConfiguration;
import org.springframework.boot.autoconfigure.jackson.JacksonAutoConfiguration;
import org.springframework.boot.autoconfigure.security.servlet.SecurityAutoConfiguration;
import org.springframework.boot.autoconfigure.security.servlet.SecurityFilterAutoConfiguration;
import org.springframework.boot.autoconfigure.web.embedded.EmbeddedWebServerFactoryCustomizerAutoConfiguration;
import org.springframework.boot.autoconfigure.web.servlet.DispatcherServletAutoConfiguration;
import org.springframework.boot.autoconfigure.web.servlet.MultipartAutoConfiguration;
import org.springframework.boot.autoconfigure.web.servlet.ServletWebServerFactoryAutoConfiguration;
import org.springframework.boot.autoconfigure.web.servlet.WebMvcAutoConfiguration;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import vn.soopishop.common.GlobalExceptionHandler;
import vn.soopishop.common.TraceIdFilter;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.security.ClerkJwtAuthenticationConverter;
import vn.soopishop.security.SecurityErrorHandler;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@SpringBootTest(
        classes = AdminImageUploadLimitTest.TestConfig.class,
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT
)
class AdminImageUploadLimitTest {

    private static final int FIVE_MB = 5 * 1024 * 1024;
    private static final int EIGHT_MB = 8 * 1024 * 1024;
    private static final String MOCK_URL = "https://res.cloudinary.com/demo/image/upload/v1/soopi-shop/exact5mb.png";
    private static final byte[] PNG_HEADER = {
            (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A
    };

    @LocalServerPort
    int port;

    @Autowired
    ObjectMapper objectMapper;

    @MockitoBean
    JwtDecoder decoder;

    @MockitoBean
    UserAccountService accounts;

    @MockitoBean
    ImageStorageService imageStorageService;

    private final HttpClient httpClient = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .build();

    @SpringBootConfiguration
    @ImportAutoConfiguration({
            ServletWebServerFactoryAutoConfiguration.class,
            EmbeddedWebServerFactoryCustomizerAutoConfiguration.class,
            DispatcherServletAutoConfiguration.class,
            MultipartAutoConfiguration.class,
            WebMvcAutoConfiguration.class,
            HttpMessageConvertersAutoConfiguration.class,
            JacksonAutoConfiguration.class,
            SecurityAutoConfiguration.class,
            SecurityFilterAutoConfiguration.class,
            PropertyPlaceholderAutoConfiguration.class
    })
    @Import({
            AdminImageController.class,
            GlobalExceptionHandler.class,
            SecurityConfig.class,
            ClerkJwtAuthenticationConverter.class,
            SecurityErrorHandler.class,
            TraceIdFilter.class
    })
    static class TestConfig {
    }

    @BeforeEach
    void setup() {
        when(decoder.decode("admin")).thenReturn(Jwt.withTokenValue("admin")
                .header("alg", "RS256")
                .subject("user_admin")
                .issuedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(60))
                .build());
        User admin = new User();
        admin.setId(1L);
        admin.setRole(User.Role.ADMIN);
        admin.setStatus(User.Status.ACTIVE);
        when(accounts.loadOrProvision("user_admin")).thenReturn(admin);
    }

    @Test
    void uploadExceeding5MbByOneByteReturns400ValidationError() throws Exception {
        HttpResponse<String> response = sendMultipartUpload(FIVE_MB + 1);

        assertThat(response.statusCode()).isEqualTo(400);
        JsonNode json = objectMapper.readTree(response.body());
        assertThat(json.path("success").asBoolean()).isFalse();
        assertThat(json.path("error").path("code").asText()).isEqualTo("VALIDATION_ERROR");
        verifyNoInteractions(imageStorageService);
    }

    @Test
    void uploadOf8MbReturns400ValidationErrorWithoutConnectionReset() throws Exception {
        HttpResponse<String> response = sendMultipartUpload(EIGHT_MB);

        assertThat(response.statusCode()).isEqualTo(400);
        JsonNode json = objectMapper.readTree(response.body());
        assertThat(json.path("success").asBoolean()).isFalse();
        assertThat(json.path("error").path("code").asText()).isEqualTo("VALIDATION_ERROR");
        verifyNoInteractions(imageStorageService);
    }

    @Test
    void uploadOfExactly5MbReturns200() throws Exception {
        when(imageStorageService.uploadImage(any())).thenReturn(MOCK_URL);

        HttpResponse<String> response = sendMultipartUpload(FIVE_MB);

        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode json = objectMapper.readTree(response.body());
        assertThat(json.path("success").asBoolean()).isTrue();
        assertThat(json.path("data").path("url").asText()).isEqualTo(MOCK_URL);
        verify(imageStorageService).uploadImage(any());
    }

    private HttpResponse<String> sendMultipartUpload(int fileSize) throws IOException, InterruptedException {
        String boundary = "----SoopiUploadLimitBoundary";
        byte[] partHeader = ("--" + boundary + "\r\n"
                + "Content-Disposition: form-data; name=\"file\"; filename=\"upload.png\"\r\n"
                + "Content-Type: image/png\r\n\r\n").getBytes(StandardCharsets.UTF_8);
        byte[] partFooter = ("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8);

        byte[] payload = new byte[fileSize];
        System.arraycopy(PNG_HEADER, 0, payload, 0, PNG_HEADER.length);

        ByteArrayOutputStream body = new ByteArrayOutputStream(partHeader.length + payload.length + partFooter.length);
        body.write(partHeader);
        body.write(payload);
        body.write(partFooter);

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/admin/images"))
                .header("Authorization", "Bearer admin")
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()))
                .build();

        return httpClient.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }
}
