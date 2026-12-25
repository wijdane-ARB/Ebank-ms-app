package ma.enset.security.dicoverysevice;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.netflix.eureka.server.EnableEurekaServer;

@SpringBootApplication
@EnableEurekaServer
public class DicoverySeviceApplication {

    public static void main(String[] args) {
        SpringApplication.run(DicoverySeviceApplication.class, args);
    }

}
