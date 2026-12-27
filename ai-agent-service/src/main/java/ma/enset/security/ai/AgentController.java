package ma.enset.security.ai;

import static ma.enset.security.ai.Contract.*;
import java.util.UUID;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import io.swagger.v3.oas.annotations.Hidden;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityScheme;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.enums.SecuritySchemeType;

@RestController
@RequestMapping("/api/ai")
@SecurityScheme(name="keycloak",type=SecuritySchemeType.HTTP,scheme="bearer",bearerFormat="JWT")
@SecurityRequirement(name="keycloak")
class AgentController {
    private final ConversationService conversations;
    AgentController(ConversationService conversations){this.conversations=conversations;}
    @PostMapping("/chat") @Operation(summary="Conversation bancaire authentifiée; prépare seulement un crédit")
    Reply chat(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody Chat body){return conversations.chat(Actor.web(jwt),body.sessionId(),body.message());}
    @PostMapping("/confirm") @Operation(summary="Confirme une opération exacte, préalablement préparée et non expirée")
    Reply confirm(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody Contract.Operation body){return conversations.confirm(Actor.web(jwt),body.sessionId(),body.operationId());}
    @PostMapping("/cancel") @Operation(summary="Annule sans soumission une opération préparée")
    Reply cancel(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody Contract.Operation body){return conversations.cancel(Actor.web(jwt),body.sessionId(),body.operationId());}
    @DeleteMapping("/session") @ResponseStatus(HttpStatus.NO_CONTENT)
    void clear(@AuthenticationPrincipal Jwt jwt,@RequestParam UUID sessionId){conversations.clear(Actor.web(jwt),sessionId);}
}

@Hidden @RestController @RequestMapping("/internal/ai/telegram")
class TelegramAgentController {
    private final ConversationService conversations;
    private final String botKey,mcpKey,confirmKey;
    TelegramAgentController(ConversationService conversations,@Value("${ebank.ai.bot-secret}") String botKey,
                            @Value("${ebank.ai.mcp-secret}") String mcpKey,@Value("${ebank.ai.confirm-secret}") String confirmKey){
        this.conversations=conversations;this.botKey=botKey;this.mcpKey=mcpKey;this.confirmKey=confirmKey;
    }
    private Actor actor(String key,long id){
        if(botKey.equals(mcpKey)||botKey.equals(confirmKey)||!SecurityConfig.secretMatches(key,botKey))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        return conversations.telegramActor(id);
    }
    @PostMapping("/chat") Reply chat(@RequestHeader(value="X-Ebank-AI-Bot-Key",required=false) String key,@Valid @RequestBody TelegramChat body){
        return conversations.chat(actor(key,body.telegramUserId()),body.sessionId(),body.message());
    }
    @PostMapping("/confirm") Reply confirm(@RequestHeader(value="X-Ebank-AI-Bot-Key",required=false) String key,@Valid @RequestBody TelegramOperation body){
        return conversations.confirm(actor(key,body.telegramUserId()),body.sessionId(),body.operationId());
    }
    @PostMapping("/cancel") Reply cancel(@RequestHeader(value="X-Ebank-AI-Bot-Key",required=false) String key,@Valid @RequestBody TelegramOperation body){
        return conversations.cancel(actor(key,body.telegramUserId()),body.sessionId(),body.operationId());
    }
}
