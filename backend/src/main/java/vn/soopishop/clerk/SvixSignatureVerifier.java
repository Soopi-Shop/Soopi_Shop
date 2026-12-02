package vn.soopishop.clerk;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.util.Base64;

/**
 * Svix webhook signature check (the scheme Clerk uses):
 * signature = base64(HMAC-SHA256(base64decode(secret without "whsec_"), "{svix-id}.{svix-timestamp}.{rawBody}")),
 * header `svix-signature` = space-separated "v1,<sig>" entries (several during secret rotation).
 */
public class SvixSignatureVerifier {

    static final long TOLERANCE_SECONDS = 5 * 60; // replay window, same as the official Svix libraries

    private final byte[] key;
    private final Clock clock;

    public SvixSignatureVerifier(String secret, Clock clock) {
        if (secret == null || secret.isBlank()) {
            throw new IllegalArgumentException("Webhook signing secret is empty");
        }
        String raw = secret.startsWith("whsec_") ? secret.substring("whsec_".length()) : secret;
        this.key = Base64.getDecoder().decode(raw);
        this.clock = clock;
    }

    public boolean isValid(String svixId, String svixTimestamp, String svixSignature, String body) {
        if (svixId == null || svixTimestamp == null || svixSignature == null || body == null) {
            return false;
        }
        long ts;
        try {
            ts = Long.parseLong(svixTimestamp);
        } catch (NumberFormatException e) {
            return false;
        }
        if (Math.abs(clock.instant().getEpochSecond() - ts) > TOLERANCE_SECONDS) {
            return false;
        }
        byte[] expected = sign(svixId + "." + svixTimestamp + "." + body);
        for (String entry : svixSignature.split(" ")) {
            int comma = entry.indexOf(',');
            if (comma < 0 || !"v1".equals(entry.substring(0, comma))) {
                continue;
            }
            byte[] given;
            try {
                given = Base64.getDecoder().decode(entry.substring(comma + 1));
            } catch (IllegalArgumentException e) {
                continue;
            }
            if (MessageDigest.isEqual(expected, given)) { // constant-time compare
                return true;
            }
        }
        return false;
    }

    byte[] sign(String content) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(content.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
