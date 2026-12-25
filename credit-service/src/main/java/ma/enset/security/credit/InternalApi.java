package ma.enset.security.credit;

import static ma.enset.security.credit.ApiData.*;
import io.swagger.v3.oas.annotations.Hidden;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Positive;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Hidden
@RestController
@RequestMapping("/internal")
class InternalApi {
    private static final String SERVICE_KEY="X-Ebank-Service-Key";
    private final TelegramWorkflow telegram;
    private final String botKey,mcpKey;
    InternalApi(TelegramWorkflow telegram,@Value("${ebank.bot-key}") String botKey,@Value("${ebank.mcp-key}") String mcpKey) {
        this.telegram=telegram; this.botKey=botKey; this.mcpKey=mcpKey;
    }
    @PostMapping("/telegram/link/redeem")
    Redeemed redeem(@RequestHeader(value=SERVICE_KEY,required=false) String key,@Valid @RequestBody RedeemInput in) {
        require(key,botKey); return telegram.redeem(in);
    }
    @GetMapping("/telegram/link/{telegramUserId}")
    LinkInfo association(@RequestHeader(value=SERVICE_KEY,required=false) String key,@PathVariable @Positive long telegramUserId) {
        require(key,botKey); return telegram.infoByTelegram(telegramUserId);
    }
    @PostMapping("/telegram/grants")
    GrantIssued grant(@RequestHeader(value=SERVICE_KEY,required=false) String key,@Valid @RequestBody GrantInput in) {
        require(key,botKey); return telegram.grant(in);
    }
    @PostMapping("/mcp/credits")
    CreditView submit(@RequestHeader(value=SERVICE_KEY,required=false) String key,@Valid @RequestBody SubmitGrant in) {
        require(key,mcpKey); return telegram.useGrant(in.grant());
    }
    @GetMapping("/mcp/credits")
    List<CreditView> list(@RequestHeader(value=SERVICE_KEY,required=false) String key,@RequestParam @Positive long telegramUserId) {
        require(key,mcpKey); return telegram.list(telegramUserId);
    }
    @GetMapping("/mcp/credits/{reference}")
    CreditView one(@RequestHeader(value=SERVICE_KEY,required=false) String key,@RequestParam @Positive long telegramUserId,
                   @PathVariable String reference) {
        require(key,mcpKey); return telegram.get(telegramUserId,reference);
    }
    private void require(String key,String expected) {
        if(expected.length()<32 || Credentials.constantEquals(botKey,mcpKey) || !Credentials.constantEquals(key,expected))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Service interne non autorisé");
    }
}
