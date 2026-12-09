package ma.enset.security.customerservice.entities;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;

@Entity
@Table(uniqueConstraints = @UniqueConstraint(columnNames = {"identity_issuer", "identity_subject"}))
@AllArgsConstructor @NoArgsConstructor @Getter @Setter @Builder
public class Customer {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable=false)
    private String name;
    @Column(nullable=false)
    private String email;
    @JsonIgnore @Column(name="identity_issuer")
    private String identityIssuer;
    @JsonIgnore @Column(name="identity_subject")
    private String identitySubject;
}
