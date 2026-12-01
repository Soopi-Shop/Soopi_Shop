package vn.soopishop.clerk;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Duration;
import java.util.Optional;

/** Clerk Backend API, used only for JIT provisioning when the user.created webhook has not arrived yet. */
@Component
public class ClerkApiClient {

    private final RestClient restClient;
    private final boolean configured;

    public ClerkApiClient(@Value("${app.clerk.api-url:https://api.clerk.com/v1}") String apiUrl,
                          @Value("${app.clerk.secret-key:}") String secretKey) {
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(3));
        factory.setReadTimeout(Duration.ofSeconds(3));
        this.configured = secretKey != null && secretKey.startsWith("sk_");
        this.restClient = RestClient.builder()
                .baseUrl(apiUrl)
                .requestFactory(factory)
                .defaultHeader("Authorization", "Bearer " + secretKey)
                .build();
    }

    /** Empty when Clerk is not configured or unreachable; the caller then answers 503 AUTH_USER_NOT_SYNCED. */
    public Optional<ClerkUser> fetchUser(String clerkUserId) {
        if (!configured) {
            return Optional.empty();
        }
        try {
            return Optional.ofNullable(restClient.get()
                    .uri("/users/{id}", clerkUserId)
                    .retrieve()
                    .body(ClerkUser.class));
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }
}
