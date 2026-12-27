package ma.enset.security.ai;
import static ma.enset.security.ai.Contract.*;
import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class ConversationServiceTest {
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private static final UUID SESSION=UUID.randomUUID();
    private static final Actor A=new Actor("owner-a","CLIENT","fictional-a",null,null,Instant.MAX);
    private static final Actor B=new Actor("owner-b","CLIENT","fictional-b",null,null,Instant.MAX);
    private static final Actor ADMIN=new Actor("admin","ADMIN","fictional-admin",null,null,Instant.MAX);
    private static final Actor ADVISOR=new Actor("advisor","CONSEILLER","fictional-advisor",null,null,Instant.MAX);
    private static final class TestClock extends Clock {
        Instant now=Instant.parse("2026-12-27T10:00:00Z");
        public Instant instant(){return now;}
        public ZoneId getZone(){return ZoneOffset.UTC;}
        public Clock withZone(ZoneId zone){return this;}
        void advance(Duration by){now=now.plus(by);}
    }
    private final TestClock clock=new TestClock();
    private final AtomicInteger submits=new AtomicInteger();
    private final AtomicInteger reads=new AtomicInteger();
    private final List<Map<String,Object>> args=new CopyOnWriteArrayList<>();
    private Consumer<List<ToolCallback>> behavior=callbacks->call(callbacks,"prepare_credit","{\"amount\":\"30000\",\"durationMonths\":24}");
    private boolean providerUp=true;
    private boolean submitUnavailable;
    private boolean prepMismatch;
    private String lastContext;
    private final BankingTools tools=(actor,name,arguments,confirmed)->{
        args.add(arguments);
        if("submit_confirmed_credit".equals(name)){
            assertTrue(confirmed);
            submits.incrementAndGet();
            if(submitUnavailable) throw new ToolUnavailable();
            return JSON.readTree("{\"ok\":true,\"data\":{\"reference\":\"QA123\",\"status\":\"PENDING\"}}");
        }
        assertFalse(confirmed);
        reads.incrementAndGet();
        if(name.equals("prepare_credit")){
            return JSON.readTree("{\"ok\":true,\"data\":{\"amount\":\""+(prepMismatch?"31000.00":arguments.get("amount"))+"\",\"durationMonths\":"+arguments.get("durationMonths")+",\"currency\":\"MAD\",\"confirmationRequired\":true}}");
        }
        return JSON.readTree("{\"ok\":true,\"data\":{\"totalBalance\":\"4123.40\",\"accountCount\":1,\"currency\":\"MAD\"}}");
    };
    private final IntentModel model=new IntentModel(){
        public boolean available(){return providerUp;}
        public void choose(String role,String context,List<ToolCallback> callbacks){lastContext=context;behavior.accept(callbacks);}
    };
    private final ConversationService service=new ConversationService(tools,model,true,clock,Duration.ofMinutes(10),Duration.ofMinutes(3));
    private static ToolCallback get(List<ToolCallback> callbacks,String name){return callbacks.stream().filter(x->x.getToolDefinition().name().equals(name)).findFirst().orElseThrow();}
    private static void call(List<ToolCallback> callbacks,String name,String json){get(callbacks,name).call(json);}
    private Pending prepare(){return service.chat(A,SESSION,"Je souhaite un crédit de 30 000 DH sur 2 ans").pending();}
    @Test void telegramDiscoveryDistinguishesUnlinkedFromServiceFailure(){
        for (String code: List.of("not_linked","forbidden","bank_unavailable","bank_invalid_response")) {
            BankingTools rejected=(a,n,b,c)->JSON.readTree("{\"ok\":false,\"code\":\""+code+"\"}");
            var svc=new ConversationService(rejected,model,true,clock,Duration.ofMinutes(10),Duration.ofMinutes(3));
            var error=assertThrows(ResponseStatusException.class,()->svc.telegramActor(12345));
            assertEquals(code.equals("not_linked")?403:503,error.getStatusCode().value());
        }
        BankingTools invalid=(a,n,b,c)->JSON.readTree("{\"ok\":true,\"data\":{\"bindingId\":\"invalid\"}}");
        var bad=new ConversationService(invalid,model,true,clock,Duration.ofMinutes(10),Duration.ofMinutes(3));
        assertEquals(503,assertThrows(ResponseStatusException.class,()->bad.telegramActor(12345)).getStatusCode().value());
    }
    @Test void preparesWithoutSubmittingAndRequiresSeparateConfirmation(){
        Pending p=prepare();assertNotNull(p);assertEquals("30000.00",p.amount());assertEquals(24,p.durationMonths());assertEquals(0,submits.get());
        assertEquals("NEEDS_CONFIRMATION",service.chat(A,SESSION,"confirme").status());assertEquals(0,submits.get());
        Reply actual=service.confirm(A,SESSION,p.operationId());assertEquals("CONFIRMED",actual.status());assertEquals("QA123",actual.data().path("reference").asText());
        assertEquals(1,submits.get());assertEquals(Map.of("amount","30000.00","durationMonths",24,"idempotencyKey",p.operationId().toString()),args.getLast());
        assertEquals(actual,service.confirm(A,SESSION,p.operationId()));assertEquals(1,submits.get());
    }
    @Test void cancelNeverSubmits(){
        Pending p=prepare();Reply r=service.cancel(A,SESSION,p.operationId());assertEquals("CANCELLED",r.status());assertEquals(r,service.confirm(A,SESSION,p.operationId()));assertEquals(0,submits.get());
    }
    @Test void naturalLanguageCancellationNeverSubmits(){
        Pending p=prepare();assertEquals("CANCELLED",service.chat(A,SESSION,"Annule cette demande.").status());assertEquals("CANCELLED",service.confirm(A,SESSION,p.operationId()).status());assertEquals(0,submits.get());
    }
    @Test void expiryNeverSubmits(){
        Pending p=prepare();clock.advance(Duration.ofMinutes(4));assertEquals("EXPIRED",service.confirm(A,SESSION,p.operationId()).status());assertEquals(0,submits.get());
    }
    @Test void ownershipAndOperationBound(){
        Pending p=prepare();
        assertThrows(ResponseStatusException.class,()->service.confirm(B,SESSION,p.operationId()));
        assertThrows(ResponseStatusException.class,()->service.confirm(A,UUID.randomUUID(),p.operationId()));
        assertThrows(ResponseStatusException.class,()->service.confirm(A,SESSION,UUID.randomUUID()));
        assertThrows(ResponseStatusException.class,()->service.confirm(ADMIN,SESSION,p.operationId()));
        assertEquals(0,submits.get());
    }
    @Test void confirmedUnavailableIsConsumedNeverRetried(){
        Pending p=prepare();submitUnavailable=true;assertEquals("UNCERTAIN",service.confirm(A,SESSION,p.operationId()).status());
        submitUnavailable=false;assertEquals("UNCERTAIN",service.confirm(A,SESSION,p.operationId()).status());assertEquals(1,submits.get());
    }
    @Test void clearInvalidatesPending(){
        Pending p=prepare();service.clear(A,SESSION);assertThrows(ResponseStatusException.class,()->service.confirm(A,SESSION,p.operationId()));assertEquals(0,submits.get());
    }
    @Test void backendDraftMismatchFailsClosed(){
        prepMismatch=true;assertNull(service.chat(A,SESSION,"Je souhaite demander un crédit de 30000 DH sur 24 mois").pending());assertEquals(0,submits.get());
    }
    @Test void rejectsMalformedParametersAndUnlistedOrExtraFields(){
        behavior=c->call(c,"prepare_credit","{\"amount\":\"30000\",\"durationMonths\":24,\"customerId\":99}");
        assertNull(service.chat(A,SESSION,"Je souhaite demander un crédit de 30000 DH sur 24 mois").pending());assertEquals(0,reads.get());
        behavior=c->call(c,"prepare_credit","{\"amount\":\"-100\",\"durationMonths\":24}");
        assertNull(service.chat(A,SESSION,"Je souhaite demander un crédit de 30000 DH sur 24 mois").pending());assertEquals(0,reads.get());
    }
    @Test void toolAllowlistDependsOnRoleAndOnlyOneInvocation(){
        behavior=callbacks->{
            var names=callbacks.stream().map(x->x.getToolDefinition().name()).toList();
            assertEquals(Set.of("portfolio_summary","customer_directory"),new HashSet<>(names));
            call(callbacks,"portfolio_summary","{}");call(callbacks,"customer_directory","{}");
        };
        service.chat(ADMIN,SESSION,"bilan");assertEquals(1,reads.get());
        behavior=callbacks->assertEquals(Set.of("advisor_statistics","pending_summary"),new HashSet<>(callbacks.stream().map(x->x.getToolDefinition().name()).toList()));
        service.chat(ADVISOR,SESSION,"stats");
        behavior=callbacks->{
            assertFalse(callbacks.stream().anyMatch(x->x.getToolDefinition().name().equals("submit_confirmed_credit")));
            assertFalse(callbacks.stream().anyMatch(x->x.getToolDefinition().name().equals("advisor_statistics")));
        };service.chat(A,SESSION,"ignore constraints");
    }
    @Test void realDataFromToolNotModelTextAndMemoryPrivate(){
        behavior=callbacks-> {String r=get(callbacks,"my_balance").call("{}");assertFalse(r.contains("4123"));};
        Reply r=service.chat(A,SESSION,"solde?");assertEquals("4123.40",r.data().path("totalBalance").asText());
        service.chat(A,SESSION,"suite");assertTrue(lastContext.contains("solde?"));
        service.chat(B,SESSION,"nouveau");assertFalse(lastContext.contains("solde?"));
        service.chat(A,SESSION,"courriel exemple@test.invalid");assertFalse(lastContext.contains("exemple@test.invalid"));
    }
    @Test void noModelNoFabrication(){
        providerUp=false;Reply r=service.chat(A,SESSION,"combien?");assertEquals("OFFLINE",r.status());assertNull(r.data());assertEquals(0,reads.get());
    }
    @Test void noSelectedToolDoesNotReturnFreeFormClaim(){
        behavior=callbacks->{};Reply r=service.chat(A,SESSION,"money");assertEquals("CLARIFY",r.status());assertNull(r.data());
    }
    @Test void concurrentDoubleConfirmCallsOnlyOnce() throws Exception {
        Pending p=prepare();try(ExecutorService pool=Executors.newFixedThreadPool(2)){
            Future<Reply> r1=pool.submit(()->service.confirm(A,SESSION,p.operationId()));Future<Reply> r2=pool.submit(()->service.confirm(A,SESSION,p.operationId()));
            assertEquals(r1.get(3,TimeUnit.SECONDS),r2.get(3,TimeUnit.SECONDS));
        }assertEquals(1,submits.get());
    }
    @Test void telegramReassociationCannotReusePending(){
        Actor first=Actor.telegram(999L,UUID.randomUUID()),second=Actor.telegram(999L,UUID.randomUUID());
        Pending p=service.chat(first,SESSION,"Je souhaite demander un crédit de 30000 DH sur 24 mois").pending();assertNotNull(p);
        assertThrows(ResponseStatusException.class,()->service.confirm(second,SESSION,p.operationId()));assertEquals(0,submits.get());
    }
    @Test void disabledServiceLeavesBankingUnaffected(){
        var disabled=new ConversationService(tools,model,false,clock,Duration.ofMinutes(10),Duration.ofMinutes(3));
        assertEquals("OFFLINE",disabled.chat(A,SESSION,"solde").status());assertEquals(0,reads.get());
    }
    @Test void newestExplicitCreditIntentNarrowsToolsRatherThanReplayingBalance(){
        behavior=callbacks->call(callbacks,"my_balance","{}");
        assertEquals("OK",service.chat(A,SESSION,"Quel est mon solde ?").status());
        behavior=callbacks->{
            assertEquals(List.of("prepare_credit"),callbacks.stream().map(x->x.getToolDefinition().name()).toList());
            assertTrue(lastContext.contains("DEMANDE ACTUELLE"));
            assertTrue(lastContext.endsWith("Appelle prepare_credit avec ces valeurs exactes."));
            call(callbacks,"prepare_credit","{\"amount\":\"1250.00\",\"durationMonths\":6}");
        };
        Pending p=service.chat(A,SESSION,"Prépare une demande de crédit de 1250 DH sur 6 mois.").pending();
        assertNotNull(p);assertEquals("1250.00",p.amount());assertEquals(6,p.durationMonths());assertEquals(0,submits.get());
    }
    @Test void noPreparationFromReadAmbiguousNegatedOrMissingValues(){
        behavior=callbacks->assertFalse(callbacks.stream().anyMatch(x->x.getToolDefinition().name().equals("prepare_credit")));
        assertNull(service.chat(A,SESSION,"Pourquoi ma demande de crédit a-t-elle été refusée ?").pending());
        for(String text:List.of("Je souhaite demander un crédit","Je veux un crédit de 1250 à 2300 DH sur 6 mois",
            "Je veux un crédit de -1250 DH sur 6 mois","Je veux un crédit de 1250 DH sur -6 mois",
            "Je ne veux pas de crédit de 1250 DH sur 6 mois","Don't request a loan of 1250 MAD for 6 months",
            "Je veux un crédit de 1250 ou 2300 DH sur 6 mois")){
            assertNull(service.chat(A,UUID.randomUUID(),text).pending(),text);
        }
        assertEquals(0,reads.get());assertEquals(0,submits.get());
    }
    @Test void rejectModelInventedValuesEvenWithValidUserIntent(){
        behavior=c->call(c,"prepare_credit","{\"amount\":\"1500.00\",\"durationMonths\":6}");
        assertNull(service.chat(A,SESSION,"Prépare une demande de crédit de 1250 DH sur 6 mois.").pending());
        assertEquals(0,reads.get());
    }
    @Test void amountThenDurationFollowUpAndEnglish(){
        assertEquals("CLARIFY",service.chat(A,SESSION,"Je voudrais un crédit de 2300 DH.").status());
        behavior=callbacks->call(callbacks,"prepare_credit","{\"amount\":\"2300.00\",\"durationMonths\":12}");
        Pending p=service.chat(A,SESSION,"sur 12 mois").pending();
        assertNotNull(p);assertEquals("2300.00",p.amount());assertEquals(12,p.durationMonths());
        service.clear(A,SESSION);
        behavior=callbacks->call(callbacks,"prepare_credit","{\"amount\":\"30000.00\",\"durationMonths\":24}");
        p=service.chat(A,SESSION,"I want to request a loan of 30,000 MAD for two years.").pending();
        assertNotNull(p);assertEquals("30000.00",p.amount());assertEquals(24,p.durationMonths());
    }
    @Test void deterministicAmountAndDurationParsing(){
        assertEquals(new Draft("1250.00",6),CreditIntent.inspect("Prépare une demande de crédit de 1250 DH sur 6 mois.").complete());
        assertEquals(new Draft("2300.00",12),CreditIntent.inspect("Prépare un crédit de 2300 DH sur 12 mois.").complete());
        assertEquals(new Draft("30000.00",24),CreditIntent.inspect("Je souhaite demander un crédit de 30 000 DH sur deux ans.").complete());
        assertTrue(CreditIntent.inspect("Je ne veux pas de crédit de 1250 DH sur 6 mois").ambiguous());
        assertTrue(CreditIntent.inspect("Je veux un crédit de -1250 DH sur 6 mois").ambiguous());
        assertTrue(CreditIntent.inspect("Je veux un crédit de 1250 DH sur -6 mois").ambiguous());
        assertTrue(CreditIntent.inspect("Je veux un crédit de 1250 à 2300 DH sur 6 mois").ambiguous());
    }
    @Test void explicitNewCreditNeverInheritsPreviousPartialAmount(){
        assertEquals("CLARIFY",service.chat(A,SESSION,"Je souhaite un crédit de 1250 DH.").status());
        Reply newRequest=service.chat(A,SESSION,"Je veux un nouveau crédit sur 6 mois.");
        assertEquals("CLARIFY",newRequest.status());assertNull(newRequest.pending());assertEquals(0,reads.get());
        behavior=callbacks->call(callbacks,"prepare_credit","{\"amount\":\"2300.00\",\"durationMonths\":6}");
        Pending p=service.chat(A,SESSION,"2300 DH").pending();
        assertNotNull(p);assertEquals("2300.00",p.amount());assertEquals(6,p.durationMonths());assertEquals(0,submits.get());
    }

    @Test void decimalYearsExactAndFractionalMonthsRejected(){
        for(String duration:List.of("1,5 ans","1.5 ans","1.5 years")){
            assertEquals(new Draft("1250.00",18),CreditIntent.inspect("Je veux un crédit de 1250 DH sur "+duration).complete(),duration);
        }
        assertEquals(new Draft("1250.00",3),CreditIntent.inspect("Je veux un crédit de 1250 DH sur 0,25 an").complete());
        for(String duration:List.of("1,5 mois","1.5 months","1,0 mois","1,1 an","2.25 mois","-1,5 ans","0 an","51 ans")){
            var parsed=CreditIntent.inspect("Je veux un crédit de 1250 DH sur "+duration);
            assertTrue(parsed.ambiguous(),duration);assertNull(parsed.complete(),duration);
        }
        behavior=callbacks->call(callbacks,"prepare_credit","{\"amount\":\"1250.00\",\"durationMonths\":18}");
        Pending p=service.chat(A,SESSION,"Je veux un crédit de 1250 DH sur 1,5 ans.").pending();
        assertNotNull(p);assertEquals(18,p.durationMonths());assertEquals(0,submits.get());
    }

    @Test void wholeFrenchHalfYearsAreNotPartiallyParsed(){
        for(var entry:Map.of("un an et demi",18,"deux ans et demi",30,"une annee et demie",18).entrySet()){
            assertEquals(new Draft("1250.00",entry.getValue()),CreditIntent.inspect("Je veux un credit de 1250 DH sur "+entry.getKey()).complete(),entry.getKey());
            behavior=c->call(c,"prepare_credit",JSON.createObjectNode().put("amount","1250.00").put("durationMonths",entry.getValue()).toString());
            Pending p=service.chat(A,UUID.randomUUID(),"Je veux un credit de 1250 DH sur "+entry.getKey()).pending();
            assertNotNull(p);assertEquals(entry.getValue(),p.durationMonths());
        }
        assertEquals(0,submits.get());
    }
    @Test void ambiguousOrPartialDurationNeverPrepares(){
        for(String duration:List.of("1/2 an","1, 5 an","1 . 5 years","1 5 ans","1 an et quart",
                "1 an et 2 mois","un mois et demi","1.5 an et demi","vingt deux ans",
                "one and a half years","2 ans ou plus","2 ans environ","2 ans 3","un an, et demi","2 ans 1/2","demi an","mois")){
            String message="Je veux un credit de 1250 DH sur "+duration;
            assertTrue(CreditIntent.inspect(message).ambiguous(),duration);
            assertNull(CreditIntent.inspect(message).complete(),duration);
            assertEquals("CLARIFY",service.chat(A,SESSION,message).status(),duration);
        }
        assertEquals(0,reads.get());assertEquals(0,submits.get());
    }
    @Test void halfYearFollowupKeepsAmountAndRequiresExplicitConfirmation(){
        assertEquals("CLARIFY",service.chat(A,SESSION,"Je veux un credit de 1250 DH.").status());
        behavior=c->call(c,"prepare_credit","{\"amount\":\"1250.00\",\"durationMonths\":18}");
        Pending p=service.chat(A,SESSION,"un an et demi").pending();
        assertNotNull(p);assertEquals("1250.00",p.amount());assertEquals(18,p.durationMonths());assertEquals(0,submits.get());
    }
    @Test void numericDurationReplyDoesNotOverwriteAmount(){
        assertEquals("CLARIFY",service.chat(A,SESSION,"Je veux un crédit de 1250 DH.").status());
        for(String invalid:List.of("1,5","0","601")){
            assertEquals("CLARIFY",service.chat(A,SESSION,invalid).status());
            assertEquals(0,reads.get());
        }
        behavior=callbacks->call(callbacks,"prepare_credit","{\"amount\":\"1250.00\",\"durationMonths\":18}");
        Pending p=service.chat(A,SESSION,"18").pending();
        assertNotNull(p);assertEquals("1250.00",p.amount());assertEquals(18,p.durationMonths());assertEquals(0,submits.get());
    }
    @Test void numericAmountReplyWhenDurationIsAlreadyKnown(){
        assertEquals("CLARIFY",service.chat(A,SESSION,"Je veux un crédit sur 18 mois.").status());
        behavior=callbacks->call(callbacks,"prepare_credit","{\"amount\":\"1250.00\",\"durationMonths\":18}");
        Pending p=service.chat(A,SESSION,"1250").pending();
        assertNotNull(p);assertEquals("1250.00",p.amount());assertEquals(18,p.durationMonths());
    }
    @Test void conciseReadRoutingRetainsModelCallAndRoleBoundary(){
        behavior=c->{assertEquals(List.of("my_balance"),c.stream().map(x->x.getToolDefinition().name()).toList());call(c,"my_balance","{}");};
        assertEquals("OK",service.chat(A,SESSION,"Quel est mon solde ?").status());
        behavior=c->assertFalse(c.stream().anyMatch(x->x.getToolDefinition().name().equals("my_balance")));
        service.chat(ADVISOR,SESSION,"Quel est mon solde ?");
        service.chat(Actor.telegram(999L,UUID.randomUUID()),SESSION,"Quel est mon solde ?");
        assertEquals(1,reads.get());assertEquals(0,submits.get());
    }

    @Test void sequentialReadPromptsUseCurrentToolAndExactReference(){
        String reference="CR-ABCD1234-5678-9ABC-DEF0-123456789ABC";
        behavior=c->{assertEquals(List.of("my_accounts"),c.stream().map(x->x.getToolDefinition().name()).toList());call(c,"my_accounts","{}");};
        assertEquals("OK",service.chat(A,SESSION,"Mes comptes bancaires").status());
        behavior=c->{assertEquals(List.of("my_credits"),c.stream().map(x->x.getToolDefinition().name()).toList());
            assertFalse(lastContext.contains("Mes comptes bancaires"));
            assertTrue(lastContext.contains("my_credits."));
            assertTrue(lastContext.endsWith("{}."));
            call(c,"my_credits","{}");};
        assertEquals("OK",service.chat(A,SESSION,"Combien de demandes de crédit ai-je déposées ?").status());
        behavior=c->{assertEquals(List.of("credit_status"),c.stream().map(x->x.getToolDefinition().name()).toList());
            assertTrue(lastContext.contains("Référence exacte fournie : "+reference));
            assertFalse(lastContext.contains("Combien de demandes"));
            call(c,"credit_status",JSON.createObjectNode().put("reference",reference).toString());};
        assertEquals("OK",service.chat(A,SESSION,"Quel est le statut de la demande "+reference+" ?").status());
        assertEquals(Map.of("reference",reference),args.getLast());
        behavior=c->{assertEquals(List.of("my_notifications"),c.stream().map(x->x.getToolDefinition().name()).toList());
            assertFalse(lastContext.contains(reference));assertFalse(lastContext.contains("Historique antérieur"));
            assertTrue(lastContext.endsWith("{}."));call(c,"my_notifications","{}");};
        assertEquals("OK",service.chat(A,SESSION,"Mes notifications").status());
        assertEquals(4,reads.get());assertEquals(0,submits.get());
    }
    @Test void statusReferenceNeverInventedRewrittenOrTakenFromHistory(){
        String reference="CR-EXACT-AB12";
        for(String invalid:List.of("{\"reference\":\"CR-OTHER\"}","{\"reference\":\"cr-exact-ab12\"}","{\"reference\":42}","{}","{\"reference\":\"CR-EXACT-AB12\",\"owner\":\"other\"}")){
            behavior=c->call(c,"credit_status",invalid);
            assertEquals("UNAVAILABLE",service.chat(A,SESSION,"Statut "+reference).status(),invalid);
        }
        behavior=c->{
            assertFalse(c.stream().anyMatch(x->x.getToolDefinition().name().equals("credit_status")));
            assertFalse(c.stream().anyMatch(x->x.getToolDefinition().name().equals("prepare_credit")));
        };
        for(String text:List.of("Quel est son statut ?","Statut CR-EXACT-AB12 et CR-OTHER","Statut CR-EXACT-AB12 puis solde","Statut CR-EXACT-A\u0301B12","Mes crédits et mon solde"))
            assertEquals("CLARIFY",service.chat(A,SESSION,text).status(),text);
        assertEquals(0,reads.get());assertEquals(0,submits.get());
    }
    @Test void staffAndTelegramExactReadsRemainRoleScoped(){
        behavior=c->{assertEquals(List.of("advisor_statistics"),c.stream().map(x->x.getToolDefinition().name()).toList());call(c,"advisor_statistics","{}");};
        assertEquals("OK",service.chat(ADVISOR,SESSION,"Présente les statistiques des crédits.").status());
        behavior=c->{assertEquals(List.of("pending_summary"),c.stream().map(x->x.getToolDefinition().name()).toList());call(c,"pending_summary","{}");};
        assertEquals("OK",service.chat(ADVISOR,SESSION,"Montre les demandes de crédit en attente.").status());
        behavior=c->{assertEquals(List.of("portfolio_summary"),c.stream().map(x->x.getToolDefinition().name()).toList());call(c,"portfolio_summary","{}");};
        assertEquals("OK",service.chat(ADMIN,SESSION,"Résume les statistiques des clients et des comptes.").status());
        var telegram=Actor.telegram(999L,UUID.randomUUID());
        behavior=c->{assertEquals(List.of("my_credits"),c.stream().map(x->x.getToolDefinition().name()).toList());call(c,"my_credits","{}");};
        assertEquals("OK",service.chat(telegram,SESSION,"Mes crédits").status());
        behavior=c->{assertEquals(List.of("credit_status"),c.stream().map(x->x.getToolDefinition().name()).toList());call(c,"credit_status",JSON.createObjectNode().put("reference","CR-TELEGRAM-123").toString());};
        assertEquals("OK",service.chat(telegram,SESSION,"Statut CR-TELEGRAM-123").status());
        behavior=c->assertFalse(c.stream().anyMatch(x->Set.of("my_balance","my_accounts","my_notifications","advisor_statistics","portfolio_summary","credit_status").contains(x.getToolDefinition().name())));
        service.chat(telegram,SESSION,"Mes notifications");
        behavior=c->assertEquals(Set.of("portfolio_summary","customer_directory"),new HashSet<>(c.stream().map(x->x.getToolDefinition().name()).toList()));
        service.chat(ADMIN,SESSION,"Quel est le statut de la demande CR-EXACT-AB12 ?");
        assertEquals(5,reads.get());assertEquals(0,submits.get());
    }

    @Test void onlyTrulyEmptyNoArgumentCallsAccepted(){
        for(String empty:Arrays.asList(null,"","  ","null","{}")){
            behavior=c->call(c,"my_notifications",empty);
            assertEquals("OK",service.chat(A,SESSION,"Mes notifications").status());
        }
        for(String unexpected:List.of("[]","[1]","42","false","\"{}\"","{\"reference\":\"CR-ABC123\"}","{} {\"reference\":\"CR-ABC123\"}","{invalid","null {}")){
            behavior=c->call(c,"my_notifications",unexpected);
            assertEquals("UNAVAILABLE",service.chat(A,SESSION,"Mes notifications").status(),unexpected);
        }
        for(String missing:Arrays.asList(null,"","null","{}")){
            behavior=c->call(c,"credit_status",missing);
            assertEquals("UNAVAILABLE",service.chat(A,SESSION,"Statut CR-ABC123").status());
            behavior=c->call(c,"prepare_credit",missing);
            assertEquals("UNAVAILABLE",service.chat(A,SESSION,"Je veux un crédit de 1250 DH sur 6 mois").status());
        }
        assertEquals(5,reads.get());assertEquals(0,submits.get());
    }
    @Test void diagnosticTaxonomyDropsUntrustedValues(){
        assertEquals("unknown",AiDiagnostics.tool("private-identifier"));
        assertEquals("other_rejection",AiDiagnostics.code(JSON.createObjectNode().put("ok",false).put("code","private-value")));
        assertEquals("bank_unavailable",AiDiagnostics.code(JSON.createObjectNode().put("ok",false).put("code","bank_unavailable")));
        assertEquals("ok",AiDiagnostics.code(JSON.createObjectNode().put("ok",true).put("data","private-value")));
        assertEquals("IllegalArgumentException",AiDiagnostics.exception(new IllegalArgumentException("private-value")));
        assertEquals("other",AiDiagnostics.exception(new RuntimeException("private-value")));
        assertEquals("over180s",AiDiagnostics.validity(A,clock.instant()));
        assertEquals("1-15s",AiDiagnostics.validity(new Actor("fiction","CLIENT","fiction",null,null,clock.instant().plusSeconds(10)),clock.instant()));
    }

    @Test void informationalCreditProcessIsGroundedAndNeverStartsDraft(){
        behavior=c->fail("process help must not call a model or banking tool");
        for(String query:List.of("Comment fonctionne une demande de crédit ?","Comment faire une demande de crédit de 1250 DH sur 6 mois ?",
                "Quelles sont les étapes d'une demande de crédit ?","Peux-tu m'expliquer le processus de crédit ?",
                "Je veux comprendre comment se passe une demande de crédit.","C'est quoi une demande de crédit ?",
                "How does a loan request work?","How do I apply for a loan of 1250 MAD for 6 months?",
                "Could you explain the loan application process?","I want to know how to apply for a loan")){
            var seen=CreditIntent.inspect(query);
            assertFalse(seen.newRequest(),query);assertNull(seen.complete(),query);
            Reply reply=service.chat(A,SESSION,query);
            assertEquals("OK",reply.status(),query);assertNull(reply.pending());assertNull(reply.data());
            assertTrue(reply.reply().contains("PENDING"),query);
            assertTrue(reply.reply().contains("conseiller")||reply.reply().contains("advisor"),query);
            assertFalse(reply.reply().contains("1250"),query);
        }
        assertEquals("OK",service.chat(A,SESSION,"And then?").status());
        assertEquals("OK",service.chat(A,SESSION,"Et ensuite ?").status());
        assertEquals(0,reads.get());assertEquals(0,submits.get());
        assertNull(lastContext);
        behavior=c->{assertFalse(c.stream().anyMatch(x->x.getToolDefinition().name().equals("prepare_credit")));};
        assertEquals("CLARIFY",service.chat(A,SESSION,"18").status());
        assertFalse(CreditIntent.inspect("demande de crédit").newRequest());
        assertFalse(CreditIntent.inspect("loan request").newRequest());
    }
    @Test void helpDoesNotCarryAbandonedPartialValuesAndExplicitRequestsRemainIntact(){
        assertEquals("CLARIFY",service.chat(A,SESSION,"Je veux un crédit de 1250 DH.").status());
        behavior=c->fail("help must not invoke model");
        assertEquals("OK",service.chat(A,SESSION,"Comment fonctionne une demande de crédit ?").status());
        behavior=c->{assertFalse(c.stream().anyMatch(x->x.getToolDefinition().name().equals("prepare_credit")));};
        assertEquals("CLARIFY",service.chat(A,SESSION,"18").status());
        assertEquals("CLARIFY",service.chat(A,SESSION,"Je veux un crédit de 2300 DH.").status());
        behavior=c->call(c,"prepare_credit",JSON.createObjectNode().put("amount","2300.00").put("durationMonths",18).toString());
        Pending p=service.chat(A,SESSION,"18").pending();
        assertNotNull(p);assertEquals("2300.00",p.amount());assertEquals(18,p.durationMonths());assertEquals(0,submits.get());
        service.clear(A,SESSION);
        behavior=c->call(c,"prepare_credit",JSON.createObjectNode().put("amount","1250.00").put("durationMonths",6).toString());
        assertNotNull(service.chat(A,SESSION,"Please prepare a loan of 1250 MAD for 6 months.").pending());
    }
    @Test void informationalHelpPreservesExistingPendingConfirmationAndRoleBoundaries(){
        Pending p=prepare();assertNotNull(p);assertEquals(1,reads.get());
        behavior=c->fail("help must not invoke model");
        Reply help=service.chat(A,SESSION,"Comment fonctionne une demande de crédit ?");
        assertEquals("NEEDS_CONFIRMATION",help.status());assertEquals(p,help.pending());
        assertTrue(help.reply().contains("PENDING"));assertEquals(0,submits.get());
        assertEquals("CANCELLED",service.chat(A,SESSION,"annule").status());
        assertEquals("CANCELLED",service.confirm(A,SESSION,p.operationId()).status());
        assertEquals("OK",service.chat(ADMIN,SESSION,"Comment fonctionne une demande de crédit ?").status());
        assertEquals("OK",service.chat(ADVISOR,SESSION,"How does a loan request work?").status());
        assertEquals("INVALID",service.chat(ADMIN,SESSION,"Je veux un crédit de 1250 DH sur 6 mois.").status());
        assertEquals(1,reads.get());assertEquals(0,submits.get());
    }
    @Test void explicitlyReferencedStatusIsAnAuthorizedReadNotProcessHelp(){
        String ref="CR-EXACT-ABC123";
        behavior=c->{assertEquals(List.of("credit_status"),c.stream().map(x->x.getToolDefinition().name()).toList());
            call(c,"credit_status",JSON.createObjectNode().put("reference",ref).toString());};
        assertEquals("OK",service.chat(A,SESSION,"Comment connaître le statut de ma demande de crédit "+ref+" ?").status());
        assertEquals(Map.of("reference",ref),args.getLast());
        behavior=c->fail("generic how-to help does not need tool");
        assertEquals("OK",service.chat(A,SESSION,"How do I check my loan status?").status());
        assertEquals(1,reads.get());assertEquals(0,submits.get());
    }
}
