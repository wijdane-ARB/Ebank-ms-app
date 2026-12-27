package ma.enset.security.customerservice.controllers;

import ma.enset.security.customerservice.service.DigitalAccessService;
import ma.enset.security.customerservice.service.DigitalAccessService.Access;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import java.util.*;

@RestController
@RequestMapping({"/customers","/api/customers"})
@PreAuthorize("hasRole('ADMIN')")
public class DigitalAccessController {
    private final DigitalAccessService service;
    public DigitalAccessController(DigitalAccessService service){this.service=service;}

    @GetMapping("/digital-access")
    public List<Access> list(){return service.list();}

    @PostMapping("/{id}/digital-access") @ResponseStatus(HttpStatus.CREATED)
    public Access provision(@PathVariable Long id,@RequestBody JsonNode request) {
        require(request,Set.of("username","temporaryPassword"));
        return service.provision(id,text(request,"username"),text(request,"temporaryPassword"));
    }

    @PostMapping("/onboarding") @ResponseStatus(HttpStatus.CREATED)
    public Access onboard(@RequestBody JsonNode request) {
        require(request,Set.of("requestId","name","email","username","temporaryPassword"));
        UUID id;
        try {
            String value=text(request,"requestId");
            id=UUID.fromString(value);
            if(!id.toString().equalsIgnoreCase(value)) throw new IllegalArgumentException();
        } catch(IllegalArgumentException e){throw invalid();}
        return service.onboard(id,text(request,"name"),text(request,"email"),text(request,"username"),text(request,"temporaryPassword"));
    }

    // Malformed JSON may contain a temporary password; never forward parser error details or source text.
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<Map<String,String>> malformedJson() {
        return ResponseEntity.badRequest().body(Map.of("error","Informations d'accès numérique invalides"));
    }
    private static void require(JsonNode request,Set<String> expected) {
        if(request==null || !request.isObject() || request.size()!=expected.size()) throw invalid();
        for(String field:expected) if(!request.path(field).isString()) throw invalid();
    }
    private static String text(JsonNode request,String field){return request.path(field).asText();}
    private static ResponseStatusException invalid(){return new ResponseStatusException(HttpStatus.BAD_REQUEST,"Informations d'accès numérique invalides");}
}
