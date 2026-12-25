package vn.soopishop.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import vn.soopishop.security.ClerkJwtAuthenticationConverter;
import vn.soopishop.security.SecurityErrorHandler;

import java.util.List;

import static org.springframework.security.config.Customizer.withDefaults;

/**
 * RBAC (BR-AUTH-02) is enforced with defense-in-depth at both the HTTP filter layer
 * ({@link SecurityFilterChain} URL rules, before JSON deserialization and {@code @Valid})
 * and controller method layer ({@code @PreAuthorize}). Protected APIs require a Clerk JWT,
 * except Guest catalog reads and signed webhooks.
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http,
                                            ClerkJwtAuthenticationConverter jwtConverter,
                                            SecurityErrorHandler errorHandler) throws Exception {
        http
                .cors(withDefaults())
                .csrf(csrf -> csrf.disable())
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/actuator/health/**", "/v3/api-docs/**", "/swagger-ui/**", "/swagger-ui.html").permitAll()
                        // Signature-verified inside the controller (Svix / HMAC), not by JWT.
                        .requestMatchers(HttpMethod.POST, "/api/v1/webhooks/clerk", "/api/v1/payments/webhook/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/payments/vnpay/ipn", "/api/v1/payments/vnpay/return").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/products/*/reviews/eligibility").authenticated()
                        .requestMatchers(HttpMethod.GET, "/api/v1/categories/**", "/api/v1/brands/**", "/api/v1/products/**", "/api/v1/vouchers/active").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/cart/quote").permitAll()
                        // Defense-in-depth URL-layer RBAC (runs before JSON deserialization & @Valid).
                        .requestMatchers("/api/v1/admin/orders/**").hasAnyRole("STAFF", "ADMIN")
                        .requestMatchers("/api/v1/admin/**").hasRole("ADMIN")
                        .requestMatchers("/api/v1/staff/**", "/api/v1/inventory/**").hasAnyRole("STAFF", "ADMIN")
                        .requestMatchers(HttpMethod.PUT, "/api/v1/orders/*/status").hasAnyRole("STAFF", "ADMIN")
                        .anyRequest().authenticated())
                .oauth2ResourceServer(oauth2 -> oauth2
                        .jwt(jwt -> jwt.jwtAuthenticationConverter(jwtConverter))
                        .authenticationEntryPoint(errorHandler)
                        .accessDeniedHandler(errorHandler))
                .exceptionHandling(e -> e
                        .authenticationEntryPoint(errorHandler)
                        .accessDeniedHandler(errorHandler));
        return http.build();
    }

    @Bean
    UrlBasedCorsConfigurationSource corsConfigurationSource(
            @Value("${app.cors.allowed-origins}") List<String> allowedOrigins) {
        CorsConfiguration cors = new CorsConfiguration();
        cors.setAllowedOrigins(allowedOrigins);
        cors.setAllowedMethods(List.of("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"));
        cors.setAllowedHeaders(List.of(HttpHeaders.AUTHORIZATION, HttpHeaders.CONTENT_TYPE, "Idempotency-Key"));

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/v1/**", cors);
        return source;
    }

    /**
     * Clerk publishes keys at {issuer}/.well-known/jwks.json. Keys are fetched lazily on first request,
     * so the app still boots (seed/verify, public APIs) when CLERK_ISSUER_URI is not set; protected APIs then answer 401.
     */
    @Bean
    JwtDecoder jwtDecoder(@Value("${app.clerk.issuer-uri:}") String issuer) {
        if (issuer == null || issuer.isBlank()) {
            return token -> {
                throw new BadJwtException("CLERK_ISSUER_URI is not configured");
            };
        }
        String base = issuer.endsWith("/") ? issuer.substring(0, issuer.length() - 1) : issuer;
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withJwkSetUri(base + "/.well-known/jwks.json").build();
        decoder.setJwtValidator(JwtValidators.createDefaultWithIssuer(base));
        return decoder;
    }
}
