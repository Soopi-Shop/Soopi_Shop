package vn.soopishop.common;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/** Unified error envelope — SOOPI-API-CON-01 v1.2, Mục 3.3. */
public record ErrorResponse(
        boolean success,
        Error error,
        Instant timestamp,
        String path,
        String traceId
) {
    public record Error(String code, String message, List<FieldError> details, Map<String, Object> metadata) {}

    public record FieldError(String field, String reason, Object rejectedValue) {}

    public static ErrorResponse of(ErrorCode code, String message, List<FieldError> details,
                                   Map<String, Object> metadata, String path) {
        return new ErrorResponse(
                false,
                new Error(code.name(), message != null ? message : code.defaultMessage(),
                        details != null ? details : List.of(), metadata),
                Instant.now(),
                path,
                TraceIdFilter.currentTraceId());
    }

    public static ErrorResponse of(ErrorCode code, String path) {
        return of(code, null, null, null, path);
    }
}
