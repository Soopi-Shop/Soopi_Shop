package vn.soopishop.voucher;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.order.OrderRepository;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static vn.soopishop.voucher.VoucherDtos.*;

@Testcontainers
class VoucherPostgresTest {
    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");

    static DriverManagerDataSource source;
    JdbcTemplate jdbc;
    JdbcClient client;
    VoucherRepository repository;
    VoucherService service;
    OrderRepository orderRepository;
    long categoryId;
    long userId;

    @BeforeAll
    static void migrate() {
        source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
    }

    @BeforeEach
    void setup() {
        jdbc = new JdbcTemplate(source);
        jdbc.execute("TRUNCATE order_items, orders, vouchers, categories, users RESTART IDENTITY CASCADE");
        client = JdbcClient.create(source);
        repository = new VoucherRepository(client);
        service = new VoucherService(repository);
        orderRepository = new OrderRepository(jdbc);

        userId = client.sql("INSERT INTO users (clerk_user_id, full_name, email, role) VALUES ('user_cust', 'Khách Hàng', 'cust@example.com', 'CUSTOMER') RETURNING id")
                .query(Long.class).single();
        categoryId = client.sql("INSERT INTO categories (name, slug) VALUES ('RAM', 'ram') RETURNING id")
                .query(Long.class).single();
    }

    @Test
    void crudSearchAndUniqueCodeWorkOnRealPostgres() {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        VoucherAdminView created = service.create(new VoucherInput(
                "soopi10", "Giảm 10%", DiscountType.PERCENT, new BigDecimal("10"),
                new BigDecimal("500000"), new BigDecimal("1000000"), 50, 2, categoryId,
                now.minusHours(1), now.plusDays(7), true
        ));
        assertEquals("SOOPI10", created.code());
        assertEquals("RAM", created.applicableCategoryName());

        BusinessException dup = assertThrows(BusinessException.class, () -> service.create(new VoucherInput(
                "SOOPI10", "Trùng mã", DiscountType.FIXED, new BigDecimal("50000"),
                null, BigDecimal.ZERO, 10, 1, null, now.minusHours(1), now.plusDays(1), true
        )));
        assertEquals(ErrorCode.VOUCHER_DUPLICATE_CODE, dup.code());

        VoucherPage page = service.list("SOOPI", true, 0, 20);
        assertEquals(1, page.totalElements());

        VoucherAdminView toggled = service.updateStatus(created.id(), false);
        assertFalse(toggled.active());
    }

    @Test
    void perUserLimitIgnoresCancelledOrdersAndRestoreVoucherUsageStillWorks() {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        VoucherAdminView voucher = service.create(new VoucherInput(
                "ONCEONLY", "Dùng 1 lần", DiscountType.FIXED, new BigDecimal("200000"),
                null, new BigDecimal("500000"), 10, 1, null,
                now.minusDays(1), now.plusDays(7), true
        ));

        // 1. Cancelled order should NOT block per_user_limit
        jdbc.update("""
                INSERT INTO orders (order_code, user_id, voucher_id, status, payment_method, payment_status,
                                    recipient_name, recipient_phone, shipping_address, subtotal_amount,
                                    voucher_discount, shipping_fee, final_total)
                VALUES ('ORD-CANCEL', ?, ?, 'CANCELLED', 'COD', 'UNPAID', 'A', '0900000000', 'HCM',
                        1000000, 200000, 0, 800000)
                """, userId, voucher.id());

        ApplyVoucherResponse ok = service.apply("user_cust",
                new ApplyVoucherRequest("ONCEONLY", new BigDecimal("1000000"), List.of(categoryId)));
        assertEquals(0, new BigDecimal("800000").compareTo(ok.finalTotal()));

        // 2. Non-cancelled order MUST block per_user_limit
        jdbc.update("""
                INSERT INTO orders (order_code, user_id, voucher_id, status, payment_method, payment_status,
                                    recipient_name, recipient_phone, shipping_address, subtotal_amount,
                                    voucher_discount, shipping_fee, final_total)
                VALUES ('ORD-ACTIVE', ?, ?, 'PENDING', 'COD', 'UNPAID', 'A', '0900000000', 'HCM',
                        1000000, 200000, 0, 800000)
                """, userId, voucher.id());

        BusinessException limitErr = assertThrows(BusinessException.class, () ->
                service.apply("user_cust", new ApplyVoucherRequest("ONCEONLY", new BigDecimal("1000000"), List.of(categoryId))));
        assertEquals(ErrorCode.VOUCHER_USER_LIMIT_REACHED, limitErr.code());

        // 3. Verify OrderRepository.restoreVoucherUsage compatibility
        jdbc.update("UPDATE vouchers SET used_count = 3 WHERE id = ?", voucher.id());
        orderRepository.restoreVoucherUsage(voucher.id());
        assertEquals(2, service.get(voucher.id()).usedCount());
    }
}
