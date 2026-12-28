package vn.soopishop.media;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class ImageStorageServiceTest {

    private CloudinaryClient cloudinaryClient;
    private ImageStorageService service;

    @BeforeEach
    void setUp() {
        cloudinaryClient = mock(CloudinaryClient.class);
        service = new ImageStorageService(cloudinaryClient);
    }

    private static byte[] jpegBytes(int totalLength) {
        byte[] bytes = new byte[Math.max(totalLength, 4)];
        bytes[0] = (byte) 0xFF;
        bytes[1] = (byte) 0xD8;
        bytes[2] = (byte) 0xFF;
        bytes[3] = (byte) 0xE0;
        return bytes;
    }

    private static byte[] pngBytes(int totalLength) {
        byte[] bytes = new byte[Math.max(totalLength, 8)];
        byte[] sig = {(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A};
        System.arraycopy(sig, 0, bytes, 0, sig.length);
        return bytes;
    }

    private static byte[] webpBytes(int totalLength) {
        byte[] bytes = new byte[Math.max(totalLength, 12)];
        bytes[0] = 'R';
        bytes[1] = 'I';
        bytes[2] = 'F';
        bytes[3] = 'F';
        bytes[8] = 'W';
        bytes[9] = 'E';
        bytes[10] = 'B';
        bytes[11] = 'P';
        return bytes;
    }

    @Test
    void acceptsValidJpegPngAndWebpIgnoringClientFilenameAndContentType() {
        when(cloudinaryClient.uploadImage(any(), anyString(), anyString(), any()))
                .thenReturn("https://res.cloudinary.com/demo/image/upload/soopi-shop/ok.jpg");

        byte[] jpeg = jpegBytes(16);
        MockMultipartFile jpegFile = new MockMultipartFile("file", "weird.txt", "text/plain", jpeg);
        assertEquals("https://res.cloudinary.com/demo/image/upload/soopi-shop/ok.jpg", service.uploadImage(jpegFile));
        verify(cloudinaryClient).uploadImage(eq(jpeg), eq(ImageStorageService.sha256Hex(jpeg)), eq("jpg"), eq(MediaType.IMAGE_JPEG));

        byte[] png = pngBytes(24);
        MockMultipartFile pngFile = new MockMultipartFile("file", "anything.bin", "application/octet-stream", png);
        service.uploadImage(pngFile);
        verify(cloudinaryClient).uploadImage(eq(png), eq(ImageStorageService.sha256Hex(png)), eq("png"), eq(MediaType.IMAGE_PNG));

        byte[] webp = webpBytes(32);
        MockMultipartFile webpFile = new MockMultipartFile("file", "photo.jpg", "image/jpeg", webp);
        service.uploadImage(webpFile);
        verify(cloudinaryClient).uploadImage(eq(webp), eq(ImageStorageService.sha256Hex(webp)), eq("webp"), eq(MediaType.parseMediaType("image/webp")));
    }

    @Test
    void sameContentWithDifferentFilenamesProducesSameSha256PublicId() {
        when(cloudinaryClient.uploadImage(any(), anyString(), anyString(), any()))
                .thenReturn("https://res.cloudinary.com/demo/image/upload/soopi-shop/same.png");

        byte[] content = pngBytes(64);
        service.uploadImage(new MockMultipartFile("file", "first-name.png", "image/png", content));
        service.uploadImage(new MockMultipartFile("file", "completely-different.png", "image/png", content));

        ArgumentCaptor<String> idCaptor = ArgumentCaptor.forClass(String.class);
        verify(cloudinaryClient, org.mockito.Mockito.times(2))
                .uploadImage(any(), idCaptor.capture(), eq("png"), eq(MediaType.IMAGE_PNG));

        String firstId = idCaptor.getAllValues().get(0);
        String secondId = idCaptor.getAllValues().get(1);
        assertEquals(firstId, secondId);
        assertEquals(64, firstId.length());
        assertTrue(firstId.matches("[0-9a-f]{64}"));
    }

    @Test
    void rejectsGifEvenWithPngExtensionAndContentType() {
        byte[] gif = "GIF89a\u0001\u0000\u0001\u0000".getBytes(StandardCharsets.ISO_8859_1);
        MockMultipartFile file = new MockMultipartFile("file", "anim.png", "image/png", gif);

        BusinessException ex = assertThrows(BusinessException.class, () -> service.uploadImage(file));
        assertEquals(ErrorCode.VALIDATION_ERROR, ex.code());
        assertTrue(ex.getMessage().contains("Định dạng"));
        verifyNoInteractions(cloudinaryClient);
    }

    @Test
    void rejectsPlainTextRenamedToPng() {
        byte[] text = "hello world not a png".getBytes(StandardCharsets.UTF_8);
        MockMultipartFile file = new MockMultipartFile("file", "fake.png", "image/png", text);

        BusinessException ex = assertThrows(BusinessException.class, () -> service.uploadImage(file));
        assertEquals(ErrorCode.VALIDATION_ERROR, ex.code());
        assertTrue(ex.getMessage().contains("Định dạng"));
        verifyNoInteractions(cloudinaryClient);
    }

    @Test
    void rejectsEmptyFile() {
        MockMultipartFile empty = new MockMultipartFile("file", "empty.png", "image/png", new byte[0]);

        BusinessException ex = assertThrows(BusinessException.class, () -> service.uploadImage(empty));
        assertEquals(ErrorCode.VALIDATION_ERROR, ex.code());
        assertTrue(ex.getMessage().contains("trống"));
        verifyNoInteractions(cloudinaryClient);
    }

    @Test
    void acceptsFileOfExactly5Mb() {
        when(cloudinaryClient.uploadImage(any(), anyString(), anyString(), any()))
                .thenReturn("https://res.cloudinary.com/demo/image/upload/soopi-shop/exact5mb.png");

        byte[] exact5Mb = pngBytes(5 * 1024 * 1024);
        MockMultipartFile file = new MockMultipartFile("file", "exact.png", "image/png", exact5Mb);

        String url = service.uploadImage(file);
        assertEquals("https://res.cloudinary.com/demo/image/upload/soopi-shop/exact5mb.png", url);
        verify(cloudinaryClient).uploadImage(eq(exact5Mb), eq(ImageStorageService.sha256Hex(exact5Mb)), eq("png"), eq(MediaType.IMAGE_PNG));
    }

    @Test
    void rejectsFileOf5MbPlusOneByte() {
        byte[] over5Mb = pngBytes(5 * 1024 * 1024 + 1);
        MockMultipartFile file = new MockMultipartFile("file", "too-big.png", "image/png", over5Mb);

        BusinessException ex = assertThrows(BusinessException.class, () -> service.uploadImage(file));
        assertEquals(ErrorCode.VALIDATION_ERROR, ex.code());
        assertTrue(ex.getMessage().contains("5 MB"));
        verifyNoInteractions(cloudinaryClient);
    }
}
