package vn.soopishop.order;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Service;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.order.CheckoutDtos.CheckoutRequest;
import vn.soopishop.order.CheckoutDtos.CheckoutResponse;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.function.Function;

@Service
public class CheckoutIdempotencyService {

    private static final Logger log = LoggerFactory.getLogger(CheckoutIdempotencyService.class);
    private static final Duration PROCESSING_TTL = Duration.ofMinutes(5);
    private static final Duration RESPONSE_TTL = Duration.ofHours(24);
    private static final String COMPLETE_SCRIPT_SOURCE = """
            if redis.call('GET', KEYS[1]) == ARGV[1] then
              redis.call('SET', KEYS[1], ARGV[2], 'PX', ARGV[3])
              return 1
            end
            return 0
            """;
    private static final String RELEASE_SCRIPT_SOURCE = """
            if redis.call('GET', KEYS[1]) == ARGV[1] then
              return redis.call('DEL', KEYS[1])
            end
            return 0
            """;

    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;

    public CheckoutIdempotencyService(StringRedisTemplate redis, ObjectMapper objectMapper) {
        this.redis = redis;
        this.objectMapper = objectMapper;
    }

    public CheckoutResponse execute(String principal, String idempotencyKey, CheckoutRequest request,
                                    Function<String, CheckoutResponse> recoverExisting,
                                    Function<String, CheckoutResponse> createOrder) {
        validateKey(idempotencyKey);
        String requestHash = fingerprint(request);
        String redisKey = redisKey(principal, idempotencyKey);
        String ownerToken = UUID.randomUUID().toString();
        State reservation = new State(ownerToken, requestHash, "PROCESSING", null);
        String reservationJson = serialize(reservation);

        try {
            State existing = read(redisKey);
            if (existing != null) {
                return resolveExisting(redisKey, existing, requestHash, recoverExisting);
            }

            Boolean acquired = redis.opsForValue().setIfAbsent(redisKey, reservationJson, PROCESSING_TTL);
            if (acquired == null) {
                throw unavailable();
            }
            if (!acquired) {
                existing = read(redisKey);
                if (existing == null) {
                    acquired = redis.opsForValue().setIfAbsent(redisKey, reservationJson, PROCESSING_TTL);
                    if (acquired == null) {
                        throw unavailable();
                    }
                    if (acquired) {
                        return processReserved(redisKey, reservation, reservationJson,
                                requestHash, recoverExisting, createOrder);
                    }
                    existing = read(redisKey);
                }
                if (existing == null) {
                    throw unavailable();
                }
                return resolveExisting(redisKey, existing, requestHash, recoverExisting);
            }

            return processReserved(redisKey, reservation, reservationJson,
                    requestHash, recoverExisting, createOrder);
        } catch (DataAccessException ex) {
            log.error("Redis checkout idempotency operation failed", ex);
            throw unavailable();
        }
    }

    private CheckoutResponse processReserved(String redisKey, State reservation, String reservationJson,
                                             String requestHash,
                                             Function<String, CheckoutResponse> recoverExisting,
                                             Function<String, CheckoutResponse> createOrder) {
        try {
            CheckoutResponse response = recoverExisting.apply(requestHash);
            if (response == null) {
                response = createOrder.apply(requestHash);
            }
            State completed = new State(reservation.ownerToken(), requestHash, "COMPLETED", response);
            Long stored = redis.execute(new DefaultRedisScript<>(COMPLETE_SCRIPT_SOURCE, Long.class),
                    List.of(redisKey), reservationJson, serialize(completed),
                    Long.toString(RESPONSE_TTL.toMillis()));
            if (stored == null) {
                throw unavailable();
            }
            if (stored == 0) {
                State current = read(redisKey);
                if (current != null && requestHash.equals(current.requestHash())
                        && "COMPLETED".equals(current.status()) && current.response() != null) {
                    return current.response();
                }
            }
            return response;
        } catch (RuntimeException ex) {
            release(redisKey, reservationJson);
            throw ex;
        }
    }

    private CheckoutResponse resolveExisting(String redisKey, State existing, String requestHash,
                                             Function<String, CheckoutResponse> recoverExisting) {
        if (!requestHash.equals(existing.requestHash())) {
            throw new BusinessException(ErrorCode.CHECKOUT_IDEMPOTENCY_KEY_REUSED);
        }
        if ("COMPLETED".equals(existing.status()) && existing.response() != null) {
            return existing.response();
        }
        if (!"PROCESSING".equals(existing.status())) {
            throw unavailable();
        }

        CheckoutResponse recovered = recoverExisting.apply(requestHash);
        if (recovered == null) {
            throw new BusinessException(ErrorCode.CHECKOUT_REQUEST_IN_PROGRESS);
        }
        State completed = new State(existing.ownerToken(), requestHash, "COMPLETED", recovered);
        redis.opsForValue().set(redisKey, serialize(completed), RESPONSE_TTL);
        return recovered;
    }

    private State read(String redisKey) {
        try {
            String value = redis.opsForValue().get(redisKey);
            return value == null ? null : objectMapper.readValue(value, State.class);
        } catch (JsonProcessingException ex) {
            log.error("Stored checkout idempotency response is invalid", ex);
            throw unavailable();
        }
    }

    private String serialize(State state) {
        try {
            return objectMapper.writeValueAsString(state);
        } catch (JsonProcessingException ex) {
            log.error("Could not serialize checkout idempotency state", ex);
            throw unavailable();
        }
    }

    String fingerprint(CheckoutRequest request) {
        try {
            byte[] body = objectMapper.writeValueAsBytes(request);
            return sha256(body);
        } catch (JsonProcessingException ex) {
            throw unavailable();
        }
    }

    private String redisKey(String principal, String idempotencyKey) {
        return "checkout:idempotency:" + sha256((principal + "\0" + idempotencyKey)
                .getBytes(StandardCharsets.UTF_8));
    }

    private static String sha256(byte[] input) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(input));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 is required by the Java runtime", ex);
        }
    }

    private static void validateKey(String key) {
        if (key == null || key.isBlank() || key.length() > 128 || !key.equals(key.trim())
                || key.chars().anyMatch(Character::isISOControl)) {
            throw new BusinessException(ErrorCode.CHECKOUT_IDEMPOTENCY_KEY_REQUIRED);
        }
    }

    private void release(String redisKey, String reservationJson) {
        try {
            redis.execute(new DefaultRedisScript<>(RELEASE_SCRIPT_SOURCE, Long.class),
                    List.of(redisKey), reservationJson);
        } catch (DataAccessException ex) {
            log.warn("Could not release checkout idempotency reservation", ex);
        }
    }

    private static BusinessException unavailable() {
        return new BusinessException(ErrorCode.CHECKOUT_IDEMPOTENCY_UNAVAILABLE);
    }

    record State(String ownerToken, String requestHash, String status, CheckoutResponse response) {}
}
