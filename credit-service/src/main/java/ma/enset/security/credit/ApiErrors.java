package ma.enset.security.credit;

import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestControllerAdvice
class ApiErrors {
    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String,String>> known(ResponseStatusException error) {
        String reason=error.getReason();
        return ResponseEntity.status(error.getStatusCode())
            .body(Map.of("message",reason==null?"Requête refusée":reason));
    }
}
