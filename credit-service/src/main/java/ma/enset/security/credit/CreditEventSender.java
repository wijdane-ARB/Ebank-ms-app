package ma.enset.security.credit;

@FunctionalInterface
interface CreditEventSender {
    void send(String key,CreditOutboxEvent.Payload payload) throws Exception;
}
