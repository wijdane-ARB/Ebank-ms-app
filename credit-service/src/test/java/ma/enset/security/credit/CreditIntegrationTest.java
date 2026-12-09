package ma.enset.security.credit;

import static ma.enset.security.credit.ApiData.*;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.IntStream;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(properties={
    "spring.datasource.url=jdbc:h2:mem:credit-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa","spring.datasource.password=","spring.jpa.hibernate.ddl-auto=create-drop",
    "eureka.client.enabled=false","ebank.telegram-bot-username=demo_credit_bot"})
@AutoConfigureMockMvc
class CreditIntegrationTest {
    private static final String BOT="bot-fixture-"+"x".repeat(32);
    private static final String MCP="mcp-fixture-"+"y".repeat(32);
    private static final String HEADER="X-Ebank-Service-Key";
    @DynamicPropertySource static void configure(DynamicPropertyRegistry r) {
        r.add("ebank.bot-key",()->BOT);
        r.add("ebank.mcp-key",()->MCP);
    }
    static final Identity.Owner ALICE=new Identity.Owner("owner-alice",1L);
    static final Identity.Owner BOB=new Identity.Owner("owner-bob",2L);
    static final Instant START=Instant.parse("2026-10-12T10:00:00Z");
    static final CreditInput INPUT=new CreditInput(new BigDecimal("1200.00"),12);
    @Autowired CreditWorkflow workflow;
    @Autowired TelegramWorkflow telegram;
    @Autowired CreditRepository credits;
    @Autowired GrantRepository grants;
    @Autowired LinkRepository links;
    @Autowired MockMvc mvc;
    @Autowired AtomicReference<Instant> now;

    @TestConfiguration
    static class Fixtures {
        @Bean AtomicReference<Instant> now() { return new AtomicReference<>(START); }
        @Bean @Primary Clock testClock(AtomicReference<Instant> current) {
            return new Clock() {
                @Override public ZoneId getZone() { return ZoneOffset.UTC; }
                @Override public Clock withZone(ZoneId zone) { if (!ZoneOffset.UTC.equals(zone)) throw new IllegalArgumentException("Tests UTC only"); return this; }
                @Override public Instant instant() { return current.get(); }
            };
        }
        @Bean @Primary Identity testIdentity() {
            return new Identity("http://127.0.0.1:1") {
                @Override Owner owner(Jwt jwt) { return jwt.getSubject().equals("alice")?ALICE:BOB; }
            };
        }
    }

    @BeforeEach void clean() {
        grants.deleteAll(); links.deleteAll(); credits.deleteAll();
        now.set(START);
    }
    static RequestPostProcessor as(String sub,String role) {
        return jwt().jwt(j->j.subject(sub).issuer("http://test.local/realms/ebank-realm"))
                    .authorities(new SimpleGrantedAuthority("ROLE_"+role));
    }
    static String token(LinkIssued link) { return link.deepLink().split("start=")[1]; }
    private Redeemed beginLink(Identity.Owner owner,long telegramId) {
        return telegram.redeem(new RedeemInput(token(telegram.start(owner)),telegramId));
    }

