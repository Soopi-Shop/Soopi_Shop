package vn.soopishop.clerk;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.soopishop.common.ApiResponse;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.user.UserAccountService.SyncResult;

import java.time.Clock;

/** API-AUTH-01: POST /api/v1/webhooks/clerk (SOOPI-API-CON-01 v1.2, Bảng 15–16). */
@RestController
@RequestMapping("/api/v1/webhooks/clerk")
public class ClerkWebhookController {

    private static final Logger log = LoggerFactory.getLogger(ClerkWebhookController.class);

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Event(String type, ClerkUser data) {}

    private final SvixSignatureVerifier verifier;
    private final ObjectMapper objectMapper;
    private final UserAccountService accounts;

    public ClerkWebhookController(@Value("${app.clerk.webhook-secret:}") String webhookSecret,
                                  ObjectMapper objectMapper,
                                  UserAccountService accounts) {
        // null verifier = secret not configured -> every call is rejected as unsigned
        this.verifier = webhookSecret.isBlank() ? null : new SvixSignatureVerifier(webhookSecret, Clock.systemUTC());
        this.objectMapper = objectMapper;
        this.accounts = accounts;
    }

    @PostMapping
    public ApiResponse<SyncResult> receive(@RequestHeader(value = "svix-id", required = false) String svixId,
                                           @RequestHeader(value = "svix-timestamp", required = false) String svixTimestamp,
                                           @RequestHeader(value = "svix-signature", required = false) String svixSignature,
                                           @RequestBody String rawBody) {
        if (verifier == null || !verifier.isValid(svixId, svixTimestamp, svixSignature, rawBody)) {
            throw new BusinessException(ErrorCode.WEBHOOK_INVALID_SIGNATURE);
        }
        Event event;
        try {
            event = objectMapper.readValue(rawBody, Event.class);
        } catch (JsonProcessingException e) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR);
        }
        if (event.type() == null || event.data() == null || event.data().id() == null) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR, "Thiếu type hoặc data.id", null);
        }

        SyncResult result = switch (event.type()) {
            case "user.created", "user.updated" -> accounts.upsert(event.data());
            case "user.deleted" -> accounts.lockDeleted(event.data().id());
            // Other Clerk events are acknowledged so Svix stops retrying them.
            default -> new SyncResult(event.data().id(), null, UserAccountService.SyncAction.ALREADY_PROCESSED, null, null);
        };
        log.info("Clerk webhook {} ({}) -> {}", event.type(), svixId, result.action());
        return ApiResponse.ok("Đồng bộ tài khoản Clerk thành công", result);
    }
}
