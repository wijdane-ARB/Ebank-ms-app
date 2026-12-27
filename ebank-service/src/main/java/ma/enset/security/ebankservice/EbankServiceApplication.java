package ma.enset.security.ebankservice;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Date;
import ma.enset.security.ebankservice.entities.BankAccount;
import ma.enset.security.ebankservice.services.EbankService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.cloud.openfeign.EnableFeignClients;
import ma.enset.security.ebankservice.clients.CustomerProfileClient;

@SpringBootApplication
@EnableFeignClients(clients = CustomerProfileClient.class)
public class EbankServiceApplication {
    public static void main(String[] args) { SpringApplication.run(EbankServiceApplication.class,args); }
    @Bean CommandLineRunner demo(EbankService accounts, @Value("${ebank.demo-data:true}") boolean seed) {
        return args -> {
            if (!seed) return;
            for (long id = 1; id <= 2; id++) {
                accounts.seed(BankAccount.builder().id("DEMO-COURANT-" + id).customerId(id).type("CURRENT")
                    .balance(BigDecimal.valueOf(8750L * id)).createdAt(Date.from(Instant.parse("2026-11-01T00:00:00Z"))).build());
                accounts.seed(BankAccount.builder().id("DEMO-EPARGNE-" + id).customerId(id).type("SAVINGS")
                    .balance(BigDecimal.valueOf(14200L * id)).createdAt(Date.from(Instant.parse("2026-11-01T00:00:00Z"))).build());
            }
        };
    }
}
