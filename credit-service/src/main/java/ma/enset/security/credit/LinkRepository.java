package ma.enset.security.credit;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

interface LinkRepository extends JpaRepository<TelegramLink,String> {
    Optional<TelegramLink> findByTelegramUserId(Long telegramUserId);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select l from TelegramLink l where l.ownerKey = :owner")
    Optional<TelegramLink> lockOwner(@Param("owner") String owner);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select l from TelegramLink l where l.linkTokenHash = :hash")
    Optional<TelegramLink> lockToken(@Param("hash") String hash);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select l from TelegramLink l where l.telegramUserId = :id")
    Optional<TelegramLink> lockTelegram(@Param("id") long telegramUserId);
}
