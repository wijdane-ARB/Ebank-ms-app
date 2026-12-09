package ma.enset.security.ebankservice.controllers;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.util.List;
import ma.enset.security.ebankservice.entities.BankAccount;
import ma.enset.security.ebankservice.services.EbankService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping({"/accounts","/api/accounts"})
public class EbankController {
    private final EbankService accounts;
    private final RestClient customer;
    public EbankController(EbankService accounts, RestClient.Builder builder, @Value("${ebank.customer-url}") String url) {
        this.accounts = accounts;
        this.customer = builder.baseUrl(url).build();
    }
    @GetMapping public List<BankAccount> list(@AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return privileged(auth) ? accounts.getAllBankAccounts() : accounts.getBankAccountsByCustomerId(customerId(jwt, "/me"));
    }
    @GetMapping("/customer/{id}") public List<BankAccount> customer(@PathVariable Long id, @AuthenticationPrincipal Jwt jwt, Authentication auth) {
        if (!privileged(auth) && !id.equals(customerId(jwt,"/me"))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Client introuvable");
        }
        return accounts.getBankAccountsByCustomerId(id);
    }
    @PostMapping @ResponseStatus(HttpStatus.CREATED)
    public BankAccount create(@Valid @RequestBody NewAccount account, @AuthenticationPrincipal Jwt jwt) {
        customerId(jwt, "/" + account.customerId());
        return accounts.save(BankAccount.builder().customerId(account.customerId()).balance(account.balance()).type(account.type()).build());
    }
    private Long customerId(Jwt jwt, String suffix) {
        try {
            var profile = customer.get().uri("/api/customers" + suffix)
                .headers(h -> h.setBearerAuth(jwt.getTokenValue())).retrieve().body(Profile.class);
            if (profile == null || profile.id() == null) throw new ResponseStatusException(HttpStatus.BAD_GATEWAY);
            return profile.id();
        } catch (HttpClientErrorException e) {
            if (e.getStatusCode() == HttpStatus.FORBIDDEN || e.getStatusCode() == HttpStatus.NOT_FOUND) {
                throw new ResponseStatusException(e.getStatusCode(), "Client non autorisé ou introuvable");
            }
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Service client indisponible");
        } catch (RestClientException e) { throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Service client indisponible"); }
    }
    private boolean privileged(Authentication a) {
        return a.getAuthorities().stream().anyMatch(r -> r.getAuthority().equals("ROLE_ADMIN") || r.getAuthority().equals("ROLE_CONSEILLER"));
    }
    public record Profile(Long id) {}
    public record NewAccount(@NotNull @Positive Long customerId, @NotNull @DecimalMin("0.00") @Digits(integer=17,fraction=2) BigDecimal balance,
                             @NotNull @Pattern(regexp="CURRENT|SAVINGS") String type) {}
}
