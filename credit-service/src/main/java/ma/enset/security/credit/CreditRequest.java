package ma.enset.security.credit;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name="credit_requests",
       uniqueConstraints=@UniqueConstraint(name="uq_credit_owner_channel_intent",columnNames={"owner_key","channel","intent_key"}),
       indexes={@Index(name="ix_credit_submission",columnList="submitted_at"),
                @Index(name="ix_credit_owner",columnList="owner_key,submitted_at")})
class CreditRequest {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(nullable=false,unique=true,length=48,updatable=false) String reference;
    @Column(nullable=false,updatable=false) Long customerId;
    @Column(nullable=false,length=64,updatable=false,name="owner_key") String ownerKey;
    @Column(nullable=false,length=128,updatable=false,name="intent_key") String intentKey;
    @Column(nullable=false,precision=14,scale=2,updatable=false) BigDecimal amount;
    @Column(nullable=false,updatable=false) int durationMonths;
    @Enumerated(EnumType.STRING) @Column(nullable=false,length=16) CreditStatus status;
    @Enumerated(EnumType.STRING) @Column(nullable=false,length=16,updatable=false) SubmissionChannel channel;
    @Column(nullable=false,updatable=false,name="submitted_at") Instant submittedAt;
    Instant decidedAt;
    @Column(length=1000) String decisionReason;
    @Column(length=64) String advisorId;
}
