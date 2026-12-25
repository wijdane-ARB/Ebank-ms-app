package ma.enset.security.credit;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

interface CreditOutboxRepository extends JpaRepository<CreditOutboxEvent,Long> {
    boolean existsByReferenceAndEventType(String reference,CreditEventType eventType);
    List<CreditOutboxEvent> findAllByReferenceOrderByEventSequenceAsc(String reference);
    // A failed creation is retried before its decision, while unrelated references may progress.
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from CreditOutboxEvent e where e.publishedAt is null and e.nextAttemptAt <= :now " +
           "and not exists (select p.id from CreditOutboxEvent p where p.reference=e.reference " +
           "and p.eventSequence < e.eventSequence and p.publishedAt is null) order by e.id")
    List<CreditOutboxEvent> lockNext(@Param("now") Instant now,Pageable page);
}
