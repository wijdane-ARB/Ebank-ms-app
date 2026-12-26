package ma.enset.security.customerservice;

import ma.enset.security.customerservice.repositories.CustomerRepo;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"eureka.client.enabled=false",
    "spring.datasource.url=jdbc:h2:mem:gestionnaireCustomerTest", "ebank.demo-data=false"})
@AutoConfigureMockMvc
class GestionnaireCustomerTests {
    @Autowired MockMvc mvc;
    @Autowired CustomerRepo customers;

    @Test void validatesCreationAndRejectsNonAdminBeforePersisting() throws Exception {
        long before=customers.count();
        for(String role : new String[]{"CLIENT","CONSEILLER"}) {
            mvc.perform(post("/api/customers").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_"+role)))
                .contentType("application/json").content("{\"name\":\"Test Fixture\",\"email\":\"fixture@example.invalid\"}"))
                .andExpect(status().isForbidden());
        }
        mvc.perform(post("/api/customers").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_ADMIN")))
            .contentType("application/json").content("{\"name\":\"   \",\"email\":\"invalid\"}"))
            .andExpect(status().isBadRequest());
        assertThat(customers.count()).isEqualTo(before);
    }

    @Test void newBankingRecordDoesNotProvisionOrBindAnIdentity() throws Exception {
        var admin=jwt().authorities(new SimpleGrantedAuthority("ROLE_ADMIN"));
        String email="isolated-gestionnaire-fixture@example.invalid";
        mvc.perform(post("/api/customers").with(admin)
            .contentType("application/json")
            .content("""
              {"name":"Gestionnaire Fixture","email":"isolated-gestionnaire-fixture@example.invalid",
              "identityIssuer":"http://issuer.example.invalid","identitySubject":"fixture-subject"}
              """))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.name").value("Gestionnaire Fixture"))
            .andExpect(jsonPath("$.identitySubject").doesNotExist()).andExpect(jsonPath("$.identityIssuer").doesNotExist());
        var created=customers.findAll().stream().filter(c->email.equals(c.getEmail())).findFirst().orElseThrow();
        assertThat(created.getIdentityIssuer()).isNull();
        assertThat(created.getIdentitySubject()).isNull();
        mvc.perform(get("/api/customers/"+created.getId()).with(admin))
            .andExpect(status().isOk()).andExpect(jsonPath("$.email").value(email));
        mvc.perform(get("/api/customers/me").with(jwt().jwt(j->j
            .claim("iss","http://issuer.example.invalid").subject("fixture-subject").claim("email",email))
            .authorities(new SimpleGrantedAuthority("ROLE_CLIENT"))))
            .andExpect(status().isForbidden());
    }
}
