package ma.enset.security.credit;

import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
@ConditionalOnProperty(name="ebank.kafka.enabled",havingValue="true")
class CreditOutboxPublisher {
    private static final Logger log=LoggerFactory.getLogger(CreditOutboxPublisher.class);
    private final CreditOutboxRepository events;
    private final CreditEventSender sender;
    private final TransactionTemplate tx;
    private final Clock clock;
    CreditOutboxPublisher(CreditOutboxRepository events,CreditEventSender sender,TransactionTemplate tx,Clock clock) {
        this.events=events; this.sender=sender; this.tx=tx; this.clock=clock;
    }
    @Scheduled(fixedDelayString="${ebank.kafka.interval-ms:1000}")
    void publishBatch() {
        for(int i=0;i<20 && !Thread.currentThread().isInterrupted() && publishNext();i++) { /* bounded batch */ }
    }
    boolean publishNext() {
        return Boolean.TRUE.equals(tx.execute(s->{
            var rows=events.lockNext(clock.instant(),PageRequest.of(0,1));
            if(rows.isEmpty()) return false;
            var e=rows.getFirst();
            if(e.publishedAt!=null || e.nextAttemptAt.isAfter(clock.instant())) return false;
            try {
                sender.send(e.reference,e.payload());
                e.publishedAt=clock.instant();
            } catch(Exception failure) {
                // Retry without changing payload or eventId. An uncertain acknowledgement can produce
                // a duplicate: consumers must deduplicate by eventId (at-least-once delivery).
                e.attempts=Math.min(e.attempts+1,30);
                e.nextAttemptAt=clock.instant().plusSeconds(Math.min(60,1L << Math.min(e.attempts,6)));
                log.warn("Credit outbox delivery deferred ({}); retry scheduled",failure.getClass().getSimpleName());
                if(failure instanceof InterruptedException) Thread.currentThread().interrupt();
            }
            return true;
        }));
    }
}
