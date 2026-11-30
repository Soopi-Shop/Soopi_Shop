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
        return new ApiResponse<>(true, message, data, null, Instant.now(), TraceIdFilter.currentTraceId());
    }
}
