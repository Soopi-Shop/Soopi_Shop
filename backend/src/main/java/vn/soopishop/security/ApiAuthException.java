package vn.soopishop.security;

import org.springframework.security.core.AuthenticationException;
import vn.soopishop.common.ErrorCode;

import java.util.Map;

/**
 * Carries an API error code through Spring Security's authentication failure path.
 * Extends AuthenticationException directly (not AuthenticationServiceException, which the
 * bearer filter rethrows instead of passing to the entry point).
 */
public class ApiAuthException extends AuthenticationException {

    private final ErrorCode code;
    private final transient Map<String, Object> metadata;

    public ApiAuthException(ErrorCode code, Map<String, Object> metadata) {
        super(code.defaultMessage());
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
