package ma.enset.security.credit;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

/** Immutable event identity/payload; only delivery bookkeeping changes. */
@Entity
@Table(name="credit_outbox", uniqueConstraints={
    @UniqueConstraint(name="uq_credit_outbox_event_id",columnNames="event_id"),
    @UniqueConstraint(name="uq_credit_outbox_reference_type",columnNames={"reference","event_type"})},
    indexes=@Index(name="ix_credit_outbox_pending",columnList="published_at,next_attempt_at,id"))
class CreditOutboxEvent {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="event_id",nullable=false,length=36,updatable=false) String eventId;
    @Enumerated(EnumType.STRING) @Column(name="event_type",nullable=false,length=24,updatable=false) CreditEventType eventType;
    @Column(nullable=false,length=48,updatable=false) String reference;
    @Column(name="owner_key",nullable=false,length=64,updatable=false) String ownerKey;
    @Enumerated(EnumType.STRING) @Column(nullable=false,length=16,updatable=false) SubmissionChannel channel;
    @Enumerated(EnumType.STRING) @Column(nullable=false,length=16,updatable=false) CreditStatus status;
    @Column(name="occurred_at",nullable=false,updatable=false) Instant occurredAt;
    @Column(name="event_sequence",nullable=false,updatable=false) int eventSequence;
    @Column(name="next_attempt_at",nullable=false) Instant nextAttemptAt;
    @Column(nullable=false) int attempts;
    @Column(name="published_at") Instant publishedAt;

    protected CreditOutboxEvent() {}
    static CreditOutboxEvent of(CreditRequest credit,CreditEventType type,Instant now) {
        var event=new CreditOutboxEvent();
        event.eventId=UUID.randomUUID().toString(); event.eventType=type;
        event.reference=credit.reference; event.ownerKey=credit.ownerKey; event.channel=credit.channel;
        boolean created=type==CreditEventType.CREDIT_CREATED;
        event.eventSequence=created?1:2;
        event.status=created?CreditStatus.PENDING:credit.status;
        event.occurredAt=created?credit.submittedAt:credit.decidedAt;
        event.nextAttemptAt=now;
        return event;
    }
    // Explicit allowlist: never deserialize or serialize the persistence entity itself to Kafka.
    record Payload(String eventId,String eventType,String reference,String ownerKey,String channel,String status,String occurredAt) {}
    Payload payload() {
        return new Payload(eventId,eventType.name(),reference,ownerKey,channel.name(),status.name(),occurredAt.toString());
    }
}
