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
    private final String botKey,mcpKey,aiTelegramKey;
    InternalApi(TelegramWorkflow telegram,@Value("${ebank.bot-key}") String botKey,@Value("${ebank.mcp-key}") String mcpKey,
                @Value("${ebank.ai-telegram-key:}") String aiTelegramKey) {
        this.telegram=telegram; this.botKey=botKey; this.mcpKey=mcpKey; this.aiTelegramKey=aiTelegramKey;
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
    // Machine-only endpoints: no Keycloak impersonation and no link redemption.
    @GetMapping("/ai/telegram/link/{telegramUserId}")
    AiBinding aiBinding(@RequestHeader(value=SERVICE_KEY,required=false) String key,@PathVariable @Positive long telegramUserId) {
        requireAi(key); return telegram.aiBinding(telegramUserId);
    }
    @GetMapping("/ai/telegram/credits")
    List<CreditView> aiList(@RequestHeader(value=SERVICE_KEY,required=false) String key,
                           @RequestParam @Positive long telegramUserId,@RequestParam String bindingId) {
        requireAi(key); return telegram.listForAi(telegramUserId,bindingId);
    }
    @GetMapping("/ai/telegram/credits/{reference}")
    CreditView aiOne(@RequestHeader(value=SERVICE_KEY,required=false) String key,@RequestParam @Positive long telegramUserId,
                     @RequestParam String bindingId,@PathVariable String reference) {
        requireAi(key); return telegram.getForAi(telegramUserId,bindingId,reference);
    }
    @PostMapping("/ai/telegram/grants")
    GrantIssued aiGrant(@RequestHeader(value=SERVICE_KEY,required=false) String key,@Valid @RequestBody AiGrantInput in) {
        requireAi(key); return telegram.grantForAi(in);
    }
    private void requireAi(String key) {
        if(aiTelegramKey.length()<32 || Credentials.constantEquals(aiTelegramKey,botKey) || Credentials.constantEquals(aiTelegramKey,mcpKey)
           || !Credentials.constantEquals(key,aiTelegramKey))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Service AI interne non autorise");
    }
    private void require(String key,String expected) {
        if(expected.length()<32 || Credentials.constantEquals(botKey,mcpKey) || !Credentials.constantEquals(key,expected))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Service interne non autorisé");
    }
}
