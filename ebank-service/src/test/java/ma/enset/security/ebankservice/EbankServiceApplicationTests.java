package ma.enset.security.ebankservice;
import java.math.BigDecimal;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import ma.enset.security.ebankservice.entities.BankAccount;
import ma.enset.security.ebankservice.services.EbankService;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties="eureka.client.enabled=false")
@AutoConfigureMockMvc
class EbankServiceApplicationTests {
    @Autowired MockMvc mvc;
    @Autowired EbankService accounts;
    @Test void originalAccountsByCustomerUseNumericOwnerAndMoney() {
        var saved=accounts.save(BankAccount.builder().type("CURRENT").balance(new BigDecimal("150.11")).customerId(10L).build());
        assertThat(saved.getCreatedAt()).isNotNull();
        assertThat(accounts.getBankAccountsByCustomerId(10L)).singleElement()
            .satisfies(a -> assertThat(a.getBalance()).isEqualByComparingTo("150.11"));
        assertThat(accounts.getBankAccountsByCustomerId(11L)).isEmpty();
    }
    @Test void advisorCannotReadOrCreateLegacyAccountsAndAnonymousIsRejected() throws Exception {
        mvc.perform(get("/accounts/customer/1").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_CONSEILLER"))))
           .andExpect(status().isForbidden());
        mvc.perform(get("/api/accounts").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_CONSEILLER"))))
           .andExpect(status().isForbidden());
        mvc.perform(get("/accounts/customer/1").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_ADMIN"))))
           .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2))
           .andExpect(jsonPath("$[0].customerId").value(1));
        mvc.perform(post("/api/accounts").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_CONSEILLER"))))
           .andExpect(status().isForbidden());
        mvc.perform(get("/api/accounts")).andExpect(status().isUnauthorized());
    }
}
