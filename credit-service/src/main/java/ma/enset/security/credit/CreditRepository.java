package ma.enset.security.credit;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

interface CreditRepository extends JpaRepository<CreditRequest,Long> {
    List<CreditRequest> findAllByOwnerKeyOrderBySubmittedAtDescIdDesc(String ownerKey);
    Optional<CreditRequest> findByOwnerKeyAndReference(String ownerKey,String reference);
    Optional<CreditRequest> findByOwnerKeyAndChannelAndIntentKey(String ownerKey,SubmissionChannel channel,String intentKey);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from CreditRequest r where r.id = :id")
    Optional<CreditRequest> locked(@Param("id") long id);
    List<CreditRequest> findAllBySubmittedAtGreaterThanEqualAndSubmittedAtLessThanOrderBySubmittedAtDescIdDesc(Instant start,Instant end);
}
