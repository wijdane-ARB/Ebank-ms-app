package ma.enset.security.credit;

import jakarta.servlet.DispatcherType;
import java.util.Collection;
import java.util.List;
import java.util.Map;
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
    @Bean JwtDecoder jwtDecoder(@Value("${ebank.issuer}") String issuer,@Value("${ebank.jwks}") String jwks) {
        NimbusJwtDecoder decoder=NimbusJwtDecoder.withJwkSetUri(jwks).build();
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(JwtValidators.createDefaultWithIssuer(issuer),jwt->{
            if(jwt.getAudience()!=null && jwt.getAudience().contains("ebank-api")
                && jwt.getSubject()!=null && !jwt.getSubject().isBlank()
                && "Bearer".equals(jwt.getClaimAsString("typ"))) return OAuth2TokenValidatorResult.success();
            return OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token","Type, audience ou sujet invalide",null));
        }));
        return decoder;
    }
    @Bean SecurityFilterChain creditSecurity(HttpSecurity http) throws Exception {
        JwtAuthenticationConverter converter=new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(jwt->{
            Map<String,Object> realm=jwt.getClaimAsMap("realm_access");
            if(realm==null || !(realm.get("roles") instanceof Collection<?> roles)) return List.of();
            return roles.stream().filter(String.class::isInstance).map(String.class::cast)
                    .filter(List.of("CLIENT","CONSEILLER","ADMIN")::contains)
                    .map(r->new SimpleGrantedAuthority("ROLE_"+r)).map(org.springframework.security.core.GrantedAuthority.class::cast).toList();
        });
        return http.csrf(c->c.disable()).sessionManagement(s->s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(a->a
                .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                .requestMatchers(HttpMethod.GET,"/actuator/health","/v3/api-docs/**","/swagger-ui/**","/swagger-ui.html").permitAll()
                // Every internal endpoint requires its scoped machine key in InternalApi.
                .requestMatchers("/internal/telegram/**","/internal/mcp/**").permitAll()
                .requestMatchers(HttpMethod.GET,"/internal/ai/telegram/link/*","/internal/ai/telegram/credits","/internal/ai/telegram/credits/*").permitAll()
                .requestMatchers(HttpMethod.POST,"/internal/ai/telegram/grants").permitAll()
                .requestMatchers("/api/credits","/api/credits/**","/api/telegram/**").hasRole("CLIENT")
                .requestMatchers("/api/advisor/**").hasRole("CONSEILLER")
                .anyRequest().denyAll())
            .oauth2ResourceServer(r->r.jwt(j->j.jwtAuthenticationConverter(converter))).build();
    }
}
