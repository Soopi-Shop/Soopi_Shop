package vn.soopishop.common;

/** Server-side pagination metadata — SOOPI-API-CON-01, Mục 3.2 (root-level {@code meta}). */
public record PageMeta(int page, int size, long totalElements, long totalPages, String sort) {

    public static PageMeta of(int page, int size, long totalElements, String sort) {
        return new PageMeta(page, size, totalElements, (totalElements + size - 1) / size, sort);
    }
}
