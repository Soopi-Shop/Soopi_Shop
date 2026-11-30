package vn.soopishop.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.stereotype.Component;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.ErrorResponse;

import java.io.IOException;
import java.util.Map;

/** Writes 401/403 from the security filter chain in the same ErrorResponse envelope as controllers. */
@Component
public class SecurityErrorHandler implements AuthenticationEntryPoint, AccessDeniedHandler {

    private final ObjectMapper objectMapper;

    public SecurityErrorHandler(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    public void commence(HttpServletRequest req, HttpServletResponse res, AuthenticationException ex) throws IOException {
        if (ex instanceof ApiAuthException api) {
            write(res, req, api.code(), api.metadata());
        } else if (isExpired(ex)) {
            write(res, req, ErrorCode.AUTH_TOKEN_EXPIRED, null);
        } else {
            write(res, req, ErrorCode.AUTH_UNAUTHORIZED, null);
        }
    }

    @Override
    public void handle(HttpServletRequest req, HttpServletResponse res, AccessDeniedException ex) throws IOException {
        write(res, req, ErrorCode.AUTH_FORBIDDEN, null);
    }

    // Nimbus/Spring report expiry as a validation error whose description starts with "Jwt expired at ..."
    private static boolean isExpired(AuthenticationException ex) {
        for (Throwable t = ex; t != null; t = t.getCause()) {
            if (t.getMessage() != null && t.getMessage().contains("Jwt expired")) {
                return true;
            }
        }
        return false;
    }

    private void write(HttpServletResponse res, HttpServletRequest req, ErrorCode code, Map<String, Object> metadata)
            throws IOException {
        res.setStatus(code.status().value());
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        res.setCharacterEncoding("UTF-8");
        objectMapper.writeValue(res.getOutputStream(),
                ErrorResponse.of(code, null, null, metadata, req.getRequestURI()));
    }
}
