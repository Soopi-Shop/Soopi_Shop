package vn.soopishop.payment;

import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.TreeMap;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class VnPaySignatureTest {

    @Test
    void signsSortedParametersAndVerifiesSignature() {
        Map<String, String> parameters = new TreeMap<>(Map.of(
                "vnp_TmnCode", "TEST1234",
                "vnp_Amount", "1000000",
                "vnp_OrderInfo", "Thanh toan don hang ORD-1"
        ));
        parameters.put("vnp_SecureHashType", "HmacSHA512");
        parameters.put("vnp_SecureHash", VnPaySignature.sign(parameters, "test-secret"));

        assertTrue(VnPaySignature.verify(parameters, "test-secret"));
    }

    @Test
    void rejectsTamperedCallbackParameters() {
        Map<String, String> parameters = new TreeMap<>(Map.of(
                "vnp_TmnCode", "TEST1234",
                "vnp_Amount", "1000000"
        ));
        parameters.put("vnp_SecureHash", VnPaySignature.sign(parameters, "test-secret"));
        parameters.put("vnp_Amount", "1");

        assertFalse(VnPaySignature.verify(parameters, "test-secret"));
    }
}
