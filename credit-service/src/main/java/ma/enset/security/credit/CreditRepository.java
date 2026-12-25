package ma.enset.security.credit;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

interface CreditRepository extends JpaRepository<CreditRequest,Long> {
    Page<CreditRequest> findAllByOwnerKeyOrderBySubmittedAtDescIdDesc(String ownerKey, Pageable page);
    List<CreditRequest> findTop1001ByOwnerKeyOrderBySubmittedAtDescIdDesc(String ownerKey);
    List<CreditRequest> findTop4ByOwnerKeyOrderBySubmittedAtDescIdDesc(String ownerKey);
    List<CreditRequest> findTop10ByOwnerKeyOrderBySubmittedAtDescIdDesc(String ownerKey);
    @Query("select r.status, count(r) from CreditRequest r where r.ownerKey = :owner group by r.status")
    List<Object[]> ownerCounts(@Param("owner") String owner);
    Optional<CreditRequest> findByOwnerKeyAndReference(String ownerKey,String reference);
    Optional<CreditRequest> findByOwnerKeyAndChannelAndIntentKey(String ownerKey,SubmissionChannel channel,String intentKey);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from CreditRequest r where r.id = :id")
    Optional<CreditRequest> locked(@Param("id") long id);
    Page<CreditRequest> findAllBySubmittedAtGreaterThanEqualAndSubmittedAtLessThanOrderBySubmittedAtDescIdDesc(
        Instant start,Instant end,Pageable page);
    List<CreditRequest> findTop1001BySubmittedAtGreaterThanEqualAndSubmittedAtLessThanOrderBySubmittedAtDescIdDesc(
        Instant start,Instant end);
    @Query("select r.status, r.channel, count(r) from CreditRequest r " +
           "where r.submittedAt >= :start and r.submittedAt < :end group by r.status,r.channel")
    List<Object[]> dashboardCounts(@Param("start") Instant start,@Param("end") Instant end);

    // Preserve the historical millisecond resolution, without materializing entities.
    @Query("select avg(floor(timestampdiff(nanosecond,r.submittedAt,r.decidedAt)/1000000.0)) " +
           "from CreditRequest r where r.submittedAt >= :start and r.submittedAt < :end and r.decidedAt is not null " +
           "and r.status <> ma.enset.security.credit.CreditStatus.PENDING")
    Double averageProcessingMillis(@Param("start") Instant start,@Param("end") Instant end);
}
