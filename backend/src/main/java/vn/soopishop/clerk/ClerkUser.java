package vn.soopishop.clerk;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;

import java.util.List;

/** Clerk User object — same shape in webhook `data` and Backend API GET /v1/users/{id}. */
@JsonIgnoreProperties(ignoreUnknown = true)
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record ClerkUser(
        String id,
        String firstName,
        String lastName,
        String primaryEmailAddressId,
        List<EmailAddress> emailAddresses,
        String primaryPhoneNumberId,
        List<PhoneNumber> phoneNumbers
) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record EmailAddress(String id, String emailAddress) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record PhoneNumber(String id, String phoneNumber) {}

    public String primaryEmail() {
        if (emailAddresses == null || emailAddresses.isEmpty()) {
            return null;
        }
        return emailAddresses.stream()
                .filter(e -> e.id() != null && e.id().equals(primaryEmailAddressId))
                .findFirst()
                .orElse(emailAddresses.get(0))
                .emailAddress();
    }

    public String primaryPhone() {
        if (phoneNumbers == null || phoneNumbers.isEmpty()) {
            return null;
        }
        return phoneNumbers.stream()
                .filter(p -> p.id() != null && p.id().equals(primaryPhoneNumberId))
                .findFirst()
                .orElse(phoneNumbers.get(0))
                .phoneNumber();
    }

    /** users.full_name is NOT NULL VARCHAR(150): fall back to the email local-part. */
    public String fullName() {
        String name = ((firstName == null ? "" : firstName) + " " + (lastName == null ? "" : lastName)).trim();
        if (name.isEmpty()) {
            String email = primaryEmail();
            name = email != null ? email.substring(0, email.indexOf('@') > 0 ? email.indexOf('@') : email.length()) : id;
        }
        return name.length() > 150 ? name.substring(0, 150) : name;
    }
}
