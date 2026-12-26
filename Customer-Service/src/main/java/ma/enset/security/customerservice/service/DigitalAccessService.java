package ma.enset.security.customerservice.service;

import ma.enset.security.customerservice.entities.Customer;
import ma.enset.security.customerservice.entities.DigitalAccessOperation;
import ma.enset.security.customerservice.entities.DigitalAccessOperation.Status;
import ma.enset.security.customerservice.repositories.CustomerRepo;
import ma.enset.security.customerservice.repositories.DigitalAccessRepo;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import jakarta.validation.Validator;
import jakarta.validation.constraints.*;
import java.util.*;
import java.util.function.Supplier;

@Service
@PreAuthorize("hasRole('ADMIN')")
public class DigitalAccessService {
    private final CustomerRepo customers;
    private final DigitalAccessRepo operations;
    private final OnboardingIdentityProvider idp;
    private final TransactionTemplate tx;
    private final String issuer;
    private final boolean enabled;
    private final Validator validator;

    public record Access(Long customerId,String username,String status){}
    private record CustomerInput(@NotBlank @Size(max=120) String name,
        @NotBlank @Email @Size(max=254) String email){}

    public DigitalAccessService(CustomerRepo customers,DigitalAccessRepo operations,OnboardingIdentityProvider idp,
        PlatformTransactionManager manager,Validator validator,
        @Value("${ebank.issuer}") String issuer,@Value("${ebank.onboarding.enabled:false}") boolean enabled) {
        this.customers=customers;this.operations=operations;this.idp=idp;
        this.tx=new TransactionTemplate(manager);
        this.tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.validator=validator;this.issuer=issuer;this.enabled=enabled;
    }

    public List<Access> list() {
        return tx.execute(ts->{
            Map<Long,DigitalAccessOperation> byCustomer=new HashMap<>();
            operations.findAll().forEach(o->byCustomer.put(o.getCustomerId(),o));
            return customers.findAll().stream().map(c->{
                DigitalAccessOperation o=byCustomer.get(c.getId());
                if(o!=null) return view(o);
                boolean linked=c.getIdentityIssuer()!=null && c.getIdentitySubject()!=null;
                return new Access(c.getId(),null,linked?"ACTIVE":"NOT_PROVISIONED");
            }).toList();
        });
    }

    public Access provision(Long id,String username,String password) {
        validateEnabled();validateCredentials(username,password);
        final UUID operation=reserve(()->{
            Customer customer=lockCustomer(id);
            DigitalAccessOperation existing=operations.findByCustomerId(id).orElse(null);
            if(existing!=null) {
                if(!existing.getUsername().equals(username)) throw conflict();
                return existing.getId();
            }
            // Existing linked users are never adopted or reset by the onboarding flow.
            if(customer.getIdentityIssuer()!=null || customer.getIdentitySubject()!=null) throw conflict();
            String email=normalizeEmail(customer.getEmail());
            validateCustomer(customer.getName(),email);
            return newOperation(customer, null,username,email);
        });
        return process(operation,password);
    }

    public Access onboard(UUID requestId,String name,String email,String username,String password) {
        validateEnabled();validateCredentials(username,password);
        if(requestId==null) throw invalid();
        if(name==null || email==null) throw invalid();
        String normalizedName=name.trim(), normalizedEmail=normalizeEmail(email);
        validateCustomer(normalizedName,normalizedEmail);
        final UUID operation=reserve(()->{
            DigitalAccessOperation existing=operations.findByRequestId(requestId).orElse(null);
            if(existing!=null) {
                if(!existing.getUsername().equals(username) || !existing.getEmail().equals(normalizedEmail) ||
                   !existing.getCustomerName().equals(normalizedName)) throw conflict();
                return existing.getId();
            }
            if(customers.existsByEmailIgnoreCase(normalizedEmail) || operations.findByUsername(username).isPresent() ||
                operations.findByEmail(normalizedEmail).isPresent()) throw conflict();
            Customer customer=customers.saveAndFlush(Customer.builder().name(normalizedName).email(normalizedEmail).build());
            return newOperation(customer,requestId,username,normalizedEmail);
        });
        return process(operation,password);
    }

    /** Reservations commit before the first identity-provider write. Unique DB keys protect concurrent requests. */
    private UUID reserve(Supplier<UUID> action) {
        try {return tx.execute(ts->action.get());}
        catch(DataIntegrityViolationException collision) {
            // Retry the transaction once: a concurrent identical request may have committed.
            try {return tx.execute(ts->action.get());}
            catch(DataIntegrityViolationException again){throw conflict();}
        }
    }
    private UUID newOperation(Customer customer,UUID requestId,String username,String email) {
        if(operations.findByUsername(username).isPresent() || operations.findByEmail(email).isPresent()) throw conflict();
        DigitalAccessOperation op=new DigitalAccessOperation();
        op.setId(UUID.randomUUID());op.setCustomerId(customer.getId());op.setRequestId(requestId);
        op.setUsername(username);op.setEmail(email);op.setCustomerName(customer.getName());
        return operations.saveAndFlush(op).getId();
    }

