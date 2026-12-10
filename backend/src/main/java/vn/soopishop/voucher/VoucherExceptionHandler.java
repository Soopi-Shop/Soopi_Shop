package vn.soopishop.voucher;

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
@RestControllerAdvice(assignableTypes = {AdminVoucherController.class, VoucherController.class})
public class VoucherExceptionHandler {
    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ErrorResponse> integrity(DataIntegrityViolationException exception, HttpServletRequest request) {
        Throwable cause = exception.getMostSpecificCause();
        ErrorCode code = cause instanceof SQLException sql && "23505".equals(sql.getSQLState())
                ? ErrorCode.VOUCHER_CODE_ALREADY_EXISTS
                : ErrorCode.SYS_CONCURRENCY_CONFLICT;
        return ResponseEntity.status(code.status())
                .body(ErrorResponse.of(code, null, null, null, request.getRequestURI()));
    }
}
