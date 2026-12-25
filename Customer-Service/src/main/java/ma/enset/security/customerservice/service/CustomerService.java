package ma.enset.security.customerservice.service;

import ma.enset.security.customerservice.entities.Customer;
import ma.enset.security.customerservice.repositories.CustomerRepo;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ResponseStatusException;
import java.util.List;

@Service
public class CustomerService {
    private final CustomerRepo repo;
    public CustomerService(CustomerRepo repo) { this.repo = repo; }
    public List<Customer> getAllCustomers() { return repo.findAll(); }
    public Customer findCustomerById(Long id) {
        return repo.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Client introuvable"));
    }
    public Customer self(Jwt jwt) {
        if (jwt.getIssuer() == null || jwt.getSubject() == null || jwt.getSubject().isBlank()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Identité non associée");
        }
        return repo.findByIdentityIssuerAndIdentitySubject(jwt.getIssuer().toString(), jwt.getSubject())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Identité non associée"));
    }
    public Customer saveCustomer(Customer customer) { return repo.save(customer); }
    public void seed(String issuer, String subject, String name, String email) {
        if (repo.findByIdentityIssuerAndIdentitySubject(issuer, subject).isEmpty()) {
            saveCustomer(Customer.builder().identityIssuer(issuer).identitySubject(subject).name(name).email(email).build());
        }
    }
}
