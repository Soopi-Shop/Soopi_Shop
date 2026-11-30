package vn.soopishop.common;

import java.util.Map;

/** Unchecked so @Transactional rolls back (SOOPI-API-CON-01 v1.2, Bảng 48). */
public class BusinessException extends RuntimeException {

    private final ErrorCode code;
    private final Map<String, Object> metadata;

    public BusinessException(ErrorCode code) {
        this(code, null, null);
    }

    public BusinessException(ErrorCode code, String message, Map<String, Object> metadata) {
        super(message != null ? message : code.defaultMessage());
        this.code = code;
        this.metadata = metadata;
    }

    public ErrorCode code() {
        return code;
    }

    public Map<String, Object> metadata() {
        return metadata;
    }
}
