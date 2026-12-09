package ma.enset.security.customerservice;

import ma.enset.security.customerservice.service.CustomerService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

@SpringBootApplication
public class CustomerServiceApplication {
    public static void main(String[] args) { SpringApplication.run(CustomerServiceApplication.class, args); }
    @Bean CommandLineRunner demo(CustomerService service, @Value("${ebank.issuer}") String issuer,
                                 @Value("${ebank.demo-data:true}") boolean seed) {
        return args -> {
            if (!seed) return;
            service.seed(issuer, "f0b00000-0000-4000-8000-000000000001", "Amal Démo", "amal@example.invalid");
            service.seed(issuer, "f0b00000-0000-4000-8000-000000000002", "Samir Démo", "samir@example.invalid");
        };
    }
}
