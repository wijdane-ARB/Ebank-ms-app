package ma.enset.security.ebankservice;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Queue;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.atomic.AtomicInteger;
import ma.enset.security.ebankservice.entities.BankAccount;
import ma.enset.security.ebankservice.repositories.BankAccRepo;
import ma.enset.security.ebankservice.services.EbankService;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Exercise the real Feign HTTP client against fictional customer responses on loopback. */
@SpringBootTest(properties={"eureka.client.enabled=false",
    "spring.datasource.url=jdbc:h2:mem:gestionnaireAccountTest", "ebank.demo-data=false"})
@AutoConfigureMockMvc
class GestionnaireAccountTests {
    @Autowired MockMvc mvc;
    @Autowired BankAccRepo accounts;
    @Autowired EbankService accountService;

    private record Expected(String path, String bearer, int status, String body, boolean retryAfter, boolean redirect, long delay) {}
    private static final Queue<Expected> requests = new ConcurrentLinkedQueue<>();
    private static final AtomicInteger unexpected = new AtomicInteger();
    private static final HttpServer server = startServer();

    private static HttpServer startServer() {
        try {
            HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            s.createContext("/", GestionnaireAccountTests::respond);
            s.start();
            return s;
        } catch (IOException e) { throw new IllegalStateException("Could not start loopback customer fixture", e); }
    }

    private static void respond(HttpExchange exchange) throws IOException {
        try (exchange) {
            Expected e = requests.poll();
            if (e == null || !exchange.getRequestMethod().equals("GET")
                || !exchange.getRequestURI().toString().equals(e.path())
                || !("Bearer " + e.bearer()).equals(exchange.getRequestHeaders().getFirst("Authorization"))
                || exchange.getRequestHeaders().get("Authorization").size() != 1) {
                unexpected.incrementAndGet();
                exchange.sendResponseHeaders(418,-1);
                return;
            }
            exchange.getResponseHeaders().set("Content-Type","application/json");
            if (e.retryAfter()) exchange.getResponseHeaders().set("Retry-After","0");
            if (e.redirect()) exchange.getResponseHeaders().set("Location","http://127.0.0.1:" + server.getAddress().getPort() + "/unexpected");
            if (e.delay() > 0) {
                try { Thread.sleep(e.delay()); } catch (InterruptedException error) { Thread.currentThread().interrupt(); }
            }
            byte[] bytes = e.body().getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(e.status(),bytes.length);
            exchange.getResponseBody().write(bytes);
        }
    }

    @DynamicPropertySource
    static void endpoint(DynamicPropertyRegistry properties) {
        properties.add("ebank.customer-url", () -> "http://127.0.0.1:" + server.getAddress().getPort());
    }

    @BeforeEach void resetFixture() { requests.clear(); unexpected.set(0); }
    @AfterEach void verifyFixture() { assertThat(requests).isEmpty(); assertThat(unexpected.get()).isZero(); }
    @AfterAll static void closeFixture() { server.stop(0); }

    private void expect(String path, String token, int status, String body) {
        requests.add(new Expected(path,token,status,body,false,false,0));
    }

    private org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor auth(String role) {
        return auth(role, "fixture-token");
    }
    private org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor auth(String role, String token) {
        return jwt().jwt(j->j.tokenValue(token)).authorities(new SimpleGrantedAuthority("ROLE_"+role));
    }

