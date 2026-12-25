package ma.enset.security.notification;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.HexFormat;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/notifications")
class NotificationApi {
    private final NotificationStore store;
    NotificationApi(NotificationStore store) { this.store=store; }
    @GetMapping
    List<NotificationStore.PublicNotification> list(@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="50") int limit) {
        if(limit<1 || limit>100) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Limit must be between 1 and 100");
        return store.mine(ownerKey(jwt),limit);
    }
    static String ownerKey(Jwt jwt) {
        if(jwt.getIssuer()==null || jwt.getSubject()==null || jwt.getSubject().isBlank())
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Invalid subject or issuer");
        try {
            byte[] value=(jwt.getIssuer().toString()+"\0"+jwt.getSubject()).getBytes(StandardCharsets.UTF_8);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value));
        } catch(NoSuchAlgorithmException e) { throw new IllegalStateException("SHA-256 unavailable"); }
    }
}
