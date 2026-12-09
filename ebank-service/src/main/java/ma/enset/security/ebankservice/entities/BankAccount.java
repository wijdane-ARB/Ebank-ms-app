package ma.enset.security.ebankservice.entities;

import jakarta.persistence.*;
import lombok.*;
import java.math.BigDecimal;
import java.util.Date;

@Entity
@AllArgsConstructor @NoArgsConstructor @Getter @Setter @Builder
public class BankAccount {
    @Id private String id;
    @Column(nullable=false) private Date createdAt;
    @Column(nullable=false, precision=19, scale=2) private BigDecimal balance;
    @Column(nullable=false) private String type;
    @Column(nullable=false) private Long customerId;
}
