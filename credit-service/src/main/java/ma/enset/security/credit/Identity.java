package ma.enset.security.credit;

import java.net.http.HttpClient;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;
import org.springframework.web.client.*;
import org.springframework.web.server.ResponseStatusException;

@Component
class Identity {
    record Owner(String ownerKey,long customerId) {}
    record Customer(Long id) {}
    private final RestClient customer;
    Identity(@Value("${ebank.customer-url}") String url) {
        var factory=new JdkClientHttpRequestFactory(HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3)).followRedirects(HttpClient.Redirect.NEVER).build());
        factory.setReadTimeout(Duration.ofSeconds(5));
        customer=RestClient.builder().baseUrl(url).requestFactory(factory).build();
    }

    static String stableKey(Jwt jwt) {
        return Credentials.sha256(jwt.getIssuer().toString()+"\0"+jwt.getSubject());
    }

    Owner owner(Jwt jwt) {
        try {
            Customer data=customer.get().uri("/api/customers/me")
                .headers(headers->headers.setBearerAuth(jwt.getTokenValue())).retrieve().body(Customer.class);
            if(data==null || data.id()==null || data.id()<1) throw unavailable();
            return new Owner(stableKey(jwt),data.id());
        } catch (HttpClientErrorException e) {
            if(e.getStatusCode().value()==403 || e.getStatusCode().value()==404)
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Identité client non associée");
            throw unavailable();
        } catch(RestClientException e) {
            throw unavailable();
        }
    }
    private ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Service clients indisponible");
    }
}
