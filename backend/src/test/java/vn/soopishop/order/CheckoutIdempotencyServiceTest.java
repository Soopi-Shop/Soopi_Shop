package vn.soopishop.order;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.data.redis.core.script.RedisScript;
import vn.soopishop.common.BusinessException;
import vn.soopishop.order.CheckoutDtos.CheckoutRequest;
import vn.soopishop.order.CheckoutDtos.CheckoutResponse;
import vn.soopishop.order.CheckoutDtos.PaymentMethod;
import vn.soopishop.order.OrderDtos.OrderDetail;
import vn.soopishop.order.OrderDtos.Status;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CheckoutIdempotencyServiceTest {

    private StringRedisTemplate redis;
    private ValueOperations<String, String> values;
    private ObjectMapper mapper;
    private CheckoutIdempotencyService service;
    private CheckoutRequest request;
    private CheckoutResponse response;

    @BeforeEach
    void setUp() {
        redis = mock(StringRedisTemplate.class);
        values = mock(ValueOperations.class);
        mapper = new ObjectMapper();
        service = new CheckoutIdempotencyService(redis, mapper);
        request = new CheckoutRequest(null, null, PaymentMethod.COD, null, null);
        response = response();
        when(redis.opsForValue()).thenReturn(values);
    }

    @Test
    void reservesKeyAndStoresSuccessfulResponse() {
        when(values.get(anyString())).thenReturn(null);
        when(values.setIfAbsent(anyString(), anyString(), any())).thenReturn(true);
        doReturn(1L).when(redis).execute(any(RedisScript.class), anyList(), any(), any(), any());

        CheckoutResponse result = service.execute("clerk-customer", "checkout-key", request,
                hash -> null, hash -> response);

        assertEquals(response, result);
        verify(values).setIfAbsent(anyString(), anyString(), any());
    }

    @Test
    void completedRedisEntryReplaysTheOriginalResponseWithoutCreatingAgain() throws Exception {
        String hash = service.fingerprint(request);
        String stored = mapper.writeValueAsString(
                new CheckoutIdempotencyService.State("owner", hash, "COMPLETED", response));
        when(values.get(anyString())).thenReturn(stored);

        CheckoutResponse result = service.execute("clerk-customer", "checkout-key", request,
                requestHash -> null, requestHash -> {
                    throw new AssertionError("completed request must not create another order");
                });

        assertEquals(response, result);
        verify(values, never()).setIfAbsent(anyString(), anyString(), any());
    }

    @Test
    void differentPayloadCannotReuseAnExistingKey() throws Exception {
        String stored = mapper.writeValueAsString(
                new CheckoutIdempotencyService.State("owner", "different-hash", "COMPLETED", response));
        when(values.get(anyString())).thenReturn(stored);

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.execute("clerk-customer", "checkout-key", request,
                        requestHash -> null, requestHash -> response));

        assertEquals("CHECKOUT_IDEMPOTENCY_KEY_REUSED", error.code().name());
    }

    @Test
    void processingKeyReturnsConflictUnlessDatabaseRecoveryFindsAnOrder() throws Exception {
        String hash = service.fingerprint(request);
        String stored = mapper.writeValueAsString(
                new CheckoutIdempotencyService.State("owner", hash, "PROCESSING", null));
        when(values.get(anyString())).thenReturn(stored);

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.execute("clerk-customer", "checkout-key", request,
                        requestHash -> null, requestHash -> response));

        assertEquals("CHECKOUT_REQUEST_IN_PROGRESS", error.code().name());
    }

    @Test
    void redisFailureFailsClosedInsteadOfCreatingAnOrder() {
        when(values.get(anyString())).thenThrow(new DataAccessResourceFailureException("Redis unavailable"));

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.execute("clerk-customer", "checkout-key", request,
                        requestHash -> null, requestHash -> {
                            throw new AssertionError("Redis failure must prevent order creation");
                        }));

        assertEquals("CHECKOUT_IDEMPOTENCY_UNAVAILABLE", error.code().name());
    }

    @Test
    void blankOrOversizedKeyIsRejectedBeforeRedisAccess() {
        BusinessException error = assertThrows(BusinessException.class,
                () -> service.execute("clerk-customer", " ", request,
                        requestHash -> null, requestHash -> response));

        assertEquals("CHECKOUT_IDEMPOTENCY_KEY_REQUIRED", error.code().name());
        verify(redis, never()).opsForValue();
    }

    private static CheckoutResponse response() {
        OrderDetail order = new OrderDetail(7L, "ORD-7", Status.PENDING, "COD", "UNPAID",
                "Customer", "0900000000", "Address", null, BigDecimal.TEN, BigDecimal.ZERO,
                BigDecimal.ZERO, BigDecimal.TEN, null, null, null, List.of(), List.of());
        return new CheckoutResponse(order, null);
    }
}
