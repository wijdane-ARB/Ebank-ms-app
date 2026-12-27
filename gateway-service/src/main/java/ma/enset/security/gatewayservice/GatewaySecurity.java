package ma.enset.security.gatewayservice;

import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.*;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.web.server.ServerHttpSecurity;
import org.springframework.security.oauth2.core.*;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.security.web.server.SecurityWebFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.reactive.*;

@Configuration
class GatewaySecurity {
    @Bean ReactiveJwtDecoder decoder(@Value("${ebank.issuer}") String issuer, @Value("${ebank.jwks}") String jwks) {
        var decoder = NimbusReactiveJwtDecoder.withJwkSetUri(jwks).build();
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(JwtValidators.createDefaultWithIssuer(issuer),
            new JwtClaimValidator<List<String>>("aud", a -> a != null && a.contains("ebank-api")),
            new JwtClaimValidator<String>("typ", "Bearer"::equals)));
        return decoder;
    }
    @Bean CorsConfigurationSource cors(@Value("${ebank.frontend}") String origin) {
        CorsConfiguration c = new CorsConfiguration();
        c.setAllowedOrigins(List.of(origin));
        c.setAllowedMethods(List.of("GET", "POST", "DELETE", "OPTIONS"));
        c.setAllowedHeaders(List.of("Authorization", "Content-Type", "Idempotency-Key"));
        c.setMaxAge(600L);
        UrlBasedCorsConfigurationSource src = new UrlBasedCorsConfigurationSource();
        src.registerCorsConfiguration("/**", c);
        return src;
    }
    @Bean SecurityWebFilterChain security(ServerHttpSecurity http) {
        return http.csrf(ServerHttpSecurity.CsrfSpec::disable).cors(Customizer.withDefaults())
            .authorizeExchange(a -> a
                .pathMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                .pathMatchers("/actuator/health").permitAll()
                .pathMatchers(HttpMethod.GET, "/api/notifications").authenticated()
                .pathMatchers(HttpMethod.POST,"/api/ai/chat","/api/ai/confirm","/api/ai/cancel").authenticated()
                .pathMatchers(HttpMethod.DELETE,"/api/ai/session").authenticated()
                .pathMatchers(HttpMethod.GET,"/api/ai/openapi").authenticated()
                .pathMatchers("/accounts", "/accounts/**", "/customers", "/customers/**",
                    "/api/accounts", "/api/accounts/**", "/api/customers", "/api/customers/**",
                    "/api/credits", "/api/credits/**", "/api/advisor/**", "/api/telegram/**").authenticated()
                .anyExchange().denyAll())
            .oauth2ResourceServer(o -> o.jwt(Customizer.withDefaults())).build();
    }
}
