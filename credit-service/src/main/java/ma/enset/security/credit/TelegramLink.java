package ma.enset.security.credit;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name="telegram_links")
class TelegramLink {
    @Id @Column(length=64) String ownerKey;
    @Column(nullable=false) Long customerId;
    @Column(unique=true) Long telegramUserId;
    @Column(unique=true,length=64) String linkTokenHash;
    Long pendingTelegramUserId;
    @Column(length=64) String codeHash;
    Instant expiresAt;
    int attempts;
    @Column(length=64) String bindingId;

    void clearPending() {
        linkTokenHash=null; pendingTelegramUserId=null; codeHash=null; expiresAt=null; attempts=0;
    }
}
