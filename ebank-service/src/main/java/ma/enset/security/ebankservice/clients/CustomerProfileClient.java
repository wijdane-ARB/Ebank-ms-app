package ma.enset.security.ebankservice.clients;

import feign.Client;
import feign.Logger;
import feign.Request;
import feign.Retryer;
import java.util.concurrent.TimeUnit;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.context.annotation.Bean;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;

/**
 * Customer identity is resolved by the Customer-Service using the current
 * authenticated user's token. Never use a service identity or caller-supplied URL.
 */
@FeignClient(name = "customer-profile", url = "${ebank.customer-url}", configuration = CustomerProfileClient.ClientConfiguration.class)
public interface CustomerProfileClient {
    @GetMapping("/api/customers/me")
    Profile me(@RequestHeader(HttpHeaders.AUTHORIZATION) String authorization);

    @GetMapping("/api/customers/{id}")
    Profile byId(@PathVariable("id") Long id, @RequestHeader(HttpHeaders.AUTHORIZATION) String authorization);

    record Profile(Long id) {}

    // Imported only into this named Feign client context. Not a global configuration.
    class ClientConfiguration {
        @Bean Client customerHttpClient() {
            // Fixed URL, no load balancer, and per-request Options below.
            return new Client.Default(null, null);
        }

        @Bean Request.Options customerHttpOptions() {
            // Never follow a redirect with the caller's bearer token. Bound both I/O phases.
            return new Request.Options(3, TimeUnit.SECONDS, 5, TimeUnit.SECONDS, false);
        }

        @Bean Retryer customerRetryer() { return Retryer.NEVER_RETRY; }
        @Bean Logger.Level customerLogLevel() { return Logger.Level.NONE; }
    }
}
