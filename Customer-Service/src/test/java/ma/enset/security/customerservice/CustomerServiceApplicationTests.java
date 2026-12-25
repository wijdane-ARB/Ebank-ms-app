package ma.enset.security.customerservice;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties="eureka.client.enabled=false")
@AutoConfigureMockMvc
class CustomerServiceApplicationTests {
    @Autowired MockMvc mvc;
    private static final String ISSUER = "http://localhost:18089/realms/ebank-realm";
    private static final String ALICE = "f0b00000-0000-4000-8000-000000000001";
    private static final String BOB = "f0b00000-0000-4000-8000-000000000002";
    private static final String ROLE_CLIENT = "ROLE_CLIENT";
    private org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor
        client(String issuer,String sub) {
        return jwt().jwt(j -> j.claim("iss",issuer).subject(sub).claim("email","fake@example.invalid"))
                    .authorities(new SimpleGrantedAuthority(ROLE_CLIENT));
    }
    @Test void identityLookupIsStableAndPrivate() throws Exception {
        mvc.perform(get("/api/customers/me").with(client(ISSUER, ALICE))).andExpect(status().isOk())
           .andExpect(jsonPath("$.name").value("Amal Démo")).andExpect(jsonPath("$.identityIssuer").doesNotExist());
        mvc.perform(get("/api/customers/me").with(client(ISSUER, BOB))).andExpect(status().isOk())
           .andExpect(jsonPath("$.name").value("Samir Démo"));
        mvc.perform(get("/api/customers/me").with(client(ISSUER, "not-provisioned"))).andExpect(status().isForbidden());
    }
    @Test void customerCannotEnumerateOtherCustomersOrCreate() throws Exception {
        mvc.perform(get("/customers").with(client(ISSUER, ALICE))).andExpect(status().isOk())
           .andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get("/customers/2").with(client(ISSUER, ALICE))).andExpect(status().isNotFound());
        mvc.perform(post("/customers").with(client(ISSUER, ALICE))).andExpect(status().isForbidden());
        mvc.perform(get("/customers")).andExpect(status().isUnauthorized());
    }
    @Test void advisorCannotEnumerateLegacyCustomerDirectory() throws Exception {
        mvc.perform(get("/api/customers").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_CONSEILLER"))))
           .andExpect(status().isForbidden());
        mvc.perform(get("/api/customers/1").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_CONSEILLER"))))
           .andExpect(status().isForbidden());
        mvc.perform(get("/api/customers").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_ADMIN"))))
           .andExpect(status().isOk());
    }
    @Test void adminCanCreateLegacyCustomerButCannotInjectIdentity() throws Exception {
        mvc.perform(post("/customers").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_ADMIN")))
           .contentType("application/json").content("""
            {"name":"Test démonstration","email":"personne@example.invalid","identityIssuer":"x","identitySubject":"x"}
           """)).andExpect(status().isCreated()).andExpect(jsonPath("$.id").isNumber())
            .andExpect(jsonPath("$.identitySubject").doesNotExist());
    }
}
