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

    @Test void aiRoutesAreExactMethodAndPathAndInternalDenied() {
        Route chat=routes.getRoutes().filter(r -> r.getId().equals("ai-chat")).blockFirst();
        Route session=routes.getRoutes().filter(r -> r.getId().equals("ai-session")).blockFirst();
        assertThat(chat).isNotNull(); assertThat(session).isNotNull();
        assertThat(chat.getUri().toString()).isEqualTo("lb://AI-AGENT-SERVICE");
        for(String path: new String[]{"/api/ai/chat","/api/ai/confirm","/api/ai/cancel"})
            assertThat(matches(chat,MockServerHttpRequest.post(path).build())).isTrue();
        assertThat(matches(chat,MockServerHttpRequest.get("/api/ai/chat").build())).isFalse();
        assertThat(matches(chat,MockServerHttpRequest.post("/internal/ai/telegram/chat").build())).isFalse();
        assertThat(matches(session,MockServerHttpRequest.delete("/api/ai/session?sessionId=demo").build())).isTrue();
        assertThat(matches(session,MockServerHttpRequest.post("/api/ai/session").build())).isFalse();
        Route docs=routes.getRoutes().filter(r -> r.getId().equals("ai-openapi")).blockFirst();
        assertThat(docs).isNotNull();
        assertThat(matches(docs,MockServerHttpRequest.get("/api/ai/openapi").build())).isTrue();
        assertThat(matches(docs,MockServerHttpRequest.get("/v3/api-docs").build())).isFalse();
        WebTestClient client=WebTestClient.bindToApplicationContext(context).apply(springSecurity()).configureClient().build();
        client.post().uri("/api/ai/chat").exchange().expectStatus().isUnauthorized();
        client.delete().uri("/api/ai/session").exchange().expectStatus().isUnauthorized();
        client.get().uri("/api/ai/openapi").exchange().expectStatus().isUnauthorized();
        WebTestClient auth=client.mutateWith(mockJwt());
        auth.post().uri("/internal/ai/telegram/chat").exchange().expectStatus().isForbidden();
        auth.get().uri("/api/ai/chat").exchange().expectStatus().isForbidden();
        auth.post().uri("/api/ai/other").exchange().expectStatus().isForbidden();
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
