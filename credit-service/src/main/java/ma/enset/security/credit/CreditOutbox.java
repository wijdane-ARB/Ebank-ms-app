package ma.enset.security.credit;

import java.time.Clock;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
class CreditOutbox {
    private final CreditOutboxRepository events;
    private final Clock clock;
    CreditOutbox(CreditOutboxRepository events,Clock clock) { this.events=events; this.clock=clock; }

    @Transactional(propagation=Propagation.MANDATORY)
    public void created(CreditRequest credit) {
        events.save(CreditOutboxEvent.of(credit,CreditEventType.CREDIT_CREATED,clock.instant()));
    }
    @Transactional(propagation=Propagation.MANDATORY)
    public void decided(CreditRequest credit) {
        // Pre-outbox pending credits may receive a decision after migration; enqueue their persisted
        // creation snapshot first. No bulk historical notification/replay on startup.
        if(!events.existsByReferenceAndEventType(credit.reference,CreditEventType.CREDIT_CREATED))
            events.save(CreditOutboxEvent.of(credit,CreditEventType.CREDIT_CREATED,clock.instant()));
        events.save(CreditOutboxEvent.of(credit,CreditEventType.CREDIT_DECIDED,clock.instant()));
    }
}
