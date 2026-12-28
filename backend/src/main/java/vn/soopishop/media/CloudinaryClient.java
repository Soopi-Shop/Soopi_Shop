package vn.soopishop.media;

import com.fasterxml.jackson.annotation.JsonProperty;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.MultipartBodyBuilder;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.nio.charset.StandardCharsets;
import java.time.Duration;

/** Cloudinary Upload API client for Admin catalog images. */
@Component
public class CloudinaryClient {

    private static final Logger log = LoggerFactory.getLogger(CloudinaryClient.class);
    private static final String DEFAULT_API_URL = "https://api.cloudinary.com/v1_1";
    private static final String UPLOAD_FOLDER = "soopi-shop";
    private static final String ALLOWED_FORMATS = "jpg,png,webp";

    private final RestClient restClient;
    private final String cloudName;
    private final boolean configured;

    @Autowired
    public CloudinaryClient(
            @Value("${app.cloudinary.api-url:https://api.cloudinary.com/v1_1}") String apiUrl,
            @Value("${app.cloudinary.cloud-name:}") String cloudName,
            @Value("${app.cloudinary.api-key:}") String apiKey,
            @Value("${app.cloudinary.api-secret:}") String apiSecret) {
        this(apiUrl, cloudName, apiKey, apiSecret, Duration.ofSeconds(3), Duration.ofSeconds(20));
    }

    CloudinaryClient(
            String apiUrl,
            String cloudName,
            String apiKey,
            String apiSecret,
            Duration connectTimeout,
            Duration readTimeout) {
        String normalizedBaseUrl = normalizeBaseUrl(apiUrl);
        this.cloudName = trim(cloudName);
        String trimmedKey = trim(apiKey);
        String trimmedSecret = trim(apiSecret);
        this.configured = !this.cloudName.isEmpty() && !trimmedKey.isEmpty() && !trimmedSecret.isEmpty();

        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(connectTimeout);
        factory.setReadTimeout(readTimeout);

        RestClient.Builder builder = RestClient.builder()
                .baseUrl(normalizedBaseUrl)
                .requestFactory(factory);
        if (this.configured) {
            builder.defaultHeaders(headers -> headers.setBasicAuth(trimmedKey, trimmedSecret, StandardCharsets.UTF_8));
        }
        this.restClient = builder.build();
    }

    public String uploadImage(byte[] bytes, String publicId, String extension, MediaType contentType) {
        if (!configured) {
            log.warn("Cloudinary upload rejected: media storage credentials are not configured");
            throw new BusinessException(ErrorCode.MEDIA_STORAGE_UNAVAILABLE);
        }

        MultipartBodyBuilder bodyBuilder = new MultipartBodyBuilder();
        bodyBuilder.part("file", new NamedByteArrayResource(bytes, publicId + "." + extension))
                .contentType(contentType);
        bodyBuilder.part("public_id", publicId);
        bodyBuilder.part("folder", UPLOAD_FOLDER);
        bodyBuilder.part("allowed_formats", ALLOWED_FORMATS);

        try {
            CloudinaryUploadResponse response = restClient.post()
                    .uri("/{cloudName}/image/upload", cloudName)
                    .contentType(MediaType.MULTIPART_FORM_DATA)
                    .body(bodyBuilder.build())
                    .retrieve()
                    .body(CloudinaryUploadResponse.class);
            String secureUrl = response == null ? null : response.secureUrl();
            if (secureUrl == null || secureUrl.isBlank() || !secureUrl.startsWith("https://")) {
                log.warn("Cloudinary upload returned empty or non-HTTPS secure_url");
                throw new BusinessException(ErrorCode.MEDIA_STORAGE_UNAVAILABLE);
            }
            return secureUrl;
        } catch (BusinessException e) {
            throw e;
        } catch (RestClientResponseException e) {
            int status = e.getStatusCode().value();
            log.warn("Cloudinary upload failed with HTTP status {}", status);
            if (status == HttpStatus.BAD_REQUEST.value()) {
                throw new BusinessException(
                        ErrorCode.VALIDATION_ERROR,
                        "Tệp ảnh bị hỏng hoặc không đọc được, vui lòng chọn ảnh khác",
                        null
                );
            }
            throw new BusinessException(ErrorCode.MEDIA_STORAGE_UNAVAILABLE);
        } catch (RestClientException e) {
            log.warn("Cloudinary upload failed due to transport error: {}", e.getClass().getSimpleName());
            throw new BusinessException(ErrorCode.MEDIA_STORAGE_UNAVAILABLE);
        }
    }

    private static String normalizeBaseUrl(String apiUrl) {
        String trimmed = trim(apiUrl);
        if (trimmed.isEmpty()) {
            return DEFAULT_API_URL;
        }
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed.isEmpty() ? DEFAULT_API_URL : trimmed;
    }

    private static String trim(String value) {
        return value == null ? "" : value.trim();
    }

    private record CloudinaryUploadResponse(@JsonProperty("secure_url") String secureUrl) {}

    private static final class NamedByteArrayResource extends ByteArrayResource {
        private final String filename;

        NamedByteArrayResource(byte[] byteArray, String filename) {
            super(byteArray);
            this.filename = filename;
        }

        @Override
        public String getFilename() {
            return filename;
        }
    }
}
