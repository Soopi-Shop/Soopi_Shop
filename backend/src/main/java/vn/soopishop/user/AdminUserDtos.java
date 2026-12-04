package vn.soopishop.user;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.List;

public final class AdminUserDtos {
    private AdminUserDtos() {}

    public record Account(long id, String clerkUserId, String fullName, String email, String phone,
                          User.Role role, User.Status status, OffsetDateTime createdAt, OffsetDateTime updatedAt,
                          OffsetDateTime clerkDeletedAt) {}
    public record AccountPage(List<Account> items, int page, int size, long totalElements, long totalPages) {}
    public record RoleRequest(
            @NotNull @Pattern(regexp = "CUSTOMER|STAFF|ADMIN")
            @Schema(allowableValues = {"CUSTOMER", "STAFF", "ADMIN"}) String role) {}
    public record StatusRequest(
            @NotNull @Pattern(regexp = "ACTIVE|LOCKED")
            @Schema(allowableValues = {"ACTIVE", "LOCKED"}) String status) {}
}
