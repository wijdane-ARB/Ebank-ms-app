package ma.enset.security.customerservice.entities;

import jakarta.persistence.*;
import java.util.UUID;
import lombok.*;

/** Internal durable provisioning state. Never serialized to the API. */
@Entity
@Table(name="digital_access_operation", uniqueConstraints={
    @UniqueConstraint(name="uk_digital_customer",columnNames="customer_id"),
    @UniqueConstraint(name="uk_digital_username",columnNames="username"),
    @UniqueConstraint(name="uk_digital_email",columnNames="email"),
    @UniqueConstraint(name="uk_digital_request",columnNames="request_id")
})
@Getter @Setter @NoArgsConstructor
public class DigitalAccessOperation {
    public enum Status {PENDING,ACTIVE,FAILED}
    @Id private UUID id;
    @Column(name="customer_id",nullable=false) private Long customerId;
    @Column(name="request_id") private UUID requestId;
    @Column(nullable=false,length=64) private String username;
    @Column(nullable=false,length=254) private String email;
    @Column(nullable=false,length=120) private String customerName;
    @Column(length=128) private String linkedSubject;
    @Enumerated(EnumType.STRING) @Column(nullable=false,length=16)
    private Status status=Status.PENDING;
}
