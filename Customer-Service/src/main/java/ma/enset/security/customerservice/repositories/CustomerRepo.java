package ma.enset.security.customerservice.repositories;

import ma.enset.security.customerservice.entities.Customer;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;

public interface CustomerRepo extends JpaRepository<Customer, Long> {
    Optional<Customer> findByIdentityIssuerAndIdentitySubject(String issuer, String subject);
}
