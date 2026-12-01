package vn.soopishop.clerk;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SvixSignatureVerifierTest {

    static final String SECRET = "whsec_" + Base64.getEncoder().encodeToString("test-secret-0123456789".getBytes(StandardCharsets.UTF_8));
    static final long NOW = 1_796_000_000L;
    static final Clock CLOCK = Clock.fixed(Instant.ofEpochSecond(NOW), ZoneOffset.UTC);
    static final String BODY = "{\"type\":\"user.created\",\"data\":{\"id\":\"user_1\"}}";

    final SvixSignatureVerifier verifier = new SvixSignatureVerifier(SECRET, CLOCK);

    static String sign(SvixSignatureVerifier v, String id, long ts, String body) {
        return "v1," + Base64.getEncoder().encodeToString(v.sign(id + "." + ts + "." + body));
    }

    @Test
    void acceptsValidSignature() {
        assertTrue(verifier.isValid("msg_1", String.valueOf(NOW), sign(verifier, "msg_1", NOW, BODY), BODY));
    }

    @Test
    void acceptsWhenAnyOfSeveralSignaturesMatches() { // secret rotation sends several
        String header = "v1,AAAA " + sign(verifier, "msg_1", NOW, BODY);
        assertTrue(verifier.isValid("msg_1", String.valueOf(NOW), header, BODY));
    }

    @Test
    void rejectsTamperedBody() {
        String sig = sign(verifier, "msg_1", NOW, BODY);
        assertFalse(verifier.isValid("msg_1", String.valueOf(NOW), sig, BODY.replace("user_1", "user_2")));
    }

    @Test
    void rejectsSignatureFromAnotherSecret() {
        var other = new SvixSignatureVerifier("whsec_" + Base64.getEncoder().encodeToString("other".getBytes()), CLOCK);
        assertFalse(verifier.isValid("msg_1", String.valueOf(NOW), sign(other, "msg_1", NOW, BODY), BODY));
    }

    @Test
    void rejectsReplayOutsideTolerance() {
        long old = NOW - SvixSignatureVerifier.TOLERANCE_SECONDS - 1;
        assertFalse(verifier.isValid("msg_1", String.valueOf(old), sign(verifier, "msg_1", old, BODY), BODY));
    }

    @Test
    void rejectsMissingOrMalformedHeaders() {
        assertFalse(verifier.isValid(null, String.valueOf(NOW), "v1,xx", BODY));
        assertFalse(verifier.isValid("msg_1", "not-a-number", "v1,xx", BODY));
        assertFalse(verifier.isValid("msg_1", String.valueOf(NOW), "garbage", BODY));
        assertFalse(verifier.isValid("msg_1", String.valueOf(NOW), "v1,%%%not-base64", BODY));
    }
}
