package ma.enset.security.ai;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;
import jakarta.validation.constraints.*;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;

final class Contract {
    private Contract(){}
    record Chat(@NotNull UUID sessionId,@NotBlank @Size(max=1500) String message) {}
    record Operation(@NotNull UUID sessionId,@NotNull UUID operationId) {}
    record TelegramChat(@Min(1) @Max(4503599627370495L) long telegramUserId,@NotNull UUID sessionId,@NotBlank @Size(max=1500) String message) {}
    record TelegramOperation(@Min(1) @Max(4503599627370495L) long telegramUserId,@NotNull UUID sessionId,@NotNull UUID operationId) {}
    record Pending(UUID operationId,String amount,int durationMonths,Instant expiresAt) {}
    record Reply(UUID sessionId,String reply,Pending pending,JsonNode data,String status) {}
    record Actor(String owner,String role,String jwt,Long telegramId,UUID binding,Instant authExpires) {
        static Actor web(Jwt jwt) {
            var roles=SecurityConfig.roleNames(jwt);
            if(roles.size()!=1) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            String sid=jwt.getClaimAsString("sid");
            if(sid==null||sid.isBlank()) sid=jwt.getClaimAsString("session_state");
            if(sid==null||sid.isBlank()) sid=jwt.getId();
            if(sid==null||sid.isBlank()||jwt.getExpiresAt()==null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
            // Identity derives only from cryptographically verified JWT; include provider session ID to prevent reuse after new login.
            return new Actor("web:"+jwt.getIssuer()+"|"+jwt.getSubject()+"|"+sid,roles.getFirst(),jwt.getTokenValue(),null,null,jwt.getExpiresAt());
        }
        static Actor telegram(long id,UUID binding) {
            return new Actor("telegram:"+id+"|"+binding,"CLIENT",null,id,binding,Instant.MAX);
        }
        static Actor telegramDiscovery(long id) {
            return new Actor("telegram:"+id,"CLIENT",null,id,null,Instant.MAX);
        }
        boolean isTelegram(){return telegramId!=null;}
        @Override public String toString(){return "Actor[redacted]";}
    }
    record Draft(String amount,int months) {
        static Draft validate(String amount,int months) {
            if(amount==null||amount.length()>18||!amount.matches("[0-9]+(\\.[0-9]{1,2})?")||months<1||months>600)
                throw new IllegalArgumentException("Invalid draft");
            BigDecimal n=new BigDecimal(amount);
            if(n.signum()<=0||n.compareTo(new BigDecimal("999999999999.99"))>0) throw new IllegalArgumentException("Invalid draft");
            return new Draft(n.setScale(2).toPlainString(),months);
        }
    }
}
