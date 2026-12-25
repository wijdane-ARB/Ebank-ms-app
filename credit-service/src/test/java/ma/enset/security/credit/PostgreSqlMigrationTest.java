package ma.enset.security.credit;

import static ma.enset.security.credit.ApiData.*;
import static org.assertj.core.api.Assertions.*;
import java.math.BigDecimal;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Opt-in: only an explicitly named, disposable local PostgreSQL test database. */
@EnabledIfEnvironmentVariable(named="EBANK_MIGRATION_TEST_URL",
    matches="jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/ebank_migration_test")
@SpringBootTest(properties={
    "spring.flyway.enabled=true","spring.flyway.baseline-on-migrate=false",
    "spring.jpa.hibernate.ddl-auto=validate","eureka.client.enabled=false",
    "ebank.retention.enabled=false"})
class PostgreSqlMigrationTest {
    @DynamicPropertySource static void database(DynamicPropertyRegistry r) {
        r.add("spring.datasource.url",()->System.getenv("EBANK_MIGRATION_TEST_URL"));
        r.add("spring.datasource.username",()->System.getenv("EBANK_MIGRATION_TEST_USER"));
        r.add("spring.datasource.password",()->System.getenv("EBANK_MIGRATION_TEST_PASSWORD"));
    }
    @Autowired Flyway flyway;
    @Autowired CreditWorkflow workflow;
    @Autowired CreditOutboxRepository outbox;

    @Test void migrateAndValidateFreshSchema() {
        assertThat(flyway.info().current().getVersion().getVersion()).isEqualTo("3");
        assertThat(flyway.info().pending()).isEmpty();
        var owner=new Identity.Owner("migration-fixture",1L);
        var first=workflow.submitAngular(owner,new CreditInput(new BigDecimal("20.00"),6),"migration-test-intent");
        var repeat=workflow.submitAngular(owner,new CreditInput(new BigDecimal("20.00"),6),"migration-test-intent");
        assertThat(first.reference()).isEqualTo(repeat.reference());
        var result=workflow.decision(first.id(),"fixture-advisor",new DecisionInput(CreditStatus.ACCEPTED,"Fixture only"));
        assertThat(result.status()).isEqualTo(CreditStatus.ACCEPTED);
        assertThat(outbox.findAllByReferenceOrderByEventSequenceAsc(first.reference())).extracting(e->e.eventType)
            .containsExactly(CreditEventType.CREDIT_CREATED,CreditEventType.CREDIT_DECIDED);
        assertThat(workflow.one(owner.ownerKey(),first.reference()).status()).isEqualTo(CreditStatus.ACCEPTED);
        var dashboard=workflow.dashboard(null,null,0,10);
        assertThat(dashboard.stats().accepted()).isGreaterThanOrEqualTo(1);
        assertThat(dashboard.stats().averageProcessingSeconds()).isNotNull();
        assertThat(workflow.minePage(owner.ownerKey(),0,10).totalElements()).isEqualTo(1);

    }
}
