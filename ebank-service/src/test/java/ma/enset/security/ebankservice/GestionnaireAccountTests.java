package ma.enset.security.ebankservice;

import java.math.BigDecimal;
import ma.enset.security.ebankservice.repositories.BankAccRepo;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.*;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.client.RestClient;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"eureka.client.enabled=false",
    "spring.datasource.url=jdbc:h2:mem:gestionnaireAccountTest", "ebank.demo-data=false",
    "ebank.customer-url=http://identity-fixture.example.invalid"})
@Import(GestionnaireAccountTests.CustomerFixtureConfig.class)
@AutoConfigureMockMvc
class GestionnaireAccountTests {
    @Autowired MockMvc mvc;
    @Autowired BankAccRepo accounts;
    @Autowired CustomerFixture fixture;

    static class CustomerFixture {
        final RestClient.Builder builder=RestClient.builder();
        final MockRestServiceServer server=MockRestServiceServer.bindTo(builder).build();
    }
    @TestConfiguration
    static class CustomerFixtureConfig {
        @Bean CustomerFixture fixture(){return new CustomerFixture();}
        @Bean @Primary RestClient.Builder fixtureBuilder(CustomerFixture f){return f.builder;}
    }
    @BeforeEach void resetFixture(){fixture.server.reset();}

    private org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor
      auth(String role) {
        return jwt().jwt(j->j.tokenValue("fixture-token")).authorities(new SimpleGrantedAuthority("ROLE_"+role));
    }

    @Test void adminCanCreateAccountForVerifiedCustomerAndReadIt() throws Exception {
        long before=accounts.count();
        fixture.server.expect(requestTo("http://identity-fixture.example.invalid/api/customers/77"))
            .andExpect(method(HttpMethod.GET)).andExpect(header("Authorization","Bearer fixture-token"))
            .andRespond(withSuccess("{\"id\":77}",MediaType.APPLICATION_JSON));
        mvc.perform(post("/api/accounts").with(auth("ADMIN"))
            .contentType("application/json").content("{\"customerId\":77,\"balance\":12.34,\"type\":\"SAVINGS\"}"))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.id").isString())
            .andExpect(jsonPath("$.balance").value(12.34)).andExpect(jsonPath("$.customerId").value(77));
        fixture.server.verify();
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
        fixture.server.expect(requestTo("http://identity-fixture.example.invalid/api/customers/88"))
            .andExpect(method(HttpMethod.GET)).andExpect(header("Authorization","Bearer fixture-token"))
            .andRespond(withResourceNotFound());
        mvc.perform(post("/api/accounts").with(auth("ADMIN")).contentType("application/json")
            .content("{\"customerId\":88,\"balance\":20,\"type\":\"CURRENT\"}"))
            .andExpect(status().isNotFound());
        fixture.server.verify();
        assertThat(accounts.count()).isEqualTo(before);
    }
}
