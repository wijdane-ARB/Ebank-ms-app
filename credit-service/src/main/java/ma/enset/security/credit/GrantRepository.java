package ma.enset.security.credit;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

interface GrantRepository extends JpaRepository<TelegramGrant,String> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from TelegramGrant g where g.grantHash = :id")
    Optional<TelegramGrant> locked(@Param("id") String hash);
}