    @Test void customerOwnershipRoleValidationAndRequestIdempotency() throws Exception {
        String draft="{\"amount\":250.00,\"durationMonths\":12,\"customerId\":2}";
        String body=mvc.perform(post("/api/credits").with(as("alice","CLIENT")).header("Idempotency-Key","alice-idem-0001")
            .contentType(MediaType.APPLICATION_JSON).content(draft))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("PENDING"))
            .andExpect(jsonPath("$.channel").value("ANGULAR")).andExpect(jsonPath("$.customerId").value(1)).andReturn().getResponse().getContentAsString();
        mvc.perform(post("/api/credits").with(as("alice","CLIENT")).header("Idempotency-Key","alice-idem-0001")
            .contentType(MediaType.APPLICATION_JSON).content(draft)).andExpect(status().isCreated());
        assertThat(credits.count()).isEqualTo(1);
        mvc.perform(post("/api/credits").with(as("alice","CLIENT")).header("Idempotency-Key","alice-idem-0001")
            .contentType(MediaType.APPLICATION_JSON).content(draft.replace("250","300"))).andExpect(status().isConflict());
        String ref=new com.fasterxml.jackson.databind.ObjectMapper().readTree(body).get("reference").asText();
        mvc.perform(get("/api/credits/"+ref).with(as("bob","CLIENT"))).andExpect(status().isNotFound());
        mvc.perform(get("/api/credits").with(as("bob","CLIENT"))).andExpect(status().isOk()).andExpect(content().json("[]"));
        mvc.perform(get("/api/credits")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/credits").with(as("advisor","CONSEILLER"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/advisor/stats").with(as("alice","CLIENT"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/advisor/stats").with(as("admin","ADMIN"))).andExpect(status().isForbidden());
    }

    @Test void rejectsInvalidMonetaryAndTemporalInputs() throws Exception {
        for (String body:List.of("{\"amount\":0,\"durationMonths\":2}",
                                "{\"amount\":12,\"durationMonths\":0}",
                                "{\"amount\":1.005,\"durationMonths\":2}",
                                "{\"amount\":100,\"durationMonths\":1.5}")) {
            mvc.perform(post("/api/credits").with(as("alice","CLIENT")).header("Idempotency-Key","bad-input-0001")
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/advisor/stats").with(as("advisor","CONSEILLER"))
            .param("startDate","2026-10-13").param("endDate","2026-10-12")).andExpect(status().isBadRequest());
        assertThat(credits.count()).isZero();
    }

    @Test void confirmationCodeAndGrantAreSingleUseAndShareTheSameHistory() throws Exception {
        LinkIssued issued=telegram.start(ALICE);
        String deepToken=token(issued);
        assertThat(telegram.info(ALICE.ownerKey()).status()).isEqualTo("PENDING");
        var receipt=telegram.redeem(new RedeemInput(deepToken,123L));
        assertStatus(410,()->telegram.redeem(new RedeemInput(deepToken,999L)));
        assertStatus(410,()->telegram.confirm(BOB.ownerKey(),receipt.code()));
        assertThat(telegram.confirm(ALICE.ownerKey(),receipt.code()).telegramUserId()).isEqualTo(123L);
        assertStatus(410,()->telegram.confirm(ALICE.ownerKey(),receipt.code()));

        workflow.submitAngular(ALICE,INPUT,"alice-browser-123");
        String body="{\"telegramUserId\":123,\"amount\":\"250.20\",\"durationMonths\":6,\"intentId\":\"telegram-intent-123\"}";
        mvc.perform(post("/internal/telegram/grants").header(HEADER,MCP).contentType(MediaType.APPLICATION_JSON)
            .content(body)).andExpect(status().isUnauthorized());
        assertThat(credits.count()).isEqualTo(1);
        String response=mvc.perform(post("/internal/telegram/grants").header(HEADER,BOT)
            .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString();
        String grant=new com.fasterxml.jackson.databind.ObjectMapper().readTree(response).get("grant").asText();
        assertThat(credits.count()).isEqualTo(1);
        String mcpInput="{\"grant\":\""+grant+"\"}";
        mvc.perform(post("/internal/mcp/credits").header(HEADER,BOT).contentType(MediaType.APPLICATION_JSON)
            .content(mcpInput)).andExpect(status().isUnauthorized());
        mvc.perform(post("/internal/mcp/credits").header(HEADER,MCP).contentType(MediaType.APPLICATION_JSON)
            .content(mcpInput)).andExpect(status().isOk()).andExpect(jsonPath("$.channel").value("TELEGRAM"));
        assertThat(telegram.useGrant(grant).amount()).isEqualByComparingTo("250.20");
        assertThat(workflow.mine(ALICE.ownerKey())).extracting(CreditView::channel)
            .containsExactlyInAnyOrder(SubmissionChannel.ANGULAR,SubmissionChannel.TELEGRAM);
        assertThat(workflow.mine(BOB.ownerKey())).isEmpty();
        telegram.revoke(ALICE.ownerKey());
        assertStatus(403,()->telegram.useGrant(grant));
    }

    @Test void wrongLinkCodesAreLimitedAndExpiredGrantsDoNotWrite() {
        var initial=beginLink(ALICE,42);
        String wrong=initial.code().equals("00000000")?"00000001":"00000000";
        for(int i=0;i<5;i++) assertStatus(400,()->telegram.confirm(ALICE.ownerKey(),wrong));
        assertStatus(410,()->telegram.confirm(ALICE.ownerKey(),initial.code()));
        var receipt=beginLink(ALICE,42);
        telegram.confirm(ALICE.ownerKey(),receipt.code());
        var issue=telegram.grant(new GrantInput(42,INPUT.amount(),INPUT.durationMonths(),"intent-expire-123"));
        now.set(START.plus(Duration.ofMinutes(6)));
        assertStatus(410,()->telegram.useGrant(issue.grant()));
        assertThat(credits.count()).isZero();
    }

    @Test void decisionReasonFinalityStatisticsAndInclusiveDateFilters() throws Exception {
        var a=workflow.submitAngular(ALICE,INPUT,"test-decision-01");
        var link=beginLink(ALICE,42);
        telegram.confirm(ALICE.ownerKey(),link.code());
        var b=telegram.useGrant(telegram.grant(new GrantInput(42,INPUT.amount(),INPUT.durationMonths(),"intent-reject-123")).grant());
        now.set(START.plusSeconds(120));
        mvc.perform(post("/api/advisor/credits/"+a.id()+"/decision").with(as("advisor","CONSEILLER"))
            .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"ACCEPTED\",\"reason\":\" \"}"))
            .andExpect(status().isBadRequest());
        mvc.perform(post("/api/advisor/credits/"+a.id()+"/decision").with(as("advisor","CONSEILLER"))
            .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"ACCEPTED\",\"reason\":\"Dossier complet\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.decisionReason").value("Dossier complet"));
        assertStatus(409,()->workflow.decision(a.id(),"advisor",new DecisionInput(CreditStatus.REJECTED,"seconde décision")));
        now.set(START.plusSeconds(360));
        workflow.decision(b.id(),"advisor",new DecisionInput(CreditStatus.REJECTED,"Information manquante"));
        now.set(START.plus(Duration.ofDays(1)));
        workflow.submitAngular(BOB,INPUT,"test-decision-03");
        assertThat(workflow.stats(LocalDate.parse("2026-10-12"),LocalDate.parse("2026-10-12")))
            .isEqualTo(new Stats(0,1,1,240.0));
        assertThat(workflow.stats(null,null)).isEqualTo(new Stats(1,1,1,240.0));
        assertThat(workflow.stats(LocalDate.parse("2026-10-13"),null)).isEqualTo(new Stats(1,0,0,null));
        assertThat(workflow.one(ALICE.ownerKey(),a.reference()).decisionReason()).isEqualTo("Dossier complet");
    }

    @Test void concurrentSubmissionsAndDecisionsAreSerialized() throws Exception {
        try (var executor=Executors.newFixedThreadPool(4)) {
            var b=new CyclicBarrier(4);
            List<Callable<String>> submissions=IntStream.range(0,4).<Callable<String>>mapToObj(i->()-> {
                b.await(8,TimeUnit.SECONDS); return workflow.submitAngular(ALICE,INPUT,"test-concurrent").reference();
            }).toList();
            List<String> refs=new ArrayList<>();
            for(var x:executor.invokeAll(submissions)) refs.add(x.get());
            assertThat(new HashSet<>(refs)).hasSize(1);
            var current=workflow.one(ALICE.ownerKey(),refs.getFirst());
            var d=new CyclicBarrier(2);
            List<Callable<Integer>> decisions=List.of(
                ()->decideTogether(d,current.id(),CreditStatus.ACCEPTED),
                ()->decideTogether(d,current.id(),CreditStatus.REJECTED));
            List<Integer> statuses=new ArrayList<>();
            for(var x:executor.invokeAll(decisions)) statuses.add(x.get());
            assertThat(statuses).containsExactlyInAnyOrder(200,409);
            assertThat(workflow.one(ALICE.ownerKey(),refs.getFirst()).decidedAt()).isNotNull();
        }
    }

    private int decideTogether(CyclicBarrier barrier,long id,CreditStatus outcome) throws Exception {
        barrier.await(8,TimeUnit.SECONDS);
        try { workflow.decision(id,"advisor",new DecisionInput(outcome,"Motif")); return 200; }
        catch(ResponseStatusException conflict) { return conflict.getStatusCode().value(); }
    }
    private static void assertStatus(int expected,org.assertj.core.api.ThrowableAssert.ThrowingCallable call) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ResponseStatusException.class,e->
            assertThat(e.getStatusCode().value()).isEqualTo(expected));
    }
}
