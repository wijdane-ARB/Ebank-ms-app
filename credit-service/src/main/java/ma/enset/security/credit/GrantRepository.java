package ma.enset.security.credit;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.time.Instant;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

interface GrantRepository extends JpaRepository<TelegramGrant,String> {
    @Modifying
    @Query("delete from TelegramGrant g where g.creditReference is null and g.expiresAt < :cutoff")
    int deleteUnusedExpiredBefore(@Param("cutoff") Instant cutoff);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from TelegramGrant g where g.grantHash = :id")
    Optional<TelegramGrant> locked(@Param("id") String hash);
}
