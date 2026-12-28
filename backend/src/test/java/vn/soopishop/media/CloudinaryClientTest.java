package vn.soopishop.media;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class CloudinaryClientTest {

    private HttpServer server;
    private String baseUrl;
    private AtomicInteger requestCount;
    private List<CapturedRequest> capturedRequests;
    private AtomicReference<MockResponse> nextResponse;

    private record CapturedRequest(String method, String path, String authorization, String contentType, String body) {}
    private record MockResponse(int status, String body, long delayMs) {}

    @BeforeEach
    void startServer() throws IOException {
        requestCount = new AtomicInteger();
        capturedRequests = new CopyOnWriteArrayList<>();
        nextResponse = new AtomicReference<>(new MockResponse(
                200,
                "{\"secure_url\":\"https://res.cloudinary.com/demo-cloud/image/upload/v1/soopi-shop/img.png\"}",
                0
        ));

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            requestCount.incrementAndGet();
            byte[] reqBytes = exchange.getRequestBody().readAllBytes();
            capturedRequests.add(new CapturedRequest(
                    exchange.getRequestMethod(),
                    exchange.getRequestURI().getPath(),
                    exchange.getRequestHeaders().getFirst("Authorization"),
                    exchange.getRequestHeaders().getFirst("Content-Type"),
                    new String(reqBytes, StandardCharsets.ISO_8859_1)
            ));

            MockResponse mock = nextResponse.get();
            if (mock.delayMs() > 0) {
                try {
                    Thread.sleep(mock.delayMs());
                } catch (InterruptedException ignored) {
                    Thread.currentThread().interrupt();
                }
            }

            byte[] respBytes = mock.body().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(mock.status(), respBytes.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(respBytes);
            }
        });
        server.start();
        baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1_1";
    }

    @AfterEach
    void stopServer() {
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    void sendsExpectedMultipartFieldsPathAndBasicAuthAndUsesSamePublicIdForSameContent() {
        CloudinaryClient client = new CloudinaryClient(
                baseUrl, "demo-cloud", "demo-api-key", "demo-api-secret",
                Duration.ofSeconds(2), Duration.ofSeconds(2)
        );
        ImageStorageService service = new ImageStorageService(client);

        byte[] png = {(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x11, 0x22};
        String expectedPublicId = ImageStorageService.sha256Hex(png);

        String url1 = service.uploadImage(new MockMultipartFile("file", "first.png", "image/png", png));
        String url2 = service.uploadImage(new MockMultipartFile("file", "second.png", "image/png", png));

        assertEquals("https://res.cloudinary.com/demo-cloud/image/upload/v1/soopi-shop/img.png", url1);
        assertEquals(url1, url2);
        assertEquals(2, capturedRequests.size());

        String expectedAuth = "Basic " + Base64.getEncoder()
                .encodeToString("demo-api-key:demo-api-secret".getBytes(StandardCharsets.UTF_8));

        for (CapturedRequest req : capturedRequests) {
            assertEquals("POST", req.method());
            assertEquals("/v1_1/demo-cloud/image/upload", req.path());
            assertEquals(expectedAuth, req.authorization());
            assertTrue(req.contentType().startsWith("multipart/form-data;"));
            assertTrue(req.body().contains("name=\"file\"; filename=\"" + expectedPublicId + ".png\""));
            assertTrue(req.body().contains("name=\"public_id\""));
            assertTrue(req.body().contains(expectedPublicId));
            assertTrue(req.body().contains("name=\"folder\""));
            assertTrue(req.body().contains("soopi-shop"));
            assertTrue(req.body().contains("name=\"allowed_formats\""));
            assertTrue(req.body().contains("jpg,png,webp"));
            assertTrue(!req.body().contains("first.png") && !req.body().contains("second.png"));
        }
    }

    @Test
    void returnsMediaStorageUnavailableOnTimeout() {
        nextResponse.set(new MockResponse(
                200,
                "{\"secure_url\":\"https://res.cloudinary.com/demo-cloud/image/upload/v1/soopi-shop/slow.png\"}",
                500
        ));
        CloudinaryClient client = new CloudinaryClient(
                baseUrl, "demo-cloud", "demo-api-key", "demo-api-secret",
                Duration.ofSeconds(1), Duration.ofMillis(100)
        );

        BusinessException ex = assertThrows(BusinessException.class, () ->
                client.uploadImage(new byte[]{1, 2, 3}, "abc", "png", MediaType.IMAGE_PNG));
        assertEquals(ErrorCode.MEDIA_STORAGE_UNAVAILABLE, ex.code());
    }

    @Test
    void returnsValidationErrorOnHttp400() {
        CloudinaryClient client = new CloudinaryClient(
                baseUrl, "demo-cloud", "demo-api-key", "demo-api-secret",
                Duration.ofSeconds(2), Duration.ofSeconds(2)
        );

        nextResponse.set(new MockResponse(400, "{\"error\":{\"message\":\"Invalid image file\"}}", 0));
        BusinessException ex = assertThrows(BusinessException.class, () ->
                client.uploadImage(new byte[]{1, 2, 3}, "abc", "png", MediaType.IMAGE_PNG));
        assertEquals(ErrorCode.VALIDATION_ERROR, ex.code());
        assertEquals("Tệp ảnh bị hỏng hoặc không đọc được, vui lòng chọn ảnh khác", ex.getMessage());
    }

    @Test
    void returnsMediaStorageUnavailableOnNon400HttpErrors() {
        CloudinaryClient client = new CloudinaryClient(
                baseUrl, "demo-cloud", "demo-api-key", "demo-api-secret",
                Duration.ofSeconds(2), Duration.ofSeconds(2)
        );

        for (int status : List.of(401, 403, 420, 429, 500, 503)) {
            nextResponse.set(new MockResponse(status, "{\"error\":{\"message\":\"Upstream error\"}}", 0));
            BusinessException ex = assertThrows(BusinessException.class, () ->
                    client.uploadImage(new byte[]{1, 2, 3}, "abc", "png", MediaType.IMAGE_PNG));
            assertEquals(ErrorCode.MEDIA_STORAGE_UNAVAILABLE, ex.code(), "Expected MEDIA_STORAGE_UNAVAILABLE for HTTP " + status);
        }
    }

    @Test
    void returnsMediaStorageUnavailableWhenSecureUrlMissingBlankOrNotHttps() {
        CloudinaryClient client = new CloudinaryClient(
                baseUrl, "demo-cloud", "demo-api-key", "demo-api-secret",
                Duration.ofSeconds(2), Duration.ofSeconds(2)
        );

        for (String responseBody : List.of(
                "{}",
                "{\"secure_url\":\"\"}",
                "{\"secure_url\":\"   \"}",
                "{\"secure_url\":\"http://res.cloudinary.com/demo/image/upload/insecure.png\"}"
        )) {
            nextResponse.set(new MockResponse(200, responseBody, 0));
            BusinessException ex = assertThrows(BusinessException.class, () ->
                    client.uploadImage(new byte[]{1, 2, 3}, "abc", "png", MediaType.IMAGE_PNG));
            assertEquals(ErrorCode.MEDIA_STORAGE_UNAVAILABLE, ex.code());
        }
    }

    @Test
    void unconfiguredClientSendsNoHttpRequests() {
        for (String[] creds : List.of(
                new String[]{"", "demo-api-key", "demo-api-secret"},
                new String[]{"demo-cloud", "", "demo-api-secret"},
                new String[]{"demo-cloud", "demo-api-key", ""}
        )) {
            CloudinaryClient client = new CloudinaryClient(
                    baseUrl, creds[0], creds[1], creds[2],
                    Duration.ofSeconds(2), Duration.ofSeconds(2)
            );
            BusinessException ex = assertThrows(BusinessException.class, () ->
                    client.uploadImage(new byte[]{1, 2, 3}, "abc", "png", MediaType.IMAGE_PNG));
            assertEquals(ErrorCode.MEDIA_STORAGE_UNAVAILABLE, ex.code());
        }

        assertEquals(0, requestCount.get());
    }
}
