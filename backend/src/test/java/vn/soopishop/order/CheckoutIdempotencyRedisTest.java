package vn.soopishop.order;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;
import vn.soopishop.common.BusinessException;
import vn.soopishop.order.CheckoutDtos.CheckoutRequest;
import vn.soopishop.order.CheckoutDtos.CheckoutResponse;
import vn.soopishop.order.CheckoutDtos.PaymentMethod;
import vn.soopishop.order.OrderDtos.OrderDetail;
import vn.soopishop.order.OrderDtos.Status;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

@Testcontainers(disabledWithoutDocker = true)
class CheckoutIdempotencyRedisTest {

    @Container
    private static final GenericContainer<?> REDIS =
            new GenericContainer<>(DockerImageName.parse("redis:7-alpine")).withExposedPorts(6379);

    private static LettuceConnectionFactory connectionFactory;
    private CheckoutIdempotencyService service;

    @BeforeAll
    static void connect() {
        connectionFactory = new LettuceConnectionFactory(REDIS.getHost(), REDIS.getMappedPort(6379));
        connectionFactory.afterPropertiesSet();
    }

    @AfterAll
    static void disconnect() {
        connectionFactory.destroy();
    }

    @BeforeEach
    void setUp() {
        StringRedisTemplate redis = new StringRedisTemplate(connectionFactory);
        redis.afterPropertiesSet();
        service = new CheckoutIdempotencyService(redis, new ObjectMapper().findAndRegisterModules());
    }

    @Test
    void redisCachesResponseAndRejectsSameKeyWithDifferentRequest() {
        CheckoutRequest request = new CheckoutRequest(null, null, PaymentMethod.COD, null, null);
        CheckoutResponse response = response();
        AtomicInteger createdOrders = new AtomicInteger();

        CheckoutResponse first = service.execute("redis-test-customer", "redis-key", request,
                hash -> null, hash -> {
                    createdOrders.incrementAndGet();
                    return response;
                });
        CheckoutResponse retry = service.execute("redis-test-customer", "redis-key", request,
                hash -> null, hash -> {
                    createdOrders.incrementAndGet();
                    return response;
                });

        assertEquals(response, first);
        assertEquals(response, retry);
        assertEquals(1, createdOrders.get());

        CheckoutRequest changedRequest = new CheckoutRequest(null, null, PaymentMethod.SANDBOX, null, null);
        BusinessException error = assertThrows(BusinessException.class,
                () -> service.execute("redis-test-customer", "redis-key", changedRequest,
                        hash -> null, hash -> response));
        assertEquals("CHECKOUT_IDEMPOTENCY_KEY_REUSED", error.code().name());
    }

    private static CheckoutResponse response() {
        OrderDetail order = new OrderDetail(7L, "ORD-7", Status.PENDING, "COD", "UNPAID",
                "Customer", "0900000000", "Address", null, BigDecimal.TEN, BigDecimal.ZERO,
                BigDecimal.ZERO, BigDecimal.TEN, null, OffsetDateTime.parse("2026-01-01T00:00:00Z"),
                OffsetDateTime.parse("2026-01-01T00:00:00Z"), List.of(), List.of());
        return new CheckoutResponse(order, null);
    }
}
