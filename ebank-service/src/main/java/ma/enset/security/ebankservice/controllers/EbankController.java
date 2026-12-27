package ma.enset.security.ebankservice.controllers;

import feign.FeignException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.util.List;
import ma.enset.security.ebankservice.clients.CustomerProfileClient;
import ma.enset.security.ebankservice.entities.BankAccount;
import ma.enset.security.ebankservice.services.EbankService;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping({"/accounts","/api/accounts"})
public class EbankController {
    private final EbankService accounts;
    private final CustomerProfileClient customer;

    public EbankController(EbankService accounts, CustomerProfileClient customer) {
        this.accounts = accounts;
        this.customer = customer;
    }

    @GetMapping public List<BankAccount> list(@AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return privileged(auth) ? accounts.getAllBankAccounts() : accounts.getBankAccountsByCustomerId(customerId(jwt, null));
    }

    @GetMapping("/customer/{id}") public List<BankAccount> customer(@PathVariable Long id, @AuthenticationPrincipal Jwt jwt, Authentication auth) {
        if (!privileged(auth) && !id.equals(customerId(jwt, null))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Client introuvable");
        }
        return accounts.getBankAccountsByCustomerId(id);
    }

    @PostMapping @ResponseStatus(HttpStatus.CREATED)
    public BankAccount create(@Valid @RequestBody NewAccount account, @AuthenticationPrincipal Jwt jwt) {
        customerId(jwt, account.customerId());
        return accounts.save(BankAccount.builder().customerId(account.customerId()).balance(account.balance()).type(account.type()).build());
    }

    private Long customerId(Jwt jwt, Long requiredId) {
        // jwt is the validated resource-server identity, not a model or caller input.
        if (jwt == null || jwt.getTokenValue().isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        try {
            String authorization = "Bearer " + jwt.getTokenValue();
            var profile = requiredId == null ? customer.me(authorization) : customer.byId(requiredId, authorization);
            if (profile == null || profile.id() == null || profile.id() <= 0
                || (requiredId != null && !requiredId.equals(profile.id()))) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Service client indisponible");
            }
            return profile.id();
        } catch (FeignException e) {
            if (e.status() == 403 || e.status() == 404) {
                throw new ResponseStatusException(HttpStatus.valueOf(e.status()), "Client non autorisé ou introuvable");
            }
            // No identity/authorization fallback, and avoid leaking downstream details.
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Service client indisponible");
        }
    }

    private boolean privileged(Authentication a) {
        return a.getAuthorities().stream().anyMatch(r -> r.getAuthority().equals("ROLE_ADMIN"));
    }

    public record NewAccount(@NotNull @Positive Long customerId, @NotNull @DecimalMin("0.00") @Digits(integer=17,fraction=2) BigDecimal balance,
                             @NotNull @Pattern(regexp="CURRENT|SAVINGS") String type) {}
}
