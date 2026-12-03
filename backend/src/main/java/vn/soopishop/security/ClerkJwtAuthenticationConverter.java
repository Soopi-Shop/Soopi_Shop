package vn.soopishop.security;

import org.springframework.core.convert.converter.Converter;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Component;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import vn.soopishop.user.User;
import vn.soopishop.user.UserAccountService;

import java.util.List;

/** Clerk JWT `sub` -> users.clerk_user_id -> ROLE_{users.role}. Role comes from our DB, never from the token (BR-AUTH-02). */
@Component
public class ClerkJwtAuthenticationConverter implements Converter<Jwt, AbstractAuthenticationToken> {

    private final UserAccountService accounts;

    public ClerkJwtAuthenticationConverter(UserAccountService accounts) {
        this.accounts = accounts;
    }

    @Override
    public AbstractAuthenticationToken convert(Jwt jwt) {
        User user;
        try {
            user = accounts.loadOrProvision(jwt.getSubject());
        } catch (BusinessException e) {
            throw new ApiAuthException(e.code(), e.metadata());
        }
        if (user.getStatus() == User.Status.LOCKED) {
            throw new ApiAuthException(ErrorCode.AUTH_ACCOUNT_LOCKED, null);
        }
        return new JwtAuthenticationToken(jwt,
                List.of(new SimpleGrantedAuthority("ROLE_" + user.getRole().name())),
                jwt.getSubject());
    }
}
