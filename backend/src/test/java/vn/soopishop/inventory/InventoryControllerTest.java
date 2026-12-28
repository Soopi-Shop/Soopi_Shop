package vn.soopishop.inventory;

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
import vn.soopishop.common.PageMeta;
import vn.soopishop.common.TraceIdFilter;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.inventory.InventoryDtos.InventorySkuItem;
import vn.soopishop.inventory.InventoryDtos.InventorySkuPage;
import vn.soopishop.inventory.InventoryDtos.InventoryTransactionPage;
import vn.soopishop.inventory.InventoryDtos.InventoryTransactionView;
import vn.soopishop.inventory.InventoryDtos.StockMutationResult;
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

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(InventoryController.class)
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class,
        GlobalExceptionHandler.class, TraceIdFilter.class})
class InventoryControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean InventoryService inventory;
    @MockitoBean DatabaseSeeder seeder;
    @MockitoBean DatabaseVerifier verifier;

    @BeforeEach
    void setup() {
        for (User.Role role : User.Role.values()) {
            User user = new User();
            user.setId(role.ordinal() + 1L);
            user.setRole(role);
            user.setStatus(User.Status.ACTIVE);
            String token = role.name().toLowerCase();
            when(decoder.decode(token)).thenReturn(Jwt.withTokenValue(token).header("alg", "RS256")
                    .subject("user_" + token).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
            when(accounts.loadOrProvision("user_" + token)).thenReturn(user);
        }
        User locked = new User();
        locked.setId(99L);
        locked.setRole(User.Role.STAFF);
        locked.setStatus(User.Status.LOCKED);
        when(decoder.decode("locked")).thenReturn(Jwt.withTokenValue("locked").header("alg", "RS256")
                .subject("user_locked").issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build());
        when(accounts.loadOrProvision("user_locked")).thenReturn(locked);
    }

    @Test
    void guestIsUnauthorizedAndCustomerIsForbidden() throws Exception {
        mvc.perform(get("/api/v1/inventory/skus"))
                .andExpect(status().isUnauthorized());

        mvc.perform(get("/api/v1/inventory/skus")
                        .header("Authorization", "Bearer customer"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_FORBIDDEN"));

        mvc.perform(post("/api/v1/inventory/stock-in")
                        .header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"variantId\":1,\"quantity\":5}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void staffAndAdminCanListAndMutateInventory() throws Exception {
        InventorySkuItem sku = new InventorySkuItem(
                10L, 100L, "AMD Ryzen 7 7800X3D", "ACTIVE", "CPU", "AMD",
                "AMD-7800X3D", "Box", 15, 5, true, false, false,
                new BigDecimal("9900000"), OffsetDateTime.now());
        when(inventory.listSkus(eq("user_staff"), anyString(), anyString(), any(), any(), anyInt(), anyInt()))
                .thenReturn(new InventoryService.InventorySkuResult(
                        new InventorySkuPage(List.of(sku), 0, 20, 1, 1, 0, 0),
                        PageMeta.of(0, 20, 1, "outOfStock,desc;lowStock,desc;stockQuantity,asc")));

        mvc.perform(get("/api/v1/inventory/skus")
                        .header("Authorization", "Bearer staff"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].sku").value("AMD-7800X3D"))
                .andExpect(jsonPath("$.meta.totalElements").value(1))
                .andExpect(jsonPath("$.meta.sort").value("outOfStock,desc;lowStock,desc;stockQuantity,asc"));

        InventoryTransactionView tx = new InventoryTransactionView(
                1L, 10L, "AMD-7800X3D", "AMD Ryzen 7 7800X3D", "Box", null,
                "STOCK_IN", 5, 10, 15, "Lô 1", 2L, "Admin", "admin@soopi.vn", OffsetDateTime.now());
        when(inventory.stockIn(eq("user_admin"), any()))
                .thenReturn(new StockMutationResult(sku, tx, false));

        mvc.perform(post("/api/v1/inventory/stock-in")
                        .header("Authorization", "Bearer admin")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"variantId\":10,\"quantity\":10,\"note\":\"Lô 1\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.transaction.transactionType").value("STOCK_IN"));

        when(inventory.listTransactions(eq("user_staff"), isNull(), anyString(), anyString(), anyInt(), anyInt()))
                .thenReturn(new InventoryTransactionPage(List.of(tx), 0, 20, 1, 1));

        mvc.perform(get("/api/v1/inventory/transactions")
                        .header("Authorization", "Bearer staff"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].quantityAfter").value(15));
    }

    @Test
    void adjustmentRequiresNonBlankReason() throws Exception {
        mvc.perform(post("/api/v1/inventory/adjustments")
                        .header("Authorization", "Bearer staff")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"variantId\":10,\"quantityChange\":-2,\"reason\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }

    @Test
    void listSkusReflectsSortInPageMetaAndRejectsUnknownSort() throws Exception {
        when(inventory.listSkus(eq("user_staff"), anyString(), anyString(), any(), eq("price,desc"), anyInt(), anyInt()))
                .thenReturn(new InventoryService.InventorySkuResult(
                        new InventorySkuPage(List.of(), 0, 20, 0, 0, 0, 0),
                        PageMeta.of(0, 20, 0, "price,desc")));

        mvc.perform(get("/api/v1/inventory/skus")
                        .header("Authorization", "Bearer staff")
                        .param("sort", "price,desc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.meta.sort").value("price,desc"));

        when(inventory.listSkus(eq("user_staff"), anyString(), anyString(), any(), eq("unknown,asc"), anyInt(), anyInt()))
                .thenThrow(new BusinessException(ErrorCode.VALIDATION_ERROR, "Tham số sắp xếp tồn kho không hợp lệ", null));

        mvc.perform(get("/api/v1/inventory/skus")
                        .header("Authorization", "Bearer staff")
                        .param("sort", "unknown,asc"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }

    @Test
    void lockedUserWithInvalidSortReceivesAccountLockedNotValidationError() throws Exception {
        mvc.perform(get("/api/v1/inventory/skus")
                        .header("Authorization", "Bearer locked")
                        .param("sort", "unknown,asc"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_ACCOUNT_LOCKED"));
        verify(inventory, never()).listSkus(eq("user_locked"), anyString(), anyString(), any(), any(), anyInt(), anyInt());

        when(inventory.listSkus(eq("user_staff"), anyString(), anyString(), any(), eq("bad,sort"), anyInt(), anyInt()))
                .thenThrow(new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED));

        mvc.perform(get("/api/v1/inventory/skus")
                        .header("Authorization", "Bearer staff")
                        .param("sort", "bad,sort"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("AUTH_ACCOUNT_LOCKED"));
    }
}
