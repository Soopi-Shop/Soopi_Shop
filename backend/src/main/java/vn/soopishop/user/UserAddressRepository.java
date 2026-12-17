package vn.soopishop.user;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import vn.soopishop.user.UserController.MeResponse;
import vn.soopishop.user.UserProfileDtos.AddressResponse;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

@Repository
public class UserAddressRepository {

    private final JdbcTemplate jdbc;

    public UserAddressRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record UserLockState(User.Role role, User.Status status) {}

    /** Serializes profile/address mutations per user without blocking FK checks from orders/carts, returning fresh role/status. */
    public Optional<UserLockState> lockUser(long userId) {
        return jdbc.query("SELECT role, status FROM users WHERE id = ? FOR NO KEY UPDATE",
                (rs, rowNum) -> new UserLockState(
                        User.Role.valueOf(rs.getString("role")),
                        User.Status.valueOf(rs.getString("status"))
                ), userId).stream().findFirst();
    }

    public Optional<MeResponse> updateProfile(long userId, String fullName, String phone) {
        return jdbc.query("""
                UPDATE users
                SET full_name = ?, phone = ?, profile_customized_at = NOW(), updated_at = NOW()
                WHERE id = ? AND status = 'ACTIVE'
                RETURNING id, clerk_user_id, full_name, email, phone, role, status
                """, (rs, rowNum) -> new MeResponse(
                rs.getLong("id"),
                rs.getString("clerk_user_id"),
                rs.getString("full_name"),
                rs.getString("email"),
                rs.getString("phone"),
                User.Role.valueOf(rs.getString("role")),
                User.Status.valueOf(rs.getString("status"))
        ), fullName, phone, userId).stream().findFirst();
    }

    public List<AddressResponse> findByUserId(long userId) {
        return jdbc.query("""
                SELECT id, recipient_name, recipient_phone, province, district, ward,
                       street_address, is_default, created_at, updated_at
                FROM user_addresses
                WHERE user_id = ?
                ORDER BY is_default DESC, updated_at DESC, id DESC
                """, this::mapRow, userId);
    }

    public Optional<AddressResponse> findByIdAndUserId(long addressId, long userId) {
        return jdbc.query("""
                SELECT id, recipient_name, recipient_phone, province, district, ward,
                       street_address, is_default, created_at, updated_at
                FROM user_addresses
                WHERE id = ? AND user_id = ?
                """, this::mapRow, addressId, userId).stream().findFirst();
    }

    public long countByUserId(long userId) {
        Long count = jdbc.queryForObject("SELECT COUNT(*) FROM user_addresses WHERE user_id = ?", Long.class, userId);
        return count == null ? 0L : count;
    }

    public void clearDefault(long userId) {
        jdbc.update("""
                UPDATE user_addresses
                SET is_default = FALSE, updated_at = NOW()
                WHERE user_id = ? AND is_default = TRUE
                """, userId);
    }

    public AddressResponse insert(long userId, String recipientName, String recipientPhone,
                                  String province, String district, String ward,
                                  String streetAddress, boolean isDefault) {
        return jdbc.queryForObject("""
                INSERT INTO user_addresses
                    (user_id, recipient_name, recipient_phone, province, district, ward, street_address, is_default)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                RETURNING id, recipient_name, recipient_phone, province, district, ward,
                          street_address, is_default, created_at, updated_at
                """, this::mapRow, userId, recipientName, recipientPhone, province, district, ward, streetAddress, isDefault);
    }

    public Optional<AddressResponse> update(long addressId, long userId, String recipientName, String recipientPhone,
                                            String province, String district, String ward,
                                            String streetAddress, boolean isDefault) {
        return jdbc.query("""
                UPDATE user_addresses
                SET recipient_name = ?,
                    recipient_phone = ?,
                    province = ?,
                    district = ?,
                    ward = ?,
                    street_address = ?,
                    is_default = ?,
                    updated_at = NOW()
                WHERE id = ? AND user_id = ?
                RETURNING id, recipient_name, recipient_phone, province, district, ward,
                          street_address, is_default, created_at, updated_at
                """, this::mapRow, recipientName, recipientPhone, province, district, ward, streetAddress,
                isDefault, addressId, userId).stream().findFirst();
    }

    public Optional<AddressResponse> markDefault(long addressId, long userId) {
        return jdbc.query("""
                UPDATE user_addresses
                SET is_default = TRUE, updated_at = NOW()
                WHERE id = ? AND user_id = ?
                RETURNING id, recipient_name, recipient_phone, province, district, ward,
                          street_address, is_default, created_at, updated_at
                """, this::mapRow, addressId, userId).stream().findFirst();
    }

    public int delete(long addressId, long userId) {
        return jdbc.update("DELETE FROM user_addresses WHERE id = ? AND user_id = ?", addressId, userId);
    }

    public Optional<Long> findLatestAddressIdExcluding(long userId, Long excludeId) {
        if (excludeId == null) {
            return jdbc.query("""
                    SELECT id FROM user_addresses
                    WHERE user_id = ?
                    ORDER BY updated_at DESC, id DESC
                    LIMIT 1
                    """, (rs, rowNum) -> rs.getLong("id"), userId).stream().findFirst();
        }
        return jdbc.query("""
                SELECT id FROM user_addresses
                WHERE user_id = ? AND id <> ?
                ORDER BY updated_at DESC, id DESC
                LIMIT 1
                """, (rs, rowNum) -> rs.getLong("id"), userId, excludeId).stream().findFirst();
    }

    private AddressResponse mapRow(ResultSet rs, int rowNum) throws SQLException {
        return new AddressResponse(
                rs.getLong("id"),
                rs.getString("recipient_name"),
                rs.getString("recipient_phone"),
                rs.getString("province"),
                rs.getString("district"),
                rs.getString("ward"),
                rs.getString("street_address"),
                rs.getBoolean("is_default"),
                rs.getObject("created_at", OffsetDateTime.class),
                rs.getObject("updated_at", OffsetDateTime.class)
        );
    }
}
