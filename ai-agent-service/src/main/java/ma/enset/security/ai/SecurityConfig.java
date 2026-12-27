package ma.enset.security.ai;

import jakarta.servlet.DispatcherType;
import java.util.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.*;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.*;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
class SecurityConfig {
    static final List<String> ROLES=List.of("CLIENT","CONSEILLER","ADMIN");
    static List<String> roleNames(Jwt jwt) {
        Map<String,Object> realm=jwt.getClaimAsMap("realm_access");
        if(realm==null || !(realm.get("roles") instanceof Collection<?> roles)) return List.of();
        return roles.stream().filter(String.class::isInstance).map(String.class::cast).filter(ROLES::contains).distinct().toList();
    }
    @Bean JwtDecoder jwtDecoder(@Value("${ebank.issuer}") String issuer,@Value("${ebank.jwks}") String jwks) {
        NimbusJwtDecoder decoder=NimbusJwtDecoder.withJwkSetUri(jwks).build();
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(JwtValidators.createDefaultWithIssuer(issuer), jwt -> {
            if(jwt.getAudience()!=null && jwt.getAudience().contains("ebank-api") && jwt.getSubject()!=null
                    && !jwt.getSubject().isBlank() && "Bearer".equals(jwt.getClaimAsString("typ")))
                return OAuth2TokenValidatorResult.success();
            return OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token","JWT invalide",null));
        }));
        return decoder;
    }
    @Bean SecurityFilterChain security(HttpSecurity http) throws Exception {
        JwtAuthenticationConverter converter=new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(jwt -> roleNames(jwt).size()!=1 ? List.of()
            : List.of(new SimpleGrantedAuthority("ROLE_"+roleNames(jwt).getFirst())));
        return http.csrf(c->c.disable()).sessionManagement(s->s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(a->a.dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                .requestMatchers(HttpMethod.GET,"/actuator/health","/v3/api-docs/**","/swagger-ui/**","/swagger-ui.html").permitAll()
                // Private Telegram endpoints validate a dedicated scoped secret in the controller; never route through the public gateway.
                .requestMatchers("/internal/ai/telegram/**").permitAll()
                .requestMatchers("/api/ai/**").hasAnyRole("CLIENT","CONSEILLER","ADMIN")
                .anyRequest().denyAll())
            .oauth2ResourceServer(r->r.jwt(j->j.jwtAuthenticationConverter(converter))).build();
    }
    static boolean secretMatches(String supplied,String expected) {
        return supplied!=null && expected!=null && expected.length()>=32 && supplied.length()<=512 &&
            MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8),supplied.getBytes(StandardCharsets.UTF_8));
    }
}