    private Access process(UUID operation,String password) {
        try {
            // Phase 1: locked operation -> verified disabled user -> exact issuer/sub committed.
            tx.executeWithoutResult(ts->{
                DigitalAccessOperation op=lockOperation(operation);
                Customer customer=lockCustomer(op.getCustomerId());
                if(op.getStatus()==Status.ACTIVE || op.getLinkedSubject()!=null) {
                    verifyLink(customer,op); return;
                }
                if(customer.getIdentityIssuer()!=null || customer.getIdentitySubject()!=null) throw conflict();
                // IdP retries recover only the same disabled, server-marked identity.
                String subject=idp.prepare(op.getId(),op.getUsername(),op.getEmail(),op.getCustomerName(),password);
                if(subject==null) throw unavailable();
                try {if(!UUID.fromString(subject).toString().equals(subject)) throw unavailable();}
                catch(IllegalArgumentException e){throw unavailable();}
                var assigned=customers.findByIdentityIssuerAndIdentitySubject(issuer,subject);
                if(assigned.isPresent() && !assigned.get().getId().equals(customer.getId())) throw conflict();
                customer.setIdentityIssuer(issuer); customer.setIdentitySubject(subject);
                customers.saveAndFlush(customer);
                op.setLinkedSubject(subject);op.setStatus(Status.PENDING);
                operations.saveAndFlush(op);
            });
            // Phase 2: after durable DB linkage, enable exact same identity; reconcile prior uncertain enable.
            return tx.execute(ts->{
                DigitalAccessOperation op=lockOperation(operation);
                Customer customer=lockCustomer(op.getCustomerId());
                verifyLink(customer,op);
                if(op.getStatus()!=Status.ACTIVE) {
                    idp.enable(op.getId(),op.getLinkedSubject(),op.getUsername(),op.getEmail());
                    op.setStatus(Status.ACTIVE);
                    operations.saveAndFlush(op);
                }
                return view(op);
            });
        } catch(RuntimeException error) {
            // A best-effort status records the failure separately without erasing the operation/link.
            // A concurrent successful retry must never be downgraded.
            try {
                tx.executeWithoutResult(ts->{
                    DigitalAccessOperation op=lockOperation(operation);
                    if(op.getStatus()!=Status.ACTIVE) {op.setStatus(Status.FAILED);operations.saveAndFlush(op);}
                });
            } catch(RuntimeException ignored) { /* original durable reservation is sufficient for retry */ }
            if(error instanceof ResponseStatusException response) {
                if(response.getStatusCode().value()==409) throw conflict();
            }
            if(error instanceof DataIntegrityViolationException) throw conflict();
            throw unavailable();
        }
    }
    private Customer lockCustomer(Long id) {
        return customers.lockById(id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Client introuvable"));
    }
    private DigitalAccessOperation lockOperation(UUID id) {
        return operations.lockById(id).orElseThrow(DigitalAccessService::unavailable);
    }
    private void verifyLink(Customer customer,DigitalAccessOperation op) {
        if(op.getLinkedSubject()==null || !issuer.equals(customer.getIdentityIssuer()) ||
            !op.getLinkedSubject().equals(customer.getIdentitySubject())) throw conflict();
    }
    private static Access view(DigitalAccessOperation op) {
        return new Access(op.getCustomerId(),op.getUsername(),op.getStatus().name());
    }
    private void validateEnabled() {if(!enabled) throw unavailable();}
    private void validateCustomer(String name,String email) {
        if(!validator.validate(new CustomerInput(name,email)).isEmpty()) throw invalid();
    }
    private static String normalizeEmail(String email) {
        if(email==null) throw invalid();
        return email.trim().toLowerCase(Locale.ROOT);
    }
    private static void validateCredentials(String username,String password) {
        if(username==null || !username.matches("[a-z0-9][a-z0-9._-]{2,63}") ||
           password==null || password.length()<16 || password.length()>128 ||
           !password.matches("[!-~]+") || !password.matches(".*[A-Z].*") ||
           !password.matches(".*[a-z].*") || !password.matches(".*[0-9].*") ||
           !password.matches(".*[^a-zA-Z0-9].*")) throw invalid();
    }
    private static ResponseStatusException invalid() {return new ResponseStatusException(HttpStatus.BAD_REQUEST,"Informations d'accès numérique invalides");}
    private static ResponseStatusException conflict() {return new ResponseStatusException(HttpStatus.CONFLICT,"Identité numérique non vérifiée ou déjà utilisée");}
    private static ResponseStatusException unavailable() {return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Service d'accès numérique indisponible");}
}
