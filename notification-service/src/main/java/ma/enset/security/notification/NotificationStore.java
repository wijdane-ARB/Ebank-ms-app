package ma.enset.security.notification;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
class NotificationStore {
    private final JdbcTemplate jdbc;
    NotificationStore(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    record PublicNotification(String reference,String status,String channel,Instant occurredAt) {}
    private record Existing(String reference,String ownerKey,String channel,String status,Instant occurredAt) {}
    enum InsertResult { INSERTED,DUPLICATE,CONFLICT }

    @Transactional
    public InsertResult saveDecision(CreditEvent event) {
        if(event.eventType()!=CreditEvent.Type.CREDIT_DECIDED || event.status()==CreditEvent.Status.PENDING)
            throw new IllegalArgumentException("Only final decisions are notifications");
        var at=OffsetDateTime.ofInstant(event.occurredAt(),ZoneOffset.UTC);
        int inserted=jdbc.update("""
            INSERT INTO credit_notifications(event_id,reference,owner_key,channel,status,occurred_at)
            VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING
            """,event.eventId(),event.reference(),event.ownerKey(),event.channel().name(),event.status().name(),at);
        if(inserted==1) return InsertResult.INSERTED;
        Existing existing=jdbc.queryForObject("""
            SELECT reference,owner_key,channel,status,occurred_at FROM credit_notifications WHERE event_id=?
            """,(rs,i)->new Existing(rs.getString("reference"),rs.getString("owner_key"),rs.getString("channel"),
            rs.getString("status"),rs.getObject("occurred_at",OffsetDateTime.class).toInstant()),event.eventId());
        if(existing==null) throw new IllegalStateException("Missing duplicate notification");
        return existing.equals(new Existing(event.reference(),event.ownerKey(),event.channel().name(),
            event.status().name(),event.occurredAt()))?InsertResult.DUPLICATE:InsertResult.CONFLICT;
    }

    @Transactional(readOnly=true)
    public List<PublicNotification> mine(String ownerKey,int limit) {
        return jdbc.query("""
            SELECT reference,status,channel,occurred_at FROM credit_notifications
            WHERE owner_key=? ORDER BY occurred_at DESC,event_id DESC LIMIT ?
            """,(rs,i)->new PublicNotification(rs.getString("reference"),rs.getString("status"),rs.getString("channel"),
            rs.getObject("occurred_at",OffsetDateTime.class).toInstant()),ownerKey,limit);
    }
}
