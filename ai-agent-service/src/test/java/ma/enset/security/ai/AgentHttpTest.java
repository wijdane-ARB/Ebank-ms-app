package ma.enset.security.ai;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import java.time.Instant;
import java.util.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.http.MediaType;
import org.junit.jupiter.api.Test;

@WebMvcTest(value={AgentController.class,TelegramAgentController.class},properties={
 "spring.jackson.deserialization.fail-on-unknown-properties=true",
 "ebank.ai.bot-secret=qa-only-fictional-agent-bot-key-for-tests",
 "ebank.ai.mcp-secret=qa-only-fictional-mcp-key-distinct-tests",
 "ebank.ai.confirm-secret=qa-only-fictional-conf-key-distinct-tests"})
@Import(SecurityConfig.class)
class AgentHttpTest {
    @Autowired MockMvc mvc;
    @MockitoBean ConversationService conversations;
    static final UUID SESSION=UUID.randomUUID(),OPERATION=UUID.randomUUID();
    static final String CONFIRM="{\"sessionId\":\""+SESSION+"\",\"operationId\":\""+OPERATION+"\"}";
    static final String CHAT="{\"sessionId\":\""+SESSION+"\",\"message\":\"Quel est mon solde ?\"}";
    private static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor client(){
        return jwt().authorities(new SimpleGrantedAuthority("ROLE_CLIENT"))
            .jwt(x->x.subject("fictional-client").issuer("http://fixture.invalid")
                .claim("realm_access",Map.of("roles",List.of("CLIENT"))).claim("sid","fixture-session").expiresAt(Instant.now().plusSeconds(60)));
    }
    @Test void unauthenticatedCannotAccessAgent() throws Exception {
        mvc.perform(post("/api/ai/chat").contentType(MediaType.APPLICATION_JSON).content(CHAT)).andExpect(status().isUnauthorized());
        verifyNoInteractions(conversations);
    }
    @Test void authenticatedClientCallsChat() throws Exception {
        when(conversations.chat(any(),eq(SESSION),eq("Quel est mon solde ?"))).thenReturn(new Contract.Reply(SESSION,"Fixture",null,null,"OK"));
        mvc.perform(post("/api/ai/chat").with(client()).contentType(MediaType.APPLICATION_JSON).content(CHAT)).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("OK"));
        verify(conversations).chat(argThat(a->a.owner().contains("fictional-client")&&a.role().equals("CLIENT")),eq(SESSION),eq("Quel est mon solde ?"));
    }
    @Test void confirmationCannotOverrideAmountOrDuration() throws Exception {
        mvc.perform(post("/api/ai/confirm").with(client()).contentType(MediaType.APPLICATION_JSON)
            .content(CONFIRM.substring(0,CONFIRM.length()-1)+",\"amount\":1,\"durationMonths\":1}"))
            .andExpect(status().isBadRequest());
        verifyNoInteractions(conversations);
    }
    @Test void noBusinessRoleDenied() throws Exception {
        mvc.perform(post("/api/ai/chat").with(jwt().authorities(new SimpleGrantedAuthority("ROLE_OTHER")))
            .contentType(MediaType.APPLICATION_JSON).content(CHAT)).andExpect(status().isForbidden());
        verifyNoInteractions(conversations);
    }
    @Test void privateTelegramCannotUseMissingOrWrongKey() throws Exception {
        String body="{\"telegramUserId\":42,\"sessionId\":\""+SESSION+"\",\"message\":\"solde\"}";
        mvc.perform(post("/internal/ai/telegram/chat").contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isUnauthorized());
        mvc.perform(post("/internal/ai/telegram/chat").header("X-Ebank-AI-Bot-Key","not-the-key").contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isUnauthorized());
        verifyNoInteractions(conversations);
    }
}
