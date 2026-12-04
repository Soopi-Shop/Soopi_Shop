package vn.soopishop.catalog;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.annotation.Order;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.ErrorResponse;
import java.sql.SQLException;

@Order(0)
@RestControllerAdvice(assignableTypes = AdminCatalogController.class)
public class CatalogExceptionHandler {
    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ErrorResponse> integrity(DataIntegrityViolationException exception, HttpServletRequest request) {
        Throwable cause = exception.getMostSpecificCause();
        ErrorCode code = cause instanceof SQLException sql && "23505".equals(sql.getSQLState())
                ? ErrorCode.CATALOG_DUPLICATE_VALUE : ErrorCode.CATALOG_IN_USE;
        return ResponseEntity.status(code.status()).body(ErrorResponse.of(code, null, null, null, request.getRequestURI()));
    }
}
