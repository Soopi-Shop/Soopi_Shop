package vn.soopishop.media;

import org.springframework.http.MediaType;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import vn.soopishop.common.ApiResponse;

@RestController
@RequestMapping("/api/v1/admin/images")
@PreAuthorize("hasRole('ADMIN')")
public class AdminImageController {

    private final ImageStorageService imageStorageService;

    public AdminImageController(ImageStorageService imageStorageService) {
        this.imageStorageService = imageStorageService;
    }

    public record UploadImageResponse(String url) {}

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ApiResponse<UploadImageResponse> upload(@RequestPart("file") MultipartFile file) {
        String url = imageStorageService.uploadImage(file);
        return ApiResponse.ok("Tải ảnh lên thành công", new UploadImageResponse(url));
    }
}
