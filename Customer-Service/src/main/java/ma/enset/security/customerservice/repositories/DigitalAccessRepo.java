package ma.enset.security.customerservice.repositories;

import ma.enset.security.customerservice.entities.DigitalAccessOperation;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.Optional;
import java.util.UUID;

public interface DigitalAccessRepo extends JpaRepository<DigitalAccessOperation,UUID> {
    Optional<DigitalAccessOperation> findByCustomerId(Long id);
    Optional<DigitalAccessOperation> findByRequestId(UUID id);
    Optional<DigitalAccessOperation> findByUsername(String username);
    Optional<DigitalAccessOperation> findByEmail(String email);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select o from DigitalAccessOperation o where o.id=:id")
    Optional<DigitalAccessOperation> lockById(@Param("id") UUID id);
}
