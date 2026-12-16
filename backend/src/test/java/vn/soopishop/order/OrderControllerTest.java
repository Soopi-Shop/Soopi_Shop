package vn.soopishop.order;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import vn.soopishop.common.GlobalExceptionHandler;
import vn.soopishop.common.TraceIdFilter;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.order.OrderDtos.AdminOrderPage;
import vn.soopishop.order.OrderDtos.OrderDetail;
import vn.soopishop.order.OrderDtos.OrderPage;
import vn.soopishop.order.OrderDtos.Status;
import vn.soopishop.security.ClerkJwtAuthenticationConverter;
import vn.soopishop.security.SecurityErrorHandler;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.verify.DatabaseVerifier;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest({OrderController.class, AdminOrderController.class})
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class,
        GlobalExceptionHandler.class, TraceIdFilter.class})
class OrderControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean OrderService orders;
    @MockitoBean DatabaseSeeder seeder;
    @MockitoBean DatabaseVerifier verifier;

    @BeforeEach
    void setup() {
        registerToken("customer", "user_customer", User.Role.CUSTOMER, 2L);
        registerToken("staff", "user_staff", User.Role.STAFF, 3L);
        registerToken("admin", "user_admin", User.Role.ADMIN, 4L);
    }

    @Test
    void enforcesRbacAcrossCustomerAndStaffAdminOrderEndpoints() throws Exception {
        mvc.perform(get("/api/v1/orders")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/admin/orders")).andExpect(status().isUnauthorized());

        mvc.perform(get("/api/v1/admin/orders").header("Authorization", "Bearer customer"))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/admin/orders/10").header("Authorization", "Bearer customer"))
                .andExpect(status().isForbidden());
        mvc.perform(put("/api/v1/admin/orders/10/status").header("Authorization", "Bearer customer")
                        .contentType("application/json").content("{\"status\":\"CONFIRMED\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(put("/api/v1/orders/10/status").header("Authorization", "Bearer customer")
                        .contentType("application/json").content("{\"status\":\"CONFIRMED\"}"))
                .andExpect(status().isForbidden());

        mvc.perform(get("/api/v1/orders").header("Authorization", "Bearer staff"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/orders/10/cancel").header("Authorization", "Bearer admin")
                        .contentType("application/json").content("{\"reason\":\"No\"}"))
                .andExpect(status().isForbidden());

        verifyNoInteractions(orders);
    }

    @Test
    void customerAndStaffEndpointsDelegateProperly() throws Exception {
        when(orders.customerOrders("user_customer", "PENDING", 0, 20))
                .thenReturn(new OrderPage(List.of(), 0, 20, 0, 0));
        when(orders.adminOrders("user_staff", "PENDING", "ORD", 0, 20))
                .thenReturn(new AdminOrderPage(List.of(), 0, 20, 0, 0));
        when(orders.transition("user_staff", 10L, Status.CONFIRMED, "OK"))
                .thenReturn(sampleDetail(10L, Status.CONFIRMED));

        mvc.perform(get("/api/v1/orders").param("status", "PENDING")
                        .header("Authorization", "Bearer customer"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        mvc.perform(get("/api/v1/admin/orders").param("status", "PENDING").param("query", "ORD")
                        .header("Authorization", "Bearer staff"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        mvc.perform(put("/api/v1/admin/orders/10/status")
                        .header("Authorization", "Bearer staff")
                        .contentType("application/json")
                        .content("{\"status\":\"CONFIRMED\",\"note\":\"OK\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("CONFIRMED"));

        when(orders.adminOrders("user_admin", null, null, 0, 20))
                .thenReturn(new AdminOrderPage(List.of(), 0, 20, 0, 0));
        when(orders.adminOrder("user_admin", 10L)).thenReturn(sampleDetail(10L, Status.CONFIRMED));
        mvc.perform(get("/api/v1/admin/orders").header("Authorization", "Bearer admin"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/admin/orders/10").header("Authorization", "Bearer admin"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.orderCode").value("ORD-10"));

        verify(orders).transition("user_staff", 10L, Status.CONFIRMED, "OK");
    }

    private void registerToken(String token, String subject, User.Role role, long id) {
        User user = new User();
        user.setId(id);
        user.setRole(role);
        user.setStatus(User.Status.ACTIVE);
        when(decoder.decode(token)).thenReturn(Jwt.withTokenValue(token).header("alg", "RS256")
                .subject(subject).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
        when(accounts.loadOrProvision(subject)).thenReturn(user);
    }

    private static OrderDetail sampleDetail(long id, Status status) {
        OffsetDateTime now = OffsetDateTime.now();
        return new OrderDetail(id, "ORD-10", status, "COD", "UNPAID", "An", "0900000000",
                "1 Street", null, BigDecimal.TEN, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.TEN,
                null, now, now, List.of(), List.of());
    }
}
