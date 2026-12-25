package ma.enset.security.gatewayservice;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.reactive.server.SecurityMockServerConfigurers.mockJwt;
import static org.springframework.security.test.web.reactive.server.SecurityMockServerConfigurers.springSecurity;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.context.ApplicationContext;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.test.web.reactive.server.WebTestClient;

@SpringBootTest(properties = "eureka.client.enabled=false")
class GatewayServiceApplicationTests {

    @Autowired RouteLocator routes;
    @Autowired ApplicationContext context;

    @Test
    void contextLoads() {
    }

    @Test
    void notificationRouteOnlyMatchesExactGetEndpoint() {
        Route route = routes.getRoutes().filter(r -> r.getId().equals("notifications")).blockFirst();
        assertThat(route).isNotNull();
        assertThat(route.getUri().toString()).isEqualTo("lb://NOTIFICATION-SERVICE");
        assertThat(matches(route, MockServerHttpRequest.get("/api/notifications?limit=25").build())).isTrue();
        assertThat(matches(route, MockServerHttpRequest.post("/api/notifications").build())).isFalse();
        assertThat(matches(route, MockServerHttpRequest.get("/api/notifications/internal").build())).isFalse();
        assertThat(matches(route, MockServerHttpRequest.get("/internal/notifications").build())).isFalse();
    }

    private boolean matches(Route route, MockServerHttpRequest request) {
        return Boolean.TRUE.equals(reactor.core.publisher.Mono.from(
                route.getPredicate().apply(MockServerWebExchange.from(request))).block());
    }

    @Test
    void notificationGatewayRequiresAuthenticationAndDeniesOtherMethodsAndPaths() {
        WebTestClient client = WebTestClient.bindToApplicationContext(context)
                .apply(springSecurity()).configureClient().build();

        client.get().uri("/api/notifications").exchange().expectStatus().isUnauthorized();
        WebTestClient authenticated = client.mutateWith(mockJwt());
        authenticated.post().uri("/api/notifications").exchange().expectStatus().isForbidden();
        authenticated.delete().uri("/api/notifications").exchange().expectStatus().isForbidden();
        authenticated.get().uri("/api/notifications/internal").exchange().expectStatus().isForbidden();
        authenticated.get().uri("/internal/notifications").exchange().expectStatus().isForbidden();
    }
}
