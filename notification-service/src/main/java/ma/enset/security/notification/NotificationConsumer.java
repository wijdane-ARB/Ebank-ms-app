package ma.enset.security.notification;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.support.Acknowledgment;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
class NotificationConsumer {
    private static final Logger LOG=LoggerFactory.getLogger(NotificationConsumer.class);
    private final NotificationStore store;
    private final ObjectMapper json;
    NotificationConsumer(NotificationStore store,ObjectMapper json) { this.store=store; this.json=json; }

    @KafkaListener(topics=CreditEvent.TOPIC)
    void consume(ConsumerRecord<String,String> record,Acknowledgment ack) {
        CreditEvent event;
        try {
            if(!CreditEvent.TOPIC.equals(record.topic())) throw new IllegalArgumentException("Unexpected topic");
            event=CreditEvent.parse(json,record.key(),record.value());
        } catch(IllegalArgumentException ex) {
            LOG.warn("Rejected invalid credit event: partition={}, offset={}",record.partition(),record.offset());
            ack.acknowledge();
            return;
        }
        if(event.eventType()==CreditEvent.Type.CREDIT_CREATED) {
            ack.acknowledge();
            return;
        }
        NotificationStore.InsertResult result;
        try {
            result=store.saveDecision(event);
        } catch(RuntimeException ex) {
            throw new IllegalStateException("Notification persistence failed; Kafka delivery must be retried");
        }
        if(result==NotificationStore.InsertResult.CONFLICT)
            LOG.warn("Rejected conflicting event ID: partition={}, offset={}",record.partition(),record.offset());
        // The transactional persistence bean has committed before we reach this point.
        ack.acknowledge();
    }
}
