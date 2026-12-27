package ma.enset.security.ai;

import java.net.URI;
import java.net.ProxySelector;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import io.github.resilience4j.circuitbreaker.*;
import io.modelcontextprotocol.client.*;
import io.modelcontextprotocol.client.transport.HttpClientStreamableHttpTransport;
import io.modelcontextprotocol.spec.McpSchema;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.*;
import tools.jackson.databind.json.JsonMapper;
import static ma.enset.security.ai.Contract.*;

@Component
class McpGateway implements BankingTools {
    private final JsonMapper json=JsonMapper.builder().build();
    private final String url,secret,confirmSecret,botSecret;
    private final Duration timeout;
    @Value("${ebank.ai.qa-diagnostics:false}") private boolean diagnostics;
    private final CircuitBreaker breaker=CircuitBreaker.of("banking-mcp", CircuitBreakerConfig.custom()
        .slidingWindowSize(6).minimumNumberOfCalls(3).failureRateThreshold(60)
        .waitDurationInOpenState(Duration.ofSeconds(15)).permittedNumberOfCallsInHalfOpenState(1).build());
    McpGateway(@Value("${ebank.ai.mcp-url}") String url,@Value("${ebank.ai.mcp-secret}") String secret,
               @Value("${ebank.ai.confirm-secret}") String confirmSecret,@Value("${ebank.ai.bot-secret}") String botSecret,
               @Value("${ebank.ai.mcp-timeout-seconds}") long timeoutSeconds) {
        this.url=url;this.secret=secret;this.confirmSecret=confirmSecret;this.botSecret=botSecret;
        this.timeout=Duration.ofSeconds(Math.max(2,Math.min(20,timeoutSeconds)));
    }
    boolean configured(){
        return secret.length()>=32 && confirmSecret.length()>=32 && !secret.equals(confirmSecret)
            && !secret.equals(botSecret) && !confirmSecret.equals(botSecret);
    }
    @Override public JsonNode invoke(Actor actor,String name,Map<String,Object> args,boolean confirmed) {
        if(!configured() || (confirmed != "submit_confirmed_credit".equals(name))) throw new ToolUnavailable();
        try { return breaker.executeSupplier(()->call(actor,name,args,confirmed)); }
        catch(RuntimeException ex){AiDiagnostics.transport(diagnostics,name,"gateway_exception",AiDiagnostics.exception(ex),actor);throw new ToolUnavailable();} // Never include transport details, headers or JWT in user or server logs.
    }
    private JsonNode call(Actor actor,String name,Map<String,Object> args,boolean confirmed) {
        URI endpoint=URI.create(url);
        if(!List.of("http","https").contains(endpoint.getScheme()) || endpoint.getHost()==null
            || !Set.of("mcp-server","localhost","127.0.0.1").contains(endpoint.getHost())
            || endpoint.getUserInfo()!=null || endpoint.getQuery()!=null || endpoint.getFragment()!=null
            || !"/ai-mcp".equals(endpoint.getPath())) throw new ToolUnavailable();
        String authority=endpoint.getScheme()+"://"+endpoint.getAuthority();
        var req=HttpRequest.newBuilder().timeout(timeout).header("Authorization","Bearer "+secret);
        if(actor.isTelegram()) {
            req.header("X-Ebank-Telegram-Id",Long.toString(actor.telegramId()));
            if(actor.binding()!=null) req.header("X-Ebank-Telegram-Binding",actor.binding().toString());
        }
        else req.header("X-Ebank-User-Token",actor.jwt());
        if(confirmed) req.header("X-Ebank-Confirmation",confirmSecret);
        var transport=HttpClientStreamableHttpTransport.builder(authority)
            .endpoint(endpoint.getPath()).requestBuilder(req)
            .clientBuilder(HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).proxy(ProxySelector.of(null)).connectTimeout(timeout))
            .connectTimeout(timeout).openConnectionOnStartup(false).resumableStreams(false).build();
        String stage="initialize";
        try(McpSyncClient client=McpClient.sync(transport).initializationTimeout(timeout).requestTimeout(timeout).build()){
            AiDiagnostics.transport(diagnostics,name,stage,"start",actor);
            client.initialize();
            stage="list";
            AiDiagnostics.transport(diagnostics,name,stage,"start",actor);
            var tools=client.listTools().tools();
            if(tools.stream().noneMatch(t->t.name().equals(name))) throw new ToolUnavailable();
            stage="call";
            AiDiagnostics.transport(diagnostics,name,stage,"start",actor);
            var result=client.callTool(new McpSchema.CallToolRequest(name,args));
            if(Boolean.TRUE.equals(result.isError())){
                AiDiagnostics.transport(diagnostics,name,stage,"mcp_error_flag",actor);
                throw new ToolUnavailable();
            }
            stage="parse";
            JsonNode node;
            if(result.structuredContent()!=null) node=json.valueToTree(result.structuredContent());
            else if(result.content().size()==1 && result.content().getFirst() instanceof McpSchema.TextContent content) node=json.readTree(content.text());
            else throw new ToolUnavailable();
            if(node==null || !node.isObject() || !node.has("ok") || node.toString().length()>32000) throw new ToolUnavailable();
            AiDiagnostics.transport(diagnostics,name,"result",AiDiagnostics.code(node),actor);
            return node;
        } catch(RuntimeException ex) {
            AiDiagnostics.transport(diagnostics,name,stage,AiDiagnostics.exception(ex),actor);
            throw new ToolUnavailable();
        }
    }
}
interface BankingTools {
    JsonNode invoke(Actor actor,String name,Map<String,Object> arguments,boolean confirmed);
}
class ToolUnavailable extends RuntimeException { ToolUnavailable(){super("Service indisponible");} }
