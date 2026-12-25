package ma.enset.security.notification;
import java.util.Map;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.kafka.support.KafkaUtils;
import org.springframework.util.backoff.FixedBackOff;
@Configuration
class KafkaConfiguration {
    @Bean DefaultErrorHandler notificationErrorHandler() {
        KafkaUtils.setConsumerRecordFormatter(r->"credit-event partition="+r.partition()+",offset="+r.offset());
        var handler=new DefaultErrorHandler(new FixedBackOff(2000L,FixedBackOff.UNLIMITED_ATTEMPTS));
        handler.setClassifications(Map.of(),true);
        handler.setAckAfterHandle(false);
        handler.setCommitRecovered(false);
        return handler;
    }
}
