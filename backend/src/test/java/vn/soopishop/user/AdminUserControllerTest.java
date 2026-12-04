package vn.soopishop.user;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import vn.soopishop.common.*;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.security.*;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.verify.DatabaseVerifier;
import java.time.Instant;
import java.util.List;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static vn.soopishop.user.AdminUserDtos.*;

@WebMvcTest(AdminUserController.class)
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class,
        GlobalExceptionHandler.class, TraceIdFilter.class})
class AdminUserControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean AdminUserService admin;
    @MockitoBean DatabaseSeeder seeder;
    @MockitoBean DatabaseVerifier verifier;
    User currentAdmin;

    @BeforeEach void setup() {
        for (User.Role role : User.Role.values()) {
            User user = new User();
            user.setId(1L);
            user.setRole(role);
            user.setStatus(User.Status.ACTIVE);
            String token = role.name().toLowerCase();
            when(decoder.decode(token)).thenReturn(Jwt.withTokenValue(token).header("alg", "RS256")
                    .subject("user_" + token).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
            when(accounts.loadOrProvision("user_" + token)).thenReturn(user);
            if (role == User.Role.ADMIN) currentAdmin = user;
        }
    }

    @Test void guestCustomerAndStaffCannotUseAnyAccountEndpoint() throws Exception {
        for (String token : List.of("", "customer", "staff")) {
            var requests = List.of(get("/api/v1/admin/users"),
                    patch("/api/v1/admin/users/2/role").contentType("application/json").content("{\"role\":\"ADMIN\"}"),
                    patch("/api/v1/admin/users/2/status").contentType("application/json").content("{\"status\":\"LOCKED\"}"));
            for (var request : requests) {
                if (!token.isEmpty()) request.header("Authorization", "Bearer " + token);
                mvc.perform(request).andExpect(status().is(token.isEmpty() ? 401 : 403))
                        .andExpect(jsonPath("$.success").value(false));
            }
        }
        verifyNoInteractions(admin);
    }

    @Test void adminCanListWithFiltersAndPagination() throws Exception {
        when(admin.list("An", User.Role.STAFF, User.Status.LOCKED, 1, 10))
                .thenReturn(new AccountPage(List.of(), 1, 10, 0, 0));
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer admin")
                        .param("query", "An").param("role", "STAFF").param("status", "LOCKED").param("page", "1").param("size", "10"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.page").value(1));
        verify(admin).list("An", User.Role.STAFF, User.Status.LOCKED, 1, 10);
    }

    @Test void adminCanChangeRoleAndStatus() throws Exception {
        mvc.perform(patch("/api/v1/admin/users/2/role").header("Authorization", "Bearer admin")
                        .contentType("application/json").content("{\"role\":\"STAFF\"}"))
                .andExpect(status().isOk());
        mvc.perform(patch("/api/v1/admin/users/2/status").header("Authorization", "Bearer admin")
                        .contentType("application/json").content("{\"status\":\"ACTIVE\"}"))
                .andExpect(status().isOk());
        verify(admin).changeRole("user_admin", 2, User.Role.STAFF);
        verify(admin).changeStatus("user_admin", 2, User.Status.ACTIVE);
    }

    @Test void missingNullAndUnknownValuesAreBadRequests() throws Exception {
        for (String body : List.of("{}", "{\"role\":null}", "{\"role\":\"OWNER\"}")) {
            mvc.perform(patch("/api/v1/admin/users/2/role").header("Authorization", "Bearer admin")
                            .contentType("application/json").content(body))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        }
        for (String body : List.of("{}", "{\"status\":null}", "{\"status\":\"DELETED\"}")) {
            mvc.perform(patch("/api/v1/admin/users/2/status").header("Authorization", "Bearer admin")
                            .contentType("application/json").content(body))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer admin").param("role", "OWNER"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(admin);
    }

    @Test void numericRoleAndStatusMustNotBeInterpretedAsEnumPositions() throws Exception {
        for (String value : List.of("2", "\"2\"")) {
            mvc.perform(patch("/api/v1/admin/users/2/role").header("Authorization", "Bearer admin")
                            .contentType("application/json").content("{\"role\":" + value + "}"))
                    .andExpect(status().isBadRequest());
        }
        for (String value : List.of("1", "\"1\"")) {
            mvc.perform(patch("/api/v1/admin/users/2/status").header("Authorization", "Bearer admin")
                            .contentType("application/json").content("{\"status\":" + value + "}"))
                    .andExpect(status().isBadRequest());
        }
        verifyNoInteractions(admin);
    }

    @Test void changedDatabaseRoleAndLockTakeEffectWithSameToken() throws Exception {
        when(admin.list("", null, null, 0, 20)).thenReturn(new AccountPage(List.of(), 0, 20, 0, 0));
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer admin")).andExpect(status().isOk());
        currentAdmin.setRole(User.Role.STAFF);
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer admin")).andExpect(status().isForbidden());
        currentAdmin.setRole(User.Role.ADMIN);
        currentAdmin.setStatus(User.Status.LOCKED);
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer admin"))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.error.code").value("AUTH_ACCOUNT_LOCKED"));
        currentAdmin.setStatus(User.Status.ACTIVE);
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer admin")).andExpect(status().isOk());
        verify(admin, times(2)).list("", null, null, 0, 20);
    }

    @Test void errorsUseSharedEnvelope() throws Exception {
        when(admin.changeRole("user_admin", 1, User.Role.CUSTOMER))
                .thenThrow(new BusinessException(ErrorCode.USER_LAST_ADMIN_REQUIRED));
        mvc.perform(patch("/api/v1/admin/users/1/role").header("Authorization", "Bearer admin")
                        .contentType("application/json").content("{\"role\":\"CUSTOMER\"}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error.code").value("USER_LAST_ADMIN_REQUIRED"))
                .andExpect(jsonPath("$.traceId").isNotEmpty());
    }

    @Test void expiredAndForgedTokensCannotListOrMutate() throws Exception {
        for (String token : List.of("expired", "forged")) {
            when(decoder.decode(token)).thenThrow(new BadJwtException("Invalid JWT"));
            mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + token)).andExpect(status().isUnauthorized());
            mvc.perform(patch("/api/v1/admin/users/2/role").header("Authorization", "Bearer " + token)
                            .contentType("application/json").content("{\"role\":\"ADMIN\"}"))
                    .andExpect(status().isUnauthorized());
        }
        verifyNoInteractions(admin);
    }
}
