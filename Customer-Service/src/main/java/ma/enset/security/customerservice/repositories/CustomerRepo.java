package ma.enset.security.customerservice.repositories;

import ma.enset.security.customerservice.entities.Customer;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CustomerRepo extends JpaRepository<Customer, Long> {
    boolean existsByEmailIgnoreCase(String email);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from Customer c where c.id=:id")
    Optional<Customer> lockById(@Param("id") Long id);
    Optional<Customer> findByIdentityIssuerAndIdentitySubject(String issuer, String subject);
}
