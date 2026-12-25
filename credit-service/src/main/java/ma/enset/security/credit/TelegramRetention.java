package ma.enset.security.credit;

import java.time.Clock;
import java.time.Duration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Clears only unusable authorization material. Never deletes credit history,
 * committed grants (which support idempotent retries), or active bindings. */
@Service
@ConditionalOnProperty(name="ebank.retention.enabled",havingValue="true")
class TelegramRetention {
    private final LinkRepository links;
    private final GrantRepository grants;
    private final Clock clock;
    private final TransactionTemplate tx;

    TelegramRetention(LinkRepository links, GrantRepository grants, Clock clock, TransactionTemplate tx) {
        this.links=links; this.grants=grants; this.clock=clock; this.tx=tx;
    }

    @Scheduled(fixedDelayString="${ebank.retention.interval-ms:3600000}",
               initialDelayString="${ebank.retention.interval-ms:3600000}")
    void clean() {
        var now=clock.instant();
        tx.executeWithoutResult(s->{
            links.clearExpiredPending(now);
            // Leave a grace period for delayed/in-flight delivery. Expired
            // unused grants already cannot submit credit.
            grants.deleteUnusedExpiredBefore(now.minus(Duration.ofDays(1)));
        });
    }
}
