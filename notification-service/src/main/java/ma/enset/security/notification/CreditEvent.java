package ma.enset.security.notification;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import java.util.regex.Pattern;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

record CreditEvent(UUID eventId,Type eventType,String reference,String ownerKey,Channel channel,Status status,Instant occurredAt) {
    enum Type { CREDIT_CREATED,CREDIT_DECIDED }
    enum Channel { ANGULAR,TELEGRAM }
    enum Status { PENDING,ACCEPTED,REJECTED }

    static final String TOPIC="ebank.credit.events.v1";
    private static final String UUID_PATTERN="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
    private static final Pattern UUID_MATCH=Pattern.compile(UUID_PATTERN);
    private static final Pattern REFERENCE=Pattern.compile("CR-"+UUID_PATTERN);
    private static final Pattern OWNER=Pattern.compile("[0-9a-f]{64}");
    static CreditEvent parse(ObjectMapper json,String key,String raw) {
        if(key==null || !REFERENCE.matcher(key).matches() || raw==null || raw.length()>4096) throw invalid();
        try {
            JsonNode n=json.reader().with(tools.jackson.core.StreamReadFeature.STRICT_DUPLICATE_DETECTION).with(tools.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(raw);
            if(n==null || !n.isObject() || n.size()!=7) throw invalid();
            String id=string(n,"eventId"), reference=string(n,"reference"), owner=string(n,"ownerKey");
            if(!UUID_MATCH.matcher(id).matches() || !REFERENCE.matcher(reference).matches()
                || !key.equals(reference) || !OWNER.matcher(owner).matches()) throw invalid();
            Type type=Type.valueOf(string(n,"eventType"));
            Status status=Status.valueOf(string(n,"status"));
            Channel channel=Channel.valueOf(string(n,"channel"));
            Instant occurred=Instant.parse(string(n,"occurredAt"));
            if((type==Type.CREDIT_CREATED)!=(status==Status.PENDING) ||
                occurred.isBefore(Instant.parse("1900-01-01T00:00:00Z")) ||
                !occurred.isBefore(Instant.parse("9999-01-01T00:00:00Z"))) throw invalid();
            return new CreditEvent(UUID.fromString(id),type,reference,owner,channel,status,occurred.truncatedTo(ChronoUnit.MICROS));
        } catch(RuntimeException e) {
            // Never retain parser exceptions containing untrusted input.
            throw invalid();
        }
    }
    private static String string(JsonNode n,String field) {
        JsonNode v=n.get(field);
        if(v==null || !v.isTextual()) throw invalid();
        return v.asText();
    }
    private static IllegalArgumentException invalid() { return new IllegalArgumentException("Invalid credit event"); }
}
