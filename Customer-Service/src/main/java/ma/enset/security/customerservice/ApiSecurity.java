package ma.enset.security.customerservice;

import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.*;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.*;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
@EnableMethodSecurity
class ApiSecurity {
    @Bean JwtDecoder decoder(@Value("${ebank.issuer}") String issuer, @Value("${ebank.jwks}") String jwks) {
        var decoder = NimbusJwtDecoder.withJwkSetUri(jwks).build();
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(JwtValidators.createDefaultWithIssuer(issuer),
            new JwtClaimValidator<List<String>>("aud", a -> a != null && a.contains("ebank-api")),
            new JwtClaimValidator<String>("typ", "Bearer"::equals)));
        return decoder;
    }
    @Bean SecurityFilterChain filter(HttpSecurity http) throws Exception {
        var roles = new JwtAuthenticationConverter();
        roles.setJwtGrantedAuthoritiesConverter(token -> {
            var realm = token.getClaimAsMap("realm_access");
            return realm != null && realm.get("roles") instanceof List<?> all
                ? all.stream().filter(String.class::isInstance).<GrantedAuthority>map(r -> new SimpleGrantedAuthority("ROLE_" + r)).toList()
                : List.of();
        });
        return http.csrf(c -> c.disable()).sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(a -> a
                .requestMatchers("/actuator/health", "/v3/api-docs/**", "/swagger-ui/**", "/swagger-ui.html").permitAll()
                .requestMatchers(HttpMethod.GET, "/customers/digital-access", "/api/customers/digital-access").hasRole("ADMIN")
                .requestMatchers(HttpMethod.POST, "/customers/onboarding", "/api/customers/onboarding",
                    "/customers/*/digital-access", "/api/customers/*/digital-access").hasRole("ADMIN")
                .requestMatchers(HttpMethod.POST, "/customers", "/api/customers", "/accounts", "/api/accounts").hasRole("ADMIN")
                .anyRequest().hasAnyRole("CLIENT", "ADMIN"))
            .oauth2ResourceServer(o -> o.jwt(j -> j.jwtAuthenticationConverter(roles))).build();
    }
}
