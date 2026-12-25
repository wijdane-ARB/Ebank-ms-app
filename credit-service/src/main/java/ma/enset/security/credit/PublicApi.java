package ma.enset.security.credit;

import static ma.enset.security.credit.ApiData.*;
import java.time.LocalDate;
import java.util.List;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class PublicApi {
    private final Identity identity;
    private final CreditWorkflow credits;
    private final TelegramWorkflow telegram;

    PublicApi(Identity identity,CreditWorkflow credits,TelegramWorkflow telegram) {
        this.identity=identity; this.credits=credits; this.telegram=telegram;
    }
    @GetMapping("/credits")
    List<CreditView> mine(@AuthenticationPrincipal Jwt jwt) { return credits.mine(identity.owner(jwt).ownerKey()); }
    @GetMapping("/credits/page")
    CreditPage minePage(@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="0") int page,
                        @RequestParam(defaultValue="20") int size) {
        return credits.minePage(identity.owner(jwt).ownerKey(),page,size);
    }
    @GetMapping("/credits/overview")
    CustomerOverview overview(@AuthenticationPrincipal Jwt jwt) { return credits.overview(identity.owner(jwt).ownerKey()); }
    @GetMapping("/credits/{reference}")
    CreditView one(@AuthenticationPrincipal Jwt jwt,@PathVariable String reference) {
        return credits.one(identity.owner(jwt).ownerKey(),reference);
    }
    @PostMapping("/credits") @ResponseStatus(HttpStatus.CREATED)
    CreditView create(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody CreditInput in,
                      @RequestHeader("Idempotency-Key") String intent) { return credits.submitAngular(identity.owner(jwt),in,intent); }
    @GetMapping("/advisor/credits")
    List<CreditView> advisor(@RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate startDate,
                            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate endDate) {
        return credits.filtered(startDate,endDate);
    }
    @GetMapping("/advisor/dashboard")
    AdvisorDashboard dashboard(@RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate startDate,
                              @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate endDate,
                              @RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="20") int size) {
        return credits.dashboard(startDate,endDate,page,size);
    }
    @GetMapping("/advisor/stats")
    Stats stats(@RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate startDate,
                @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate endDate) {
        return credits.stats(startDate,endDate);
    }
    @PostMapping("/advisor/credits/{id}/decision")
    CreditView decide(@AuthenticationPrincipal Jwt jwt,@PathVariable long id,@Valid @RequestBody DecisionInput in) {
        return credits.decision(id,Identity.stableKey(jwt),in);
    }
    @PostMapping("/telegram/link") @ResponseStatus(HttpStatus.CREATED)
    LinkIssued link(@AuthenticationPrincipal Jwt jwt) { return telegram.start(identity.owner(jwt)); }
    @GetMapping("/telegram/link")
    LinkInfo linkInfo(@AuthenticationPrincipal Jwt jwt) { return telegram.info(identity.owner(jwt).ownerKey()); }
    @PostMapping("/telegram/link/confirm")
    LinkInfo confirm(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody CodeInput in) {
        return telegram.confirm(identity.owner(jwt).ownerKey(),in.code());
    }
    @DeleteMapping("/telegram/link") @ResponseStatus(HttpStatus.NO_CONTENT)
    void revoke(@AuthenticationPrincipal Jwt jwt) { telegram.revoke(identity.owner(jwt).ownerKey()); }
}
