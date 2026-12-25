package ma.enset.security.notification;

import static org.assertj.core.api.Assertions.*;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Opt-in using only a separately provisioned disposable PostgreSQL database. */
@EnabledIfEnvironmentVariable(named="EBANK_NOTIFICATION_TEST_URL",
    matches="jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/ebank_notification_test")
@SpringBootTest(properties={"eureka.client.enabled=false","spring.kafka.listener.auto-startup=false"})
class PostgreSqlNotificationTest {
    @DynamicPropertySource static void db(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url",()->System.getenv("EBANK_NOTIFICATION_TEST_URL"));
        registry.add("spring.datasource.username",()->System.getenv("EBANK_NOTIFICATION_TEST_USER"));
        registry.add("spring.datasource.password",()->System.getenv("EBANK_NOTIFICATION_TEST_PASSWORD"));
    }
    @Autowired Flyway flyway;
    @Autowired JdbcTemplate jdbc;
    @Autowired NotificationConsumer consumer;
    @Autowired NotificationStore store;
    @Test void migrationAndReplayAreValidInRealPostgreSql() {
        assertThat(flyway.info().current().getVersion().getVersion()).isEqualTo("1");
        assertThat(flyway.info().pending()).isEmpty();
        String reference="CR-"+UUID.randomUUID().toString().toUpperCase(java.util.Locale.ROOT);
        String owner="a".repeat(64);
        String eventId=UUID.randomUUID().toString();
        String raw="""
            {"eventId":"%s","eventType":"CREDIT_DECIDED","reference":"%s","ownerKey":"%s","channel":"TELEGRAM","status":"REJECTED","occurredAt":"2026-10-12T10:00:00.123456789Z"}
            """.formatted(eventId,reference,owner);
        var rec=new ConsumerRecord<>(CreditEvent.TOPIC,0,1L,reference,raw);
        var ack=new AtomicInteger();
        try {
            consumer.consume(rec,()->{
                assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
                assertThat(jdbc.queryForObject("SELECT count(*) FROM credit_notifications WHERE event_id=?",Integer.class,UUID.fromString(eventId))).isEqualTo(1);
                ack.incrementAndGet();
            });
            consumer.consume(rec,ack::incrementAndGet);
            assertThat(ack.get()).isEqualTo(2);
            assertThat(store.mine(owner,100)).anySatisfy(n->{
                assertThat(n.reference()).isEqualTo(reference);
                assertThat(n.channel()).isEqualTo("TELEGRAM");
                assertThat(n.occurredAt()).isEqualTo(Instant.parse("2026-10-12T10:00:00.123456Z"));
            });
            assertThat(jdbc.queryForObject("SELECT count(*) FROM credit_notifications WHERE event_id=?",Integer.class,UUID.fromString(eventId))).isEqualTo(1);
        } finally {
            jdbc.update("DELETE FROM credit_notifications WHERE event_id=?",UUID.fromString(eventId));
        }
    }
}
