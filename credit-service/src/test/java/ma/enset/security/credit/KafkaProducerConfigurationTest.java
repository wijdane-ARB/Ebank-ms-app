package ma.enset.security.credit;

import static org.assertj.core.api.Assertions.*;
import java.util.HashSet;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.kafka.core.KafkaTemplate;

/** Start enabled publisher configuration against an inert destination with no events or broker calls. */
@SpringBootTest(properties={
    "spring.datasource.url=jdbc:h2:mem:kafka-config-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa","spring.datasource.password=","spring.jpa.hibernate.ddl-auto=create-drop",
    "eureka.client.enabled=false","ebank.retention.enabled=false","ebank.kafka.enabled=true",
    "ebank.kafka.interval-ms=3600000","spring.kafka.bootstrap-servers=127.0.0.1:1"})
class KafkaProducerConfigurationTest {
    @Autowired KafkaCreditEventSender sender;
    @Autowired CreditOutboxPublisher publisher;
    @Autowired KafkaTemplate<String,String> template;
    @Autowired CreditOutboxRepository events;

    @Test void enabledProducerWiresAndUsesStrictWirePayload() throws Exception {
        assertThat(sender).isNotNull(); assertThat(publisher).isNotNull(); assertThat(template).isNotNull();
        assertThat(events.count()).isZero();
        assertThat(publisher.publishNext()).isFalse(); // no send with empty outbox
        assertThat(KafkaCreditEventSender.TOPIC).isEqualTo("ebank.credit.events.v1");
        String eventId=UUID.randomUUID().toString();
        var payload=new CreditOutboxEvent.Payload(eventId,"CREDIT_CREATED","CR-FIXTURE","fixture-owner","ANGULAR","PENDING","2026-12-25T12:00:00Z");
        var json=new com.fasterxml.jackson.databind.ObjectMapper().readTree(KafkaCreditEventSender.serialize(payload));
        var fields=new HashSet<String>(); json.fieldNames().forEachRemaining(fields::add);
        assertThat(fields).containsExactlyInAnyOrder("eventId","eventType","reference","ownerKey","channel","status","occurredAt");
        assertThat(json.get("eventId").asText()).isEqualTo(eventId);
        assertThat(json.get("occurredAt").asText()).isEqualTo("2026-12-25T12:00:00Z");
    }
}