    @Test void adminCanCreateAccountForVerifiedCustomerAndReadIt() throws Exception {
        long before=accounts.count();
        expect("/api/customers/77","fixture-token",200,"{\"id\":77,\"name\":\"Fictional Customer\"}");
        mvc.perform(post("/api/accounts").with(auth("ADMIN"))
            .contentType("application/json").content("{\"customerId\":77,\"balance\":12.34,\"type\":\"SAVINGS\"}"))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.id").isString())
            .andExpect(jsonPath("$.balance").value(12.34)).andExpect(jsonPath("$.customerId").value(77));
        assertThat(accounts.count()).isEqualTo(before+1);
        assertThat(accounts.findByCustomerId(77L)).singleElement()
            .satisfies(a->assertThat(a.getBalance()).isEqualByComparingTo(new BigDecimal("12.34")));
        mvc.perform(get("/api/accounts/customer/77").with(auth("ADMIN")))
            .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1));
    }

    @Test void invalidOrUnverifiedAccountIsNeverSaved() throws Exception {
        long before=accounts.count();
        for(String payload : new String[]{
            "{\"customerId\":0,\"balance\":1,\"type\":\"CURRENT\"}",
            "{\"customerId\":88,\"balance\":-1,\"type\":\"CURRENT\"}",
            "{\"customerId\":88,\"balance\":1.001,\"type\":\"CURRENT\"}",
            "{\"customerId\":88,\"balance\":1,\"type\":\"INVALID\"}"
        }) {
            mvc.perform(post("/api/accounts").with(auth("ADMIN")).contentType("application/json").content(payload))
                .andExpect(status().isBadRequest());
        }
        for(String role : new String[]{"CLIENT","CONSEILLER"}) {
            mvc.perform(post("/api/accounts").with(auth(role)).contentType("application/json")
                .content("{\"customerId\":88,\"balance\":20,\"type\":\"CURRENT\"}"))
                .andExpect(status().isForbidden());
        }
        expect("/api/customers/88","fixture-token",404,"{}");
        mvc.perform(post("/api/accounts").with(auth("ADMIN")).contentType("application/json")
            .content("{\"customerId\":88,\"balance\":20,\"type\":\"CURRENT\"}"))
            .andExpect(status().isNotFound());
        assertThat(accounts.count()).isEqualTo(before);
    }

    @Test void forwardExactCurrentTokenAndNeverReadOtherCustomerAccounts() throws Exception {
        accountService.save(BankAccount.builder().customerId(101L).balance(new BigDecimal("19.75")).type("CURRENT").build());
        accountService.save(BankAccount.builder().customerId(102L).balance(new BigDecimal("3.25")).type("SAVINGS").build());
        expect("/api/customers/me","client-a",200,"{\"id\":101}");
        mvc.perform(get("/api/accounts").with(auth("CLIENT","client-a")))
            .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].customerId").value(101));
        expect("/api/customers/me","client-b",200,"{\"id\":102}");
        mvc.perform(get("/accounts").with(auth("CLIENT","client-b")))
            .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].customerId").value(102));
        expect("/api/customers/me","client-a",200,"{\"id\":101}");
        mvc.perform(get("/api/accounts/customer/102").with(auth("CLIENT","client-a")))
            .andExpect(status().isNotFound());
    }

    @Test void downstreamAuthAndErrorsAreMappedWithoutLeakingDetailsOrWritingRows() throws Exception {
        long before=accounts.count();
        for (int downstreamStatus : new int[]{403,404,401,500}) {
            expect("/api/customers/88","fixture-token",downstreamStatus,"{\"detail\":\"do not reveal\"}");
            mvc.perform(post("/api/accounts").with(auth("ADMIN")).contentType("application/json")
                .content("{\"customerId\":88,\"balance\":1,\"type\":\"CURRENT\"}"))
                .andExpect(status().is(downstreamStatus==403||downstreamStatus==404?downstreamStatus:502));
        }
        for (String invalidProfile : new String[]{"{}", "{\"id\":null}", "{\"id\":-1}", "{\"id\":89}", "not json"}) {
            expect("/api/customers/88","fixture-token",200,invalidProfile);
            mvc.perform(post("/api/accounts").with(auth("ADMIN")).contentType("application/json")
                .content("{\"customerId\":88,\"balance\":1,\"type\":\"CURRENT\"}"))
                .andExpect(status().isBadGateway());
        }
        assertThat(accounts.count()).isEqualTo(before);
    }

    @Test void rejectsRedirectAndDoesNotRetryEvenWhenDownstreamRequestsIt() throws Exception {
        long before=accounts.count();
        requests.add(new Expected("/api/customers/88","fixture-token",302,"{}",false,true,0));
        mvc.perform(post("/api/accounts").with(auth("ADMIN")).contentType("application/json")
            .content("{\"customerId\":88,\"balance\":1,\"type\":\"CURRENT\"}"))
            .andExpect(status().isBadGateway());
        requests.add(new Expected("/api/customers/88","fixture-token",503,"{}",true,false,0));
        mvc.perform(post("/api/accounts").with(auth("ADMIN")).contentType("application/json")
            .content("{\"customerId\":88,\"balance\":1,\"type\":\"CURRENT\"}"))
            .andExpect(status().isBadGateway());
        assertThat(accounts.count()).isEqualTo(before);
    }

    @Test void timeoutFailsClosedWithoutSavingAnAccount() throws Exception {
        long before=accounts.count();
        requests.add(new Expected("/api/customers/88","fixture-token",200,"{\"id\":88}",false,false,7000));
        mvc.perform(post("/api/accounts").with(auth("ADMIN")).contentType("application/json")
            .content("{\"customerId\":88,\"balance\":1,\"type\":\"CURRENT\"}"))
            .andExpect(status().isBadGateway());
        assertThat(accounts.count()).isEqualTo(before);
    }
}
