package vn.soopishop.common;

import java.time.Instant;

/** Unified success envelope — SOOPI-API-CON-01 v1.2, Mục 3.1. */
public record ApiResponse<T>(
        boolean success,
        String message,
        T data,
        Object meta,
        Instant timestamp,
        String traceId
) {
    public static <T> ApiResponse<T> ok(String message, T data) {
        return ok(message, data, null);
    }

    /** Paginated success response: {@code meta} carries {@link PageMeta} at the root (Mục 3.2). */
    public static <T> ApiResponse<T> ok(String message, T data, Object meta) {
        return new ApiResponse<>(true, message, data, meta, Instant.now(), TraceIdFilter.currentTraceId());
    }
}
