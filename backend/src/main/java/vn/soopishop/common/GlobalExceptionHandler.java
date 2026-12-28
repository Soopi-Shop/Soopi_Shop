package vn.soopishop.common;

import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import java.util.List;
import java.util.Map;

/** SOOPI-API-CON-01 v1.2, Bảng 48: every error leaves as ErrorResponse, never a stack trace. */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(BusinessException.class)
    ResponseEntity<ErrorResponse> business(BusinessException ex, HttpServletRequest req) {
        return respond(ex.code(), ex.getMessage(), null, ex.metadata(), req);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<ErrorResponse> invalid(MethodArgumentNotValidException ex, HttpServletRequest req) {
        List<ErrorResponse.FieldError> details = ex.getBindingResult().getFieldErrors().stream()
                .map(fe -> new ErrorResponse.FieldError(fe.getField(), fe.getDefaultMessage(), fe.getRejectedValue()))
                .toList();
        return respond(ErrorCode.VALIDATION_ERROR, null, details, null, req);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<ErrorResponse> unreadable(HttpMessageNotReadableException ex, HttpServletRequest req) {
        return respond(ErrorCode.VALIDATION_ERROR, null, null, null, req);
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<ErrorResponse> typeMismatch(MethodArgumentTypeMismatchException ex, HttpServletRequest req) {
        return respond(ErrorCode.VALIDATION_ERROR, null, null, null, req);
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    ResponseEntity<ErrorResponse> maxUploadSize(MaxUploadSizeExceededException ex, HttpServletRequest req) {
        return respond(ErrorCode.VALIDATION_ERROR, "Kích thước ảnh vượt quá giới hạn 5 MB", null, null, req);
    }

    @ExceptionHandler(MissingServletRequestPartException.class)
    ResponseEntity<ErrorResponse> missingPart(MissingServletRequestPartException ex, HttpServletRequest req) {
        return respond(ErrorCode.VALIDATION_ERROR, "Thiếu tệp ảnh cần tải lên", null, null, req);
    }

    @ExceptionHandler(MultipartException.class)
    ResponseEntity<ErrorResponse> multipart(MultipartException ex, HttpServletRequest req) {
        return respond(ErrorCode.VALIDATION_ERROR, "Yêu cầu tải tệp không hợp lệ", null, null, req);
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    ResponseEntity<ErrorResponse> unsupportedMediaType(HttpMediaTypeNotSupportedException ex, HttpServletRequest req) {
        return respond(ErrorCode.VALIDATION_ERROR, "Định dạng yêu cầu không được hỗ trợ", null, null, req);
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    ResponseEntity<ErrorResponse> method(HttpRequestMethodNotSupportedException ex, HttpServletRequest req) {
        return respond(ErrorCode.SYS_METHOD_NOT_ALLOWED, null, null, null, req);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    ResponseEntity<ErrorResponse> notFound(NoResourceFoundException ex, HttpServletRequest req) {
        return respond(ErrorCode.SYS_NOT_FOUND, null, null, null, req);
    }

    @ExceptionHandler(AccessDeniedException.class)
    ResponseEntity<ErrorResponse> denied(AccessDeniedException ex, HttpServletRequest req) {
        return respond(ErrorCode.AUTH_FORBIDDEN, null, null, null, req);
    }

    // shortcut: maps every integrity violation to 409; map specific constraints (slug, SKU, voucher code) when those APIs land.
    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<ErrorResponse> integrity(DataIntegrityViolationException ex, HttpServletRequest req) {
        log.warn("Data integrity violation on {}: {}", req.getRequestURI(), ex.getMostSpecificCause().getMessage());
        return respond(ErrorCode.SYS_CONCURRENCY_CONFLICT, null, null, null, req);
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<ErrorResponse> unexpected(Exception ex, HttpServletRequest req) {
        log.error("Unhandled error on {}", req.getRequestURI(), ex);
        return respond(ErrorCode.SYS_INTERNAL_ERROR, null, null, null, req);
    }

    private ResponseEntity<ErrorResponse> respond(ErrorCode code, String message, List<ErrorResponse.FieldError> details,
                                                  Map<String, Object> metadata, HttpServletRequest req) {
        if (code.status().is4xxClientError()) {
            log.warn("{} {} -> {}", req.getMethod(), req.getRequestURI(), code);
        }
        return ResponseEntity.status(code.status())
                .body(ErrorResponse.of(code, message, details, metadata, req.getRequestURI()));
    }
}
