package vn.soopishop.payment;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.payment.PaymentDtos.Provider;
import vn.soopishop.payment.PaymentDtos.PaymentStatus;
import vn.soopishop.payment.PaymentDtos.Result;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;

@Repository
public class PaymentRepository {

    public record PaymentRow(
            long id, long orderId, Provider provider, String transactionRef,
            BigDecimal amount, PaymentStatus status
    ) {}

    private final JdbcTemplate jdbc;

    public PaymentRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public long createAttempt(long orderId, Provider provider, String transactionRef, BigDecimal amount) {
        return jdbc.queryForObject("""
                INSERT INTO payments (order_id, provider, transaction_ref, amount, status)
                VALUES (?, ?, ?, ?, 'PENDING')
                RETURNING id
                """, Long.class, orderId, provider.name(), transactionRef, amount);
    }

    public Optional<PaymentRow> latestForOrder(long orderId) {
        return jdbc.query("""
                SELECT id, order_id, provider, transaction_ref, amount, status
                FROM payments
                WHERE order_id = ?
                ORDER BY id DESC
                LIMIT 1
                FOR UPDATE
                """, this::paymentRow, orderId).stream().findFirst();
    }

    public Optional<PaymentRow> findByTransactionRef(String transactionRef) {
        return jdbc.query("""
                SELECT id, order_id, provider, transaction_ref, amount, status
                FROM payments
                WHERE transaction_ref = ?
                """, this::paymentRow, transactionRef).stream().findFirst();
    }

    public Optional<PaymentRow> findByTransactionRefForUpdate(String transactionRef) {
        return jdbc.query("""
                SELECT id, order_id, provider, transaction_ref, amount, status
                FROM payments
                WHERE transaction_ref = ?
                FOR UPDATE
                """, this::paymentRow, transactionRef).stream().findFirst();
    }

    public Optional<PaymentRow> findById(long paymentId) {
        return jdbc.query("""
                SELECT id, order_id, provider, transaction_ref, amount, status
                FROM payments
                WHERE id = ?
                """, this::paymentRow, paymentId).stream().findFirst();
    }

    public Optional<PaymentRow> findByIdForUpdate(long paymentId) {
        return jdbc.query("""
                SELECT id, order_id, provider, transaction_ref, amount, status
                FROM payments
                WHERE id = ?
                FOR UPDATE
                """, this::paymentRow, paymentId).stream().findFirst();
    }

    public void setOrderPaymentMethod(long orderId, String method) {
        int updated = jdbc.update("""
                UPDATE orders
                SET payment_method = ?, payment_status = 'UNPAID', updated_at = NOW()
                WHERE id = ? AND status = 'PENDING' AND payment_status IN ('UNPAID', 'FAILED')
                """, method, orderId);
        if (updated != 1) {
            throw new BusinessException(ErrorCode.PAYMENT_INVALID_STATE);
        }
    }

    public boolean recordResult(long paymentId, Result result, String rawPayload) {
        return jdbc.update("""
                UPDATE payments
                SET status = ?, raw_callback_payload = ?::jsonb,
                    paid_at = CASE WHEN ? = 'SUCCESS' THEN NOW() ELSE NULL END
                WHERE id = ? AND status = 'PENDING'
                """, result.name(), rawPayload, result.name(), paymentId) == 1;
    }

    public boolean updateOrderPaymentStatus(long orderId, String method, String status) {
        return jdbc.update("""
                UPDATE orders
                SET payment_status = ?, updated_at = NOW()
                WHERE id = ? AND payment_method = ? AND status <> 'CANCELLED'
                  AND payment_status IN ('UNPAID', 'FAILED')
                """, status, orderId, method) == 1;
    }

    public void failPendingAttempts(long orderId) {
        jdbc.update("""
                UPDATE payments
                SET status = 'FAILED'
                WHERE order_id = ? AND status = 'PENDING'
                """, orderId);
    }

    public void markCodCollected(long orderId) {
        List<Long> pendingPayments = jdbc.queryForList("""
                SELECT id
                FROM payments
                WHERE order_id = ? AND provider = 'COD' AND status = 'PENDING'
                ORDER BY id DESC
                LIMIT 1
                FOR UPDATE
                """, Long.class, orderId);
        if (pendingPayments.isEmpty()) {
            throw new BusinessException(ErrorCode.PAYMENT_INVALID_STATE,
                    "Không tìm thấy payment COD đang chờ thu tiền", null);
        }
        int updated = jdbc.update("""
                UPDATE payments
                SET status = 'SUCCESS', paid_at = NOW()
                WHERE id = ? AND status = 'PENDING'
                """, pendingPayments.get(0));
        if (updated != 1) {
            throw new BusinessException(ErrorCode.PAYMENT_INVALID_STATE,
                    "Không tìm thấy payment COD đang chờ thu tiền", null);
        }
        int orderUpdated = jdbc.update("""
                UPDATE orders
                SET payment_status = 'PAID', updated_at = NOW()
                WHERE id = ? AND payment_method = 'COD' AND status = 'SHIPPING'
                  AND payment_status = 'UNPAID'
                """, orderId);
        if (orderUpdated != 1) {
            throw new BusinessException(ErrorCode.PAYMENT_INVALID_STATE);
        }
    }

    private PaymentRow paymentRow(ResultSet rs, int rowNum) throws SQLException {
        return new PaymentRow(rs.getLong("id"), rs.getLong("order_id"),
                Provider.valueOf(rs.getString("provider")), rs.getString("transaction_ref"),
                rs.getBigDecimal("amount"), PaymentStatus.valueOf(rs.getString("status")));
    }
}
