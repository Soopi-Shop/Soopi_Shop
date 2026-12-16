package vn.soopishop.config;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SecurityConfigCorsTest {

    @Test
    void allowsCheckoutIdempotencyHeaderForBrowserRequests() {
        var source = new SecurityConfig().corsConfigurationSource(List.of("http://localhost:5173"));
        MockHttpServletRequest request = new MockHttpServletRequest("OPTIONS", "/api/v1/checkout/orders");

        var cors = source.getCorsConfiguration(request);

        assertNotNull(cors);
        assertTrue(cors.getAllowedHeaders().stream().anyMatch("Idempotency-Key"::equalsIgnoreCase));
    }
}
