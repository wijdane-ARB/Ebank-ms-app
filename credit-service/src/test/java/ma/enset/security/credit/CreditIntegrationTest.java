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
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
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
    private static final String AI="ai-fixture-"+"z".repeat(32);
    private static final String HEADER="X-Ebank-Service-Key";
    @DynamicPropertySource static void configure(DynamicPropertyRegistry r) {
        r.add("ebank.bot-key",()->BOT);
        r.add("ebank.mcp-key",()->MCP);
        r.add("ebank.ai-telegram-key",()->AI);
    }
    static final Identity.Owner ALICE=new Identity.Owner("owner-alice",1L);
    static final Identity.Owner BOB=new Identity.Owner("owner-bob",2L);
    static final Instant START=Instant.parse("2026-10-12T10:00:00Z");
    static final CreditInput INPUT=new CreditInput(new BigDecimal("1200.00"),12);
    @Autowired CreditWorkflow workflow;
    @Autowired TelegramWorkflow telegram;
    @Autowired CreditRepository credits;
    @Autowired CreditOutboxRepository outbox;
    @Autowired org.springframework.transaction.support.TransactionTemplate tx;
    @Autowired Clock clock;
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
        outbox.deleteAll(); grants.deleteAll(); links.deleteAll(); credits.deleteAll();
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

    @Test void outboxCapturesBothChannelsAndFinalDecisionsWithoutReplayDuplicates() throws Exception {
        var angular=workflow.submitAngular(ALICE,INPUT,"outbox-angular-123");
        var created=outbox.findAllByReferenceOrderByEventSequenceAsc(angular.reference()).getFirst();
        assertThat(workflow.submitAngular(ALICE,INPUT,"outbox-angular-123").reference()).isEqualTo(angular.reference());
        assertThat(outbox.count()).isEqualTo(1);
        assertThat(outbox.findAllByReferenceOrderByEventSequenceAsc(angular.reference()).getFirst().eventId).isEqualTo(created.eventId);
        var receipt=beginLink(ALICE,425L);
        telegram.confirm(ALICE.ownerKey(),receipt.code());
        var grant=telegram.grant(new GrantInput(425L,INPUT.amount(),INPUT.durationMonths(),"outbox-telegram-123"));
        var other=telegram.useGrant(grant.grant());
        assertThat(telegram.useGrant(grant.grant()).reference()).isEqualTo(other.reference());
        assertThat(outbox.count()).isEqualTo(2);
        now.set(START.plusSeconds(60));
        workflow.decision(angular.id(),"fixture-advisor",new DecisionInput(CreditStatus.ACCEPTED,"fixture reason"));
        workflow.decision(other.id(),"fixture-advisor",new DecisionInput(CreditStatus.REJECTED,"fixture reason"));
        assertStatus(409,()->workflow.decision(angular.id(),"fixture-advisor",new DecisionInput(CreditStatus.REJECTED,"duplicate")));
        assertThat(outbox.count()).isEqualTo(4);
        for(var credit:List.of(angular,other)) {
            var events=outbox.findAllByReferenceOrderByEventSequenceAsc(credit.reference());
            assertThat(events).extracting(e->e.eventType).containsExactly(CreditEventType.CREDIT_CREATED,CreditEventType.CREDIT_DECIDED);
            assertThat(events).extracting(e->e.channel).containsOnly(credit.channel());
            assertThat(events).extracting(e->e.ownerKey).containsOnly(ALICE.ownerKey());
            assertThat(events).extracting(e->e.occurredAt).containsExactly(START,START.plusSeconds(60));
            assertThat(events.getFirst().status).isEqualTo(CreditStatus.PENDING);
            assertThat(events.getLast().status).isEqualTo(credit.channel()==SubmissionChannel.ANGULAR?CreditStatus.ACCEPTED:CreditStatus.REJECTED);
            assertThat(events).extracting(e->e.eventId).doesNotHaveDuplicates().allSatisfy(id->assertThat(UUID.fromString(id).toString()).isEqualTo(id));
            var body=new com.fasterxml.jackson.databind.ObjectMapper().valueToTree(events.getFirst().payload());
            var fields=new HashSet<String>(); body.fieldNames().forEachRemaining(fields::add);
            assertThat(fields).containsExactlyInAnyOrder("eventId","eventType","reference","ownerKey","channel","status","occurredAt");
        }
    }

    @Test void outboxRollsBackWithCreditAndDecision() {
        tx.executeWithoutResult(s->{
            workflow.submit(ALICE,INPUT,SubmissionChannel.ANGULAR,"outbox-rollback-123");
            s.setRollbackOnly();
        });
        assertThat(credits.count()).isZero();
        assertThat(outbox.count()).isZero();
        var credit=workflow.submitAngular(ALICE,INPUT,"outbox-rollback-decision");
        tx.executeWithoutResult(s->{
            workflow.decision(credit.id(),"fixture-advisor",new DecisionInput(CreditStatus.ACCEPTED,"fixture"));
            s.setRollbackOnly();
        });
        assertThat(outbox.count()).isEqualTo(1);
        assertThat(workflow.one(ALICE.ownerKey(),credit.reference()).status()).isEqualTo(CreditStatus.PENDING);
    }

    @Test void publisherRetriesStableIdAndDoesNotPublishDecisionBeforeCreationAcknowledged() {
        var first=workflow.submitAngular(ALICE,INPUT,"outbox-retry-123");
        workflow.decision(first.id(),"fixture-advisor",new DecisionInput(CreditStatus.ACCEPTED,"fixture"));
        var second=workflow.submitAngular(BOB,INPUT,"outbox-unrelated-123");
        List<CreditOutboxEvent.Payload> sends=new ArrayList<>();
        var publisher=new CreditOutboxPublisher(outbox,(key,payload)->{
            assertThat(key).isEqualTo(payload.reference());
            sends.add(payload);
            if(sends.size()==1) throw new java.io.IOException("fictional unavailable broker");
        },tx,clock);
        assertThat(publisher.publishNext()).isTrue();
        var failed=outbox.findAllByReferenceOrderByEventSequenceAsc(first.reference()).getFirst();
        assertThat(failed.publishedAt).isNull();
        assertThat(failed.attempts).isEqualTo(1);
        assertThat(publisher.publishNext()).isTrue(); // unrelated key not starved
        assertThat(sends.getLast().reference()).isEqualTo(second.reference());
        assertThat(publisher.publishNext()).isFalse(); // decision blocked by unavailable creation
        now.set(START.plusSeconds(3));
        assertThat(publisher.publishNext()).isTrue();
        assertThat(sends.getLast().eventId()).isEqualTo(failed.eventId);
        assertThat(sends.getLast()).isEqualTo(sends.getFirst());
        assertThat(publisher.publishNext()).isTrue();
        assertThat(sends.getLast().eventType()).isEqualTo("CREDIT_DECIDED");
        assertThat(publisher.publishNext()).isFalse();
        assertThat(outbox.findAll()).allSatisfy(e->assertThat(e.publishedAt).isNotNull());
    }

    @Test void legacyPendingCreditGetsCreationSnapshotBeforeNewDecision() {
        var legacy=workflow.submitAngular(ALICE,INPUT,"outbox-legacy-123");
        outbox.deleteAll(); // simulate existing credit created before V3
        now.set(START.plusSeconds(10));
        workflow.decision(legacy.id(),"fixture-advisor",new DecisionInput(CreditStatus.REJECTED,"fixture"));
        var events=outbox.findAllByReferenceOrderByEventSequenceAsc(legacy.reference());
        assertThat(events).extracting(e->e.status).containsExactly(CreditStatus.PENDING,CreditStatus.REJECTED);
        assertThat(events).extracting(e->e.occurredAt).containsExactly(START,START.plusSeconds(10));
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

    @Test void aiTelegramBindingIsMachineOnlyAndRevocationInvalidatesOldConversation() throws Exception {
        mvc.perform(get("/internal/ai/telegram/link/123")).andExpect(status().isUnauthorized());
        mvc.perform(get("/internal/ai/telegram/link/123").header(HEADER,BOT)).andExpect(status().isUnauthorized());
        mvc.perform(get("/internal/ai/telegram/link/123").header(HEADER,MCP)).andExpect(status().isUnauthorized());
        mvc.perform(get("/internal/ai/telegram/link/123").header(HEADER,AI)).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("UNLINKED"));
        var receipt=beginLink(ALICE,123L); telegram.confirm(ALICE.ownerKey(),receipt.code());
        var binding=telegram.aiBinding(123L).bindingId(); assertThat(binding).isNotBlank();
        var alice=workflow.submitAngular(ALICE,INPUT,"alice-existing-001");
        mvc.perform(get("/internal/ai/telegram/credits").header(HEADER,AI).param("telegramUserId","123").param("bindingId",binding))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].reference").value(alice.reference()));
        mvc.perform(get("/internal/ai/telegram/credits/"+alice.reference()).header(HEADER,AI).param("telegramUserId","123").param("bindingId",binding))
            .andExpect(status().isOk());
        String body="{\"telegramUserId\":123,\"amount\":\"250.20\",\"durationMonths\":6,\"intentId\":\"ai-intent-123456\",\"bindingId\":\""+binding+"\"}";
        mvc.perform(post("/internal/ai/telegram/grants").header(HEADER,BOT).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isUnauthorized());
        mvc.perform(post("/internal/telegram/link/redeem").header(HEADER,AI).contentType(MediaType.APPLICATION_JSON).content("{\"token\":\"invalid\",\"telegramUserId\":123}")).andExpect(status().isUnauthorized());
        String response=mvc.perform(post("/internal/ai/telegram/grants").header(HEADER,AI).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        var grant=new com.fasterxml.jackson.databind.ObjectMapper().readTree(response).get("grant").asText();
        assertThat(credits.count()).isEqualTo(1);  // grant creation is not a submission
        telegram.revoke(ALICE.ownerKey());var second=beginLink(BOB,123L);telegram.confirm(BOB.ownerKey(),second.code());
        var newBinding=telegram.aiBinding(123L).bindingId(); assertThat(newBinding).isNotEqualTo(binding);
        mvc.perform(get("/internal/ai/telegram/credits").header(HEADER,AI).param("telegramUserId","123").param("bindingId",binding)).andExpect(status().isForbidden());
        mvc.perform(post("/internal/ai/telegram/grants").header(HEADER,AI).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
        assertStatus(403,()->telegram.useGrant(grant));
        mvc.perform(get("/internal/ai/telegram/credits/"+alice.reference()).header(HEADER,AI).param("telegramUserId","123").param("bindingId",newBinding)).andExpect(status().isNotFound());
        String newBody=body.replace(binding,newBinding);
        String newResponse=mvc.perform(post("/internal/ai/telegram/grants").header(HEADER,AI).contentType(MediaType.APPLICATION_JSON).content(newBody)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        var newGrant=new com.fasterxml.jackson.databind.ObjectMapper().readTree(newResponse).get("grant").asText();
        var a=telegram.useGrant(newGrant);assertThat(a.customerId()).isEqualTo(BOB.customerId());
        assertThat(telegram.useGrant(newGrant).reference()).isEqualTo(a.reference());
        assertThat(credits.count()).isEqualTo(2);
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

    @Test void pagesAreBoundedStableAndOwnerScoped() throws Exception {
        var first=workflow.submitAngular(ALICE,INPUT,"page-order-001");
        var second=workflow.submitAngular(ALICE,INPUT,"page-order-002");
        var third=workflow.submitAngular(ALICE,INPUT,"page-order-003");
        workflow.submitAngular(BOB,INPUT,"different-owner-001");
        var a=workflow.minePage(ALICE.ownerKey(),0,2);
        var b=workflow.minePage(ALICE.ownerKey(),1,2);
        assertThat(a.items()).extracting(CreditView::id).containsExactly(third.id(),second.id());
        assertThat(b.items()).extracting(CreditView::id).containsExactly(first.id());
        assertThat(a.totalElements()).isEqualTo(3);
        assertThat(a.totalPages()).isEqualTo(2);
        assertThat(workflow.minePage(ALICE.ownerKey(),2,2).items()).isEmpty();
        assertThat(workflow.overview(BOB.ownerKey()).counts()).isEqualTo(new StatusCounts(1,0,0));
        assertThat(workflow.overview(BOB.ownerKey()).recent()).extracting(CreditView::customerId).containsExactly(2L);

        mvc.perform(get("/api/credits/page").with(as("alice","CLIENT")).param("size","1"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1))
            .andExpect(jsonPath("$.totalElements").value(3)).andExpect(jsonPath("$.totalPages").value(3));
        mvc.perform(get("/api/credits/page").with(as("alice","CLIENT")).param("size","101"))
            .andExpect(status().isBadRequest());
        mvc.perform(get("/api/credits/page").with(as("alice","CLIENT")).param("page","-1"))
            .andExpect(status().isBadRequest());
        mvc.perform(get("/api/credits/page").with(as("alice","CLIENT")).param("page","10001"))
            .andExpect(status().isBadRequest());
        mvc.perform(get("/api/credits/page").with(as("advisor","CONSEILLER")))
            .andExpect(status().isForbidden());
        mvc.perform(get("/api/credits/overview").with(as("alice","CLIENT")))
            .andExpect(status().isOk()).andExpect(jsonPath("$.counts.pending").value(3))
            .andExpect(jsonPath("$.recent.length()").value(3));
    }

    @Test void dashboardAggregatesTheWholeUtcPeriodNotOnlyTheCurrentPage() throws Exception {
        now.set(Instant.parse("2026-10-11T23:59:59.999Z"));
        workflow.submitAngular(BOB,INPUT,"outside-before");
        now.set(Instant.parse("2026-10-12T00:00:00Z"));
        var a=workflow.submitAngular(ALICE,INPUT,"inside-at-start");
        var link=beginLink(ALICE,42);
        telegram.confirm(ALICE.ownerKey(),link.code());
        var b=telegram.useGrant(telegram.grant(new GrantInput(42,INPUT.amount(),INPUT.durationMonths(),"intent-dashboard-01")).grant());
        now.set(Instant.parse("2026-10-12T00:00:00.123400Z"));
        workflow.decision(a.id(),"advisor",new DecisionInput(CreditStatus.ACCEPTED,"Complet"));
        now.set(Instant.parse("2026-10-12T00:00:00.321800Z"));
        workflow.decision(b.id(),"advisor",new DecisionInput(CreditStatus.REJECTED,"Incomplet"));
        now.set(Instant.parse("2026-10-12T23:59:59.999Z"));
        var c=workflow.submitAngular(BOB,INPUT,"inside-at-end");
        now.set(Instant.parse("2026-10-13T00:00:00Z"));
        workflow.submitAngular(ALICE,INPUT,"outside-after");
        LocalDate day=LocalDate.parse("2026-10-12");
        var dashboard=workflow.dashboard(day,day,0,1);
        assertThat(dashboard.stats()).isEqualTo(new Stats(1,1,1,0.222));
        assertThat(dashboard.channels()).isEqualTo(new ChannelCounts(2,1));
        assertThat(dashboard.records().totalElements()).isEqualTo(3);
        assertThat(dashboard.records().items()).extracting(CreditView::id).containsExactly(c.id());
        assertThat(workflow.dashboard(day,day,1,1).stats()).isEqualTo(dashboard.stats());
        assertThat(workflow.stats(day,day)).isEqualTo(dashboard.stats());
        assertThat(workflow.dashboard(day.plusDays(2),day.plusDays(2),0,1).stats()).isEqualTo(new Stats(0,0,0,null));
        mvc.perform(get("/api/advisor/dashboard").with(as("advisor","CONSEILLER"))
            .param("startDate",day.toString()).param("endDate",day.toString()).param("size","1"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.records.totalElements").value(3))
            .andExpect(jsonPath("$.records.items.length()").value(1))
            .andExpect(jsonPath("$.stats.rejected").value(1)).andExpect(jsonPath("$.channels.telegram").value(1));
        mvc.perform(get("/api/advisor/dashboard").with(as("advisor","CONSEILLER"))
            .param("startDate","10000-01-01")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/advisor/dashboard").with(as("alice","CLIENT"))).andExpect(status().isForbidden());
    }

    @Test void recentCustomerAndTelegramHistoryStayBoundedButTotalsCoverAll() {
        List<Long> expected=new ArrayList<>();
        for(int i=0;i<12;i++) {
            var row=workflow.submitAngular(ALICE,INPUT,"recent-owner-"+i);
            expected.addFirst(row.id());
        }
        assertThat(workflow.overview(ALICE.ownerKey()).counts()).isEqualTo(new StatusCounts(12,0,0));
        assertThat(workflow.overview(ALICE.ownerKey()).recent()).extracting(CreditView::id)
            .containsExactlyElementsOf(expected.subList(0,4));
        assertThat(workflow.recentMine(ALICE.ownerKey())).extracting(CreditView::id)
            .containsExactlyElementsOf(expected.subList(0,10));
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

    @Test void concurrentTelegramConfirmationsCannotClaimSameAccount() throws Exception {
        long sharedTelegramId=654321L;
        var alice=beginLink(ALICE,sharedTelegramId);
        var bob=beginLink(BOB,sharedTelegramId);
        try (var executor=Executors.newFixedThreadPool(2)) {
            var barrier=new CyclicBarrier(2);
            List<Callable<Integer>> attempts=List.of(
                ()->confirmTogether(barrier,"alice",alice.code()),
                ()->confirmTogether(barrier,"bob",bob.code()));
            List<Integer> statuses=new ArrayList<>();
            for(var future:executor.invokeAll(attempts,15,TimeUnit.SECONDS)) statuses.add(future.get());
            assertThat(statuses).containsExactlyInAnyOrder(200,409);
        }
        var winner=links.findByTelegramUserId(sharedTelegramId).orElseThrow();
        var loser=winner.ownerKey.equals(ALICE.ownerKey())?BOB:ALICE;
        assertThat(telegram.info(winner.ownerKey).status()).isEqualTo("LINKED");
        assertThat(telegram.info(loser.ownerKey()).telegramUserId()).isNull();
        assertThat(links.findAll().stream().filter(l->l.telegramUserId!=null).count()).isEqualTo(1);
        assertThat(credits.count()).isZero();
    }

    private int confirmTogether(CyclicBarrier barrier,String subject,String code) throws Exception {
        barrier.await(8,TimeUnit.SECONDS);
        return mvc.perform(post("/api/telegram/link/confirm").with(as(subject,"CLIENT"))
            .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\""+code+"\"}"))
            .andReturn().getResponse().getStatus();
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
