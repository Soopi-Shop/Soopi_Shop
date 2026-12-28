package vn.soopishop.media;

import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;

import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

@Service
public class ImageStorageService {

    static final long MAX_FILE_BYTES = 5L * 1024 * 1024;
    private static final byte[] PNG_SIGNATURE = {
            (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A
    };

    private final CloudinaryClient cloudinaryClient;

    public ImageStorageService(CloudinaryClient cloudinaryClient) {
        this.cloudinaryClient = cloudinaryClient;
    }

    public String uploadImage(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Tệp ảnh không được để trống", null);
        }
        if (file.getSize() > MAX_FILE_BYTES) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Kích thước ảnh vượt quá giới hạn 5 MB", null);
        }

        byte[] bytes = readBytes(file);
        if (bytes.length == 0) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Tệp ảnh không được để trống", null);
        }
        if (bytes.length > MAX_FILE_BYTES) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Kích thước ảnh vượt quá giới hạn 5 MB", null);
        }

        ImageFormat format = detectFormat(bytes);
        String publicId = sha256Hex(bytes);
        return cloudinaryClient.uploadImage(bytes, publicId, format.extension(), format.mediaType());
    }

    private static byte[] readBytes(MultipartFile file) {
        try {
            return file.getBytes();
        } catch (IOException e) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Không thể đọc nội dung tệp ảnh", null);
        }
    }

    static ImageFormat detectFormat(byte[] bytes) {
        if (isJpeg(bytes)) {
            return ImageFormat.JPEG;
        }
        if (isPng(bytes)) {
            return ImageFormat.PNG;
        }
        if (isWebp(bytes)) {
            return ImageFormat.WEBP;
        }
        throw new BusinessException(
                ErrorCode.VALIDATION_ERROR,
                "Định dạng ảnh không hợp lệ, chỉ hỗ trợ JPG, PNG, WebP",
                null
        );
    }

    private static boolean isJpeg(byte[] bytes) {
        return bytes.length >= 3
                && (bytes[0] & 0xFF) == 0xFF
                && (bytes[1] & 0xFF) == 0xD8
                && (bytes[2] & 0xFF) == 0xFF;
    }

    private static boolean isPng(byte[] bytes) {
        if (bytes.length < PNG_SIGNATURE.length) {
            return false;
        }
        for (int i = 0; i < PNG_SIGNATURE.length; i++) {
            if (bytes[i] != PNG_SIGNATURE[i]) {
                return false;
            }
        }
        return true;
    }

    private static boolean isWebp(byte[] bytes) {
        return bytes.length >= 12
                && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P';
    }

    static String sha256Hex(byte[] bytes) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 algorithm is unavailable", e);
        }
    }

    enum ImageFormat {
        JPEG("jpg", MediaType.IMAGE_JPEG),
        PNG("png", MediaType.IMAGE_PNG),
        WEBP("webp", MediaType.parseMediaType("image/webp"));

        private final String extension;
        private final MediaType mediaType;

        ImageFormat(String extension, MediaType mediaType) {
            this.extension = extension;
            this.mediaType = mediaType;
        }

        String extension() {
            return extension;
        }

        MediaType mediaType() {
            return mediaType;
        }
    }
}
