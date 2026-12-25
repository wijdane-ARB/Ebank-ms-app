package ma.enset.security.credit;

import static ma.enset.security.credit.ApiData.*;
import static org.assertj.core.api.Assertions.*;
import java.math.BigDecimal;
import java.time.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(properties={
    "spring.datasource.url=jdbc:h2:mem:retention-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa","spring.datasource.password=","spring.jpa.hibernate.ddl-auto=create-drop",
    "eureka.client.enabled=false","ebank.telegram-bot-username=demo_credit_bot","ebank.retention.enabled=true"})
@Import(CreditIntegrationTest.Fixtures.class)
class TelegramRetentionTest {
    @DynamicPropertySource static void keys(DynamicPropertyRegistry r) {
        r.add("ebank.bot-key",()->"bot-retention-fixture-"+"x".repeat(32));
        r.add("ebank.mcp-key",()->"mcp-retention-fixture-"+"y".repeat(32));
    }
    @Autowired TelegramWorkflow telegram;
    @Autowired TelegramRetention retention;
    @Autowired LinkRepository links;
    @Autowired GrantRepository grants;
    @Autowired CreditRepository credits;
    @Autowired AtomicReference<Instant> now;

    @Test void clearsExpiredPendingAndUnusedGrantsButPreservesCommittedCreditAndBinding() {
        var alice=new Identity.Owner("retention-alice",1L);
        var bob=new Identity.Owner("retention-bob",2L);
        String start=telegram.start(alice).deepLink().split("start=")[1];
        var receipt=telegram.redeem(new RedeemInput(start,8001L));
        telegram.confirm(alice.ownerKey(),receipt.code());
        var unused=telegram.grant(new GrantInput(8001L,new BigDecimal("200.00"),6,"unused-retention-intent"));
        var committed=telegram.grant(new GrantInput(8001L,new BigDecimal("300.00"),9,"committed-retention-intent"));
        var request=telegram.useGrant(committed.grant());
        telegram.start(bob);
        now.set(now.get().plus(Duration.ofDays(2)));
        retention.clean();
        assertThat(grants.findById(Credentials.sha256(unused.grant()))).isEmpty();
        assertThat(grants.findById(Credentials.sha256(committed.grant()))).isPresent();
        assertThat(credits.count()).isEqualTo(1);
        assertThat(telegram.useGrant(committed.grant()).reference()).isEqualTo(request.reference());
        assertThat(telegram.info(alice.ownerKey()).status()).isEqualTo("LINKED");
        var pending=links.findById(bob.ownerKey()).orElseThrow();
        assertThat(pending.linkTokenHash).isNull();
        assertThat(pending.expiresAt).isNull();
        assertThat(telegram.info(bob.ownerKey()).status()).isEqualTo("UNLINKED");
    }
}
