package ma.enset.security.credit;

import java.util.concurrent.TimeUnit;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

@Component
@ConditionalOnProperty(name="ebank.kafka.enabled",havingValue="true")
class KafkaCreditEventSender implements CreditEventSender {
    static final String TOPIC="ebank.credit.events.v1";
    private final KafkaTemplate<String,String> kafka;
    private static final JsonMapper MAPPER=JsonMapper.builder().build();
    KafkaCreditEventSender(KafkaTemplate<String,String> kafka) { this.kafka=kafka; }
    static String serialize(CreditOutboxEvent.Payload payload) { return MAPPER.writeValueAsString(payload); }
    @Override public void send(String key,CreditOutboxEvent.Payload payload) throws Exception {
        // Require broker acknowledgement before marking durable outbox row published.
        kafka.send(TOPIC,key,serialize(payload)).get(15,TimeUnit.SECONDS);
    }
}
