package vn.soopishop.cart;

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
import vn.soopishop.cart.CartDtos.CartItemResponse;
import vn.soopishop.cart.CartDtos.CartResponse;
import vn.soopishop.cart.CartDtos.ProductVariantOption;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.common.GlobalExceptionHandler;
import vn.soopishop.common.TraceIdFilter;
import vn.soopishop.config.SecurityConfig;
import vn.soopishop.security.ClerkJwtAuthenticationConverter;
import vn.soopishop.security.SecurityErrorHandler;
import vn.soopishop.seed.DatabaseSeeder;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;
import vn.soopishop.verify.DatabaseVerifier;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(CartController.class)
@Import({SecurityConfig.class, ClerkJwtAuthenticationConverter.class, SecurityErrorHandler.class,
        GlobalExceptionHandler.class, TraceIdFilter.class})
class CartControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean UserAccountService accounts;
    @MockitoBean CartService cart;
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
    }

    private static CartResponse sampleCart() {
        CartItemResponse item = new CartItemResponse(
                11L, 100L, 10L, "AMD Ryzen 7 7800X3D", "amd-ryzen-7-7800x3d", "Box", "AMD-7800X3D",
                new BigDecimal("10990000.00"), new BigDecimal("9890000.00"), 2, 5,
                new BigDecimal("21980000.00"), new BigDecimal("2200000.00"), new BigDecimal("19780000.00"),
                "https://img/cpu.png", true, null);
        return new CartResponse(1L, List.of(item),
                new BigDecimal("21980000.00"), new BigDecimal("2200000.00"), new BigDecimal("19780000.00"),
                2, false, List.of());
    }

    @Test
    void guestStaffAndAdminCannotAccessProtectedCartEndpoints() throws Exception {
        for (String token : List.of("", "staff", "admin")) {
            var requests = List.of(
                    get("/api/v1/cart"),
                    post("/api/v1/cart/items").contentType(MediaType.APPLICATION_JSON).content("{\"variantId\":1,\"quantity\":1}"),
                    patch("/api/v1/cart/items/1").contentType(MediaType.APPLICATION_JSON).content("{\"quantity\":2}"),
                    delete("/api/v1/cart/items/1"),
                    post("/api/v1/cart/sync").contentType(MediaType.APPLICATION_JSON).content("{\"items\":[]}"));
            for (var req : requests) {
                if (!token.isEmpty()) req.header("Authorization", "Bearer " + token);
                mvc.perform(req)
                        .andExpect(status().is(token.isEmpty() ? 401 : 403))
                        .andExpect(jsonPath("$.success").value(false));
            }
        }
        verifyNoInteractions(cart);
    }

    @Test
    void customerCanReadAddUpdateDeleteAndSyncCart() throws Exception {
        when(cart.getCart("user_customer")).thenReturn(sampleCart());
        when(cart.addItem("user_customer", 100L, 2)).thenReturn(sampleCart());
        when(cart.updateItem("user_customer", 11L, 3)).thenReturn(sampleCart());
        when(cart.removeItem("user_customer", 11L)).thenReturn(new CartResponse(1L, List.of(),
                BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, 0, false, List.of()));
        when(cart.syncGuestCart(eq("user_customer"), eq("sync-batch-1"), any())).thenReturn(sampleCart());
        when(cart.syncGuestCart(eq("user_customer"), eq("hdr-batch-2"), any())).thenReturn(sampleCart());

        mvc.perform(get("/api/v1/cart").header("Authorization", "Bearer customer"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.cartId").value(1))
                .andExpect(jsonPath("$.data.subtotalAmount").value(19780000))
                .andExpect(jsonPath("$.data.items[0].availableStock").value(5));

        mvc.perform(post("/api/v1/cart/items").header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"variantId\":100,\"quantity\":2}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(2));

        mvc.perform(patch("/api/v1/cart/items/11").header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"quantity\":3}"))
                .andExpect(status().isOk());

        mvc.perform(delete("/api/v1/cart/items/11").header("Authorization", "Bearer customer"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalItems").value(0));

        mvc.perform(post("/api/v1/cart/sync").header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"syncId\":\"sync-batch-1\",\"items\":[{\"variantId\":100,\"quantity\":2}]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].sku").value("AMD-7800X3D"));

        mvc.perform(post("/api/v1/cart/sync")
                        .header("Authorization", "Bearer customer")
                        .header("Idempotency-Key", "hdr-batch-2")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"variantId\":100,\"quantity\":2}]}"))
                .andExpect(status().isOk());

        mvc.perform(post("/api/v1/cart/sync")
                        .header("Authorization", "Bearer customer")
                        .header("Idempotency-Key", "hdr-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"syncId\":\"body-key\",\"items\":[{\"variantId\":100,\"quantity\":2}]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
    }

    @Test
    void stockExceededReturns409WithAvailableStockMetadata() throws Exception {
        when(cart.addItem("user_customer", 100L, 10)).thenThrow(new BusinessException(
                ErrorCode.CART_EXCEEDS_STOCK, "Chỉ còn 5 sản phẩm trong kho", Map.of("availableStock", 5)));

        mvc.perform(post("/api/v1/cart/items").header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"variantId\":100,\"quantity\":10}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("CART_EXCEEDS_STOCK"))
                .andExpect(jsonPath("$.error.metadata.availableStock").value(5))
                .andExpect(jsonPath("$.traceId").isNotEmpty());
    }

    @Test
    void invalidPayloadsReturnValidationError() throws Exception {
        mvc.perform(post("/api/v1/cart/items").header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"variantId\":0,\"quantity\":0}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));

        mvc.perform(patch("/api/v1/cart/items/11").header("Authorization", "Bearer customer")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"quantity\":-2}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_ERROR"));
        verifyNoInteractions(cart);
    }

    @Test
    void publicGuestQuoteAndProductVariantsAreAccessibleWithoutJwt() throws Exception {
        when(cart.quoteGuestCart(any())).thenReturn(sampleCart());
        when(cart.productVariants(10L)).thenReturn(List.of(new ProductVariantOption(
                100L, 10L, "AMD Ryzen 7 7800X3D", "amd-ryzen-7-7800x3d", "AMD-7800X3D", "Box",
                new BigDecimal("10990000"), new BigDecimal("9890000"), 5, "https://img/cpu.png")));

        mvc.perform(post("/api/v1/cart/quote")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"variantId\":100,\"quantity\":2}]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.subtotalAmount").value(19780000));

        mvc.perform(get("/api/v1/products/10/variants"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].sku").value("AMD-7800X3D"));
        verifyNoInteractions(decoder);
    }
}
