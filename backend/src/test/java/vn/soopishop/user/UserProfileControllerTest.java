package vn.soopishop.user;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.GlobalExceptionHandler;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.security.ClerkJwtAuthenticationConverter;
import vn.soopishop.security.SecurityErrorHandler;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.verify.DatabaseVerifier;
import vn.soopishop.user.UserProfileDtos.AddressResponse;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(UserProfileController.class)
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class, GlobalExceptionHandler.class})
class UserProfileControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder jwtDecoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean UserProfileService profiles;
    @MockitoBean DatabaseSeeder seeder;
    @MockitoBean DatabaseVerifier verifier;

    @BeforeEach
    void setUp() {
        mockUser("cust-token", "user_cust", User.Role.CUSTOMER, User.Status.ACTIVE);
        mockUser("staff-token", "user_staff", User.Role.STAFF, User.Status.ACTIVE);
        mockUser("admin-token", "user_admin", User.Role.ADMIN, User.Status.ACTIVE);
    }

    @Test
    void guestCannotAccessProfileOrAddresses() throws Exception {
        mvc.perform(patch("/api/v1/users/me")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fullName\":\"Test\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTH_UNAUTHORIZED"));

        mvc.perform(get("/api/v1/users/me/addresses"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTH_UNAUTHORIZED"));
    }

    @Test
    void customerCanUpdateOwnProfileAndInvalidBodyReturns400() throws Exception {
        var response = new UserController.MeResponse(
                1L, "user_cust", "Nguyễn Văn A", "a@soopi.vn", "0901234567",
                User.Role.CUSTOMER, User.Status.ACTIVE);
        when(profiles.updateProfile(eq("user_cust"), any())).thenReturn(response);

        mvc.perform(patch("/api/v1/users/me")
                        .header("Authorization", "Bearer cust-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fullName\":\"Nguyễn Văn A\",\"phone\":\"0901234567\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.fullName").value("Nguyễn Văn A"))
                .andExpect(jsonPath("$.data.phone").value("0901234567"));

        mvc.perform(patch("/api/v1/users/me")
                        .header("Authorization", "Bearer cust-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fullName\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }

    @Test
    void staffAndAdminCannotUseCustomerAddressBookEndpoints() throws Exception {
        mvc.perform(get("/api/v1/users/me/addresses")
                        .header("Authorization", "Bearer staff-token"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));

        mvc.perform(get("/api/v1/users/me/addresses")
                        .header("Authorization", "Bearer admin-token"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));
    }

    @Test
    void customerCanListCreateUpdateSetDefaultAndDeleteAddresses() throws Exception {
        OffsetDateTime now = OffsetDateTime.now();
        AddressResponse address = new AddressResponse(5L, "Nguyễn Văn A", "0901234567",
                "TP.HCM", "Thủ Đức", "Linh Trung", "123 Võ Văn Ngân", true, now, now);
        AddressResponse updatedAddress = new AddressResponse(5L, "Nguyễn Văn B", "0987654321",
                "TP.HCM", "Quận 1", "Bến Nghé", "2 Lê Lợi", true, now, now);
        when(profiles.listAddresses("user_cust")).thenReturn(List.of(address));
        when(profiles.createAddress(eq("user_cust"), any())).thenReturn(address);
        when(profiles.updateAddress(eq("user_cust"), eq(5L), any())).thenReturn(updatedAddress);
        when(profiles.setDefaultAddress("user_cust", 5L)).thenReturn(address);

        mvc.perform(get("/api/v1/users/me/addresses")
                        .header("Authorization", "Bearer cust-token"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(5))
                .andExpect(jsonPath("$.data[0].isDefault").value(true));

        mvc.perform(post("/api/v1/users/me/addresses")
                        .header("Authorization", "Bearer cust-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "recipientName": "Nguyễn Văn A",
                                  "recipientPhone": "0901234567",
                                  "province": "TP.HCM",
                                  "district": "Thủ Đức",
                                  "ward": "Linh Trung",
                                  "streetAddress": "123 Võ Văn Ngân",
                                  "isDefault": true
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.id").value(5));

        mvc.perform(put("/api/v1/users/me/addresses/5")
                        .header("Authorization", "Bearer cust-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "recipientName": "Nguyễn Văn B",
                                  "recipientPhone": "0987654321",
                                  "province": "TP.HCM",
                                  "district": "Quận 1",
                                  "ward": "Bến Nghé",
                                  "streetAddress": "2 Lê Lợi",
                                  "isDefault": true
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.recipientName").value("Nguyễn Văn B"))
                .andExpect(jsonPath("$.data.streetAddress").value("2 Lê Lợi"));

        mvc.perform(patch("/api/v1/users/me/addresses/5/default")
                        .header("Authorization", "Bearer cust-token"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.isDefault").value(true));

        mvc.perform(delete("/api/v1/users/me/addresses/5")
                        .header("Authorization", "Bearer cust-token"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));
    }

    @Test
    void accessingOtherUsersAddressReturns404() throws Exception {
        when(profiles.setDefaultAddress("user_cust", 999L))
                .thenThrow(new BusinessException(ErrorCode.USER_ADDRESS_NOT_FOUND));

        mvc.perform(patch("/api/v1/users/me/addresses/999/default")
                        .header("Authorization", "Bearer cust-token"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("USER_ADDRESS_NOT_FOUND"));
    }

    private void mockUser(String token, String subject, User.Role role, User.Status status) {
        Jwt jwt = new Jwt(token, Instant.now().minusSeconds(60), Instant.now().plusSeconds(300),
                Map.of("alg", "RS256"), Map.of("sub", subject));
        when(jwtDecoder.decode(token)).thenReturn(jwt);
        User user = new User();
        user.setId(subject.equals("user_cust") ? 1L : 2L);
        user.setClerkUserId(subject);
        user.setFullName(subject);
        user.setEmail(subject + "@soopi.vn");
        user.setRole(role);
        user.setStatus(status);
        when(accounts.loadOrProvision(subject)).thenReturn(user);
    }
}
