package ma.enset.security.credit;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name="telegram_grants")
class TelegramGrant {
    @Id @Column(length=64) String grantHash;
    @Column(nullable=false,length=64,updatable=false) String ownerKey;
    @Column(nullable=false,length=64,updatable=false) String bindingId;
    @Column(nullable=false,updatable=false) Long telegramUserId;
    @Column(nullable=false,updatable=false,precision=14,scale=2) BigDecimal amount;
    @Column(nullable=false,updatable=false) int durationMonths;
    @Column(nullable=false,updatable=false) Instant expiresAt;
    @Column(length=48) String creditReference;
}
