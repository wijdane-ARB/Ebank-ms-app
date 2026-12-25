package ma.enset.security.notification;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(properties={
    "spring.datasource.url=jdbc:h2:mem:notification-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa","spring.datasource.password=",
    "eureka.client.enabled=false","spring.kafka.listener.auto-startup=false"})
@AutoConfigureMockMvc
class NotificationIntegrationTest {
    private static final String ISSUER="http://fictional.local/realms/ebank-realm";
    private static final String REF="CR-00000000-0000-0000-0000-000000000001";
    private static final String REF2="CR-00000000-0000-0000-0000-000000000002";
    private static final UUID E1=UUID.fromString("00000000-0000-0000-0000-000000000010");
    private static final UUID E2=UUID.fromString("00000000-0000-0000-0000-000000000020");
    @Autowired JdbcTemplate jdbc;
    @Autowired NotificationStore store;
    @Autowired NotificationConsumer consumer;
    @Autowired ObjectMapper json;
    @Autowired MockMvc mvc;
    @BeforeEach void clean() { jdbc.update("DELETE FROM credit_notifications"); }
    private static Jwt token(String subject) {
        return Jwt.withTokenValue("fictional").header("alg","none").issuer(ISSUER).subject(subject).build();
    }
    private static String owner(String subject) { return NotificationApi.ownerKey(token(subject)); }
    private static RequestPostProcessor as(String sub,String role) {
        return jwt().jwt(j->j.issuer(ISSUER).subject(sub)).authorities(new SimpleGrantedAuthority("ROLE_"+role));
    }
    private static String event(UUID id,String ref,String subject,String type,String status,String time) {
        return """
            {"eventId":"%s","eventType":"%s","reference":"%s","ownerKey":"%s","channel":"ANGULAR","status":"%s","occurredAt":"%s"}
            """.formatted(id,type,ref,owner(subject),status,time);
    }
    private static ConsumerRecord<String,String> msg(String key,String value) {
        return new ConsumerRecord<>(CreditEvent.TOPIC,0,0L,key,value);
    }
    private static String decision(UUID id,String ref,String subject,String status,String time) {
        return event(id,ref,subject,"CREDIT_DECIDED",status,time);
    }
    private int count() { return jdbc.queryForObject("SELECT count(*) FROM credit_notifications",Integer.class); }
    @Test void decisionIsCommittedBeforeAckAndReplayCannotOverwrite() {
        var ack=new AtomicInteger();
        String raw=decision(E1,REF,"alice","ACCEPTED","2026-10-12T10:00:00.123456789Z");
        consumer.consume(msg(REF,raw),()->{
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            assertThat(count()).isEqualTo(1);
            ack.incrementAndGet();
        });
        consumer.consume(msg(REF,raw),ack::incrementAndGet);
        consumer.consume(msg(REF,decision(E1,REF,"bob","REJECTED","2026-10-12T10:00:00Z")),ack::incrementAndGet);
        assertThat(ack.get()).isEqualTo(3);
        assertThat(count()).isEqualTo(1);
        assertThat(store.mine(owner("alice"),10)).containsExactly(new NotificationStore.PublicNotification(
            REF,"ACCEPTED","ANGULAR",Instant.parse("2026-10-12T10:00:00.123456Z")));
        assertThat(store.mine(owner("bob"),10)).isEmpty();
    }
    @Test void creationAndMalformedEventsNeverPersist() {
        String creation=event(E1,REF,"alice","CREDIT_CREATED","PENDING","2026-10-12T10:00:00Z");
        String valid=decision(E1,REF,"alice","ACCEPTED","2026-10-12T10:00:00Z");
        var ack=new AtomicInteger();
        consumer.consume(msg(REF,creation),ack::incrementAndGet);
        consumer.consume(msg(REF2,valid),ack::incrementAndGet);
        consumer.consume(msg(REF,valid.replace("ACCEPTED","PENDING")),ack::incrementAndGet);
        consumer.consume(msg(REF,valid.replace("ANGULAR","OTHER")),ack::incrementAndGet);
        consumer.consume(msg(REF,valid.stripTrailing().replace("}",",\"amount\":10}")),ack::incrementAndGet);
        consumer.consume(msg(REF,valid.stripTrailing().replace("}",",\"status\":\"REJECTED\"}")),ack::incrementAndGet);
        consumer.consume(msg(REF,valid + "{}"),ack::incrementAndGet);
        consumer.consume(msg(REF,"malformed"),ack::incrementAndGet);
        assertThat(count()).isZero();
        assertThat(ack.get()).isEqualTo(8);
    }
    @Test void storeFailureDoesNotAcknowledge() {
        var failedStore=new NotificationStore(null) {
            @Override public InsertResult saveDecision(CreditEvent event) { throw new IllegalStateException("fictional db failure"); }
        };
        var local=new NotificationConsumer(failedStore,json);
        var ack=new AtomicInteger();
        assertThatThrownBy(()->local.consume(msg(REF,decision(E1,REF,"alice","ACCEPTED","2026-10-12T10:00:00Z")),ack::incrementAndGet))
            .hasMessageContaining("retried");
        assertThat(ack.get()).isZero();
    }
    @Test void apiIsOwnerScopedBoundedAndNewestFirst() throws Exception {
        consumer.consume(msg(REF,decision(E1,REF,"alice","ACCEPTED","2026-10-12T10:00:00Z")),()->{});
        consumer.consume(msg(REF2,decision(E2,REF2,"alice","REJECTED","2026-10-12T11:00:00Z")),()->{});
        mvc.perform(get("/api/notifications").with(as("bob","CLIENT")).param("ownerKey",owner("alice")))
            .andExpect(status().isOk()).andExpect(content().json("[]"));
        mvc.perform(get("/api/notifications").with(as("alice","CLIENT")).param("limit","1"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].reference").value(REF2))
            .andExpect(jsonPath("$[0].status").value("REJECTED"))
            .andExpect(jsonPath("$[0].occurredAt").value("2026-10-12T11:00:00Z"))
            .andExpect(jsonPath("$[0].ownerKey").doesNotExist())
            .andExpect(jsonPath("$[0].eventId").doesNotExist());
        mvc.perform(get("/api/notifications")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/notifications").with(as("alice","ADMIN"))).andExpect(status().isForbidden());
        mvc.perform(post("/api/notifications").with(as("alice","CLIENT"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/notifications").with(as("alice","CLIENT")).param("limit","101")).andExpect(status().isBadRequest());
    }
}
