package ma.enset.security.ai;

import java.time.Instant;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.JsonNode;
import static ma.enset.security.ai.Contract.Actor;

/** QA-only bounded diagnostic taxonomy. No request identifiers, values, exception messages or raw data. */
final class AiDiagnostics {
    private static final Logger LOG=LoggerFactory.getLogger("ebank.ai.qa");
    private static final Set<String> TOOLS=Set.of("my_accounts","my_balance","my_credits","credit_status","my_notifications",
        "advisor_statistics","pending_summary","portfolio_summary","customer_directory","prepare_credit",
        "submit_confirmed_credit","telegram_binding");
    private static final Set<String> CODES=Set.of("forbidden","not_linked","not_found","invalid_request","bank_unavailable",
        "bank_invalid_response","bank_response_too_large","identity_unavailable","not_supported",
        "confirmation_required","conflict","bank_rejected","rate_limited");
    private static final Set<String> ERRORS=Set.of("TimeoutException","HttpTimeoutException","ConnectException",
        "SocketTimeoutException","IOException","InterruptedException","CancellationException","McpError",
        "McpTransportException","CallNotPermittedException","JsonParseException","IllegalArgumentException","ToolUnavailable");
    private AiDiagnostics(){}
    static String tool(String name){return TOOLS.contains(name==null?"":name)?name:"unknown";}
    static String code(JsonNode result){
        if(result==null)return "absent";
        if(result.path("ok").asBoolean(false))return "ok";
        String code=result.path("code").asText("");
        return CODES.contains(code)?code:"other_rejection";
    }
    static String exception(Throwable ex){
        Throwable cause=ex;
        for(int i=0;i<5&&cause!=null;i++,cause=cause.getCause()){
            String name=cause.getClass().getSimpleName();
            if(ERRORS.contains(name))return name;
        }
        return "other";
    }
    static String validity(Actor actor,Instant now){
        if(actor.isTelegram())return "telegram";
        if(!actor.authExpires().isAfter(now))return "expired";
        if(!actor.authExpires().isAfter(now.plusSeconds(15)))return "1-15s";
        if(!actor.authExpires().isAfter(now.plusSeconds(60)))return "16-60s";
        if(!actor.authExpires().isAfter(now.plusSeconds(180)))return "61-180s";
        return "over180s";
    }
    static void callback(boolean enabled,String name,String stage,String shape,int fields,Actor actor,Instant now){
        if(enabled)LOG.info("ai_callback tool={} stage={} shape={} fields={} jwt={}",
            tool(name),stage,shape,fields<0?"na":fields>16?"over16":fields,validity(actor,now));
    }
    static void transport(boolean enabled,String name,String stage,String category,Actor actor){
        if(enabled)LOG.info("ai_mcp tool={} stage={} category={} jwt={}",tool(name),stage,category,validity(actor,Instant.now()));
    }
}
