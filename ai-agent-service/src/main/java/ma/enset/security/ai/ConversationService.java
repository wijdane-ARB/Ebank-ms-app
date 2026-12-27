package ma.enset.security.ai;

import static ma.enset.security.ai.Contract.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.math.BigDecimal;
import java.text.NumberFormat;
import java.util.regex.Pattern;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.ai.tool.definition.*;
import org.springframework.ai.tool.metadata.ToolMetadata;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
class ConversationService {
    private static final JsonMapper JSON=JsonMapper.builder().enable(tools.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS).build();
    private static final int MAX_SESSIONS=256,MAX_HISTORY=3,MAX_PER_OWNER=8;
    private static final Set<String> CLIENT=Set.of("my_accounts","my_balance","my_credits","credit_status","my_notifications","prepare_credit");
    private static final Set<String> TELEGRAM=Set.of("my_credits","credit_status","prepare_credit");
    private static final Set<String> ADVISOR=Set.of("advisor_statistics","pending_summary");
    private static final Set<String> ADMIN=Set.of("portfolio_summary","customer_directory");
    private static final String NONE="{\"type\":\"object\",\"properties\":{},\"additionalProperties\":false}";
    private static final String REF="{\"type\":\"object\",\"properties\":{\"reference\":{\"type\":\"string\",\"maxLength\":64}},\"required\":[\"reference\"],\"additionalProperties\":false}";
    private static final String DRAFT="{\"type\":\"object\",\"properties\":{\"amount\":{\"type\":\"string\",\"description\":\"Montant décimal en MAD, par exemple 15000.00\"},\"durationMonths\":{\"type\":\"integer\",\"minimum\":1,\"maximum\":600}},\"required\":[\"amount\",\"durationMonths\"],\"additionalProperties\":false}";
    private static final Map<String,String> DESCRIPTIONS=Map.ofEntries(
        Map.entry("my_accounts","Consulter mes comptes bancaires"),
        Map.entry("my_balance","Calculer mon solde total disponible en MAD"),
        Map.entry("my_credits","Consulter mes demandes de crédit, leur nombre, dernières décisions et raisons de refus"),
        Map.entry("credit_status","Consulter le statut et la raison de décision d'une référence de crédit personnelle"),
        Map.entry("my_notifications","Consulter mes dernières notifications de décision de crédit"),
        Map.entry("advisor_statistics","Statistiques agrégées des crédits autorisées pour le conseiller"),
        Map.entry("pending_summary","Résumé agrégé des demandes de crédit en attente"),
        Map.entry("portfolio_summary","Statistiques agrégées du portefeuille autorisé du gestionnaire"),
        Map.entry("customer_directory","Consulter le nombre de clients sans exposer les fiches individuelles"),
        Map.entry("prepare_credit","Préparer un récapitulatif de crédit sans aucune soumission. Montant et durée explicitement fournis."));
    private static final Pattern CANCEL=Pattern.compile("(?iu)^\\s*(annul(?:e|er)(?:\\s+(?:cette|la|ma)\\s+demande)?|cancel(?:\\s+(?:this|the)\\s+request)?)\\s*[.!]?\\s*$");
    private static final String SECRET_PATTERN="(?i)(?:Bearer +[^\\s]+|eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+|sk-[A-Za-z0-9_-]{12,}|(?:password|mot de passe|api[_ -]?key|secret)\\s*[:=]\\s*[^\\s]+)";
    private final BankingTools mcp;
    private final IntentModel model;
    private final Clock clock;
    private final Duration sessionTtl,confirmTtl;
    private final boolean enabled;
    @Value("${ebank.ai.qa-diagnostics:false}") private boolean diagnostics;
    private final Map<Key,State> sessions=new ConcurrentHashMap<>();

    @Autowired ConversationService(BankingTools mcp,IntentModel model,
                        @Value("${ebank.ai.enabled}") boolean enabled,
                        @Value("${ebank.ai.session-ttl-seconds}") long sessionSeconds,
                        @Value("${ebank.ai.confirm-ttl-seconds}") long confirmSeconds){
        this(mcp,model,enabled,Clock.systemUTC(),Duration.ofSeconds(Math.max(60,Math.min(1200,sessionSeconds))),Duration.ofSeconds(Math.max(30,Math.min(300,confirmSeconds))));
    }
    ConversationService(BankingTools mcp,IntentModel model,boolean enabled,Clock clock,Duration sessionTtl,Duration confirmTtl){
        this.mcp=mcp;this.model=model;this.clock=clock;this.sessionTtl=sessionTtl;this.confirmTtl=confirmTtl;this.enabled=enabled;
    }
    record Key(String owner,String role,UUID session){}
    enum Outcome { PREPARED,CONFIRMED,CANCELLED,EXPIRED,UNCERTAIN }
    private static final class State {
        final ArrayDeque<String> history=new ArrayDeque<>();
        volatile Instant expiry;
        Pending pending;
        UUID finalId;
        Outcome outcome;
        Reply finalReply;
        boolean deleted;
        String partialAmount; Integer partialMonths; boolean collectingCredit;
        CreditIntent.Help previousHelp;
    }
    private record Selected(String name,JsonNode result,Draft draft){}
    private record ReadChoice(String tool,String reference){}
    private static Set<String> allowed(Actor a) {
        if(a.isTelegram()) return TELEGRAM;
        return switch(a.role()){case "CLIENT"->CLIENT;case "CONSEILLER"->ADVISOR;case "ADMIN"->ADMIN;default->Set.of();};
    }
    boolean enabled(){return enabled;}
    Actor telegramActor(long id){
        if(id<=0||id>4503599627370495L) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        if(!enabled) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        try{
            var r=mcp.invoke(Actor.telegramDiscovery(id),"telegram_binding",Map.of(),false);
            if(!r.path("ok").asBoolean(false)) {
                AiDiagnostics.transport(diagnostics,"telegram_binding","resolution",AiDiagnostics.code(r),Actor.telegramDiscovery(id));
                throw new ResponseStatusException("not_linked".equals(r.path("code").asText())
                    ? HttpStatus.FORBIDDEN : HttpStatus.SERVICE_UNAVAILABLE);
            }
            UUID binding=UUID.fromString(r.path("data").path("bindingId").asText());
            return Actor.telegram(id,binding);
        }catch(ResponseStatusException ex){throw ex;}
        catch(IllegalArgumentException ex){throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);}
        catch(RuntimeException ex){throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);}
    }
    private Key key(Actor a,UUID id){ return new Key(a.owner(),a.role(),id); }
    private void validateActor(Actor a){
        if(a.authExpires().isBefore(clock.instant()) || allowed(a).isEmpty()) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }
    private synchronized State open(Actor a,UUID id){
        Instant now=clock.instant();
        sessions.entrySet().removeIf(e->e.getValue().expiry.isBefore(now));
        Key k=key(a,id);
        State existing=sessions.get(k);if(existing!=null) return existing;
        if(sessions.size()>=MAX_SESSIONS || sessions.keySet().stream().filter(x->x.owner().equals(a.owner())).count()>=MAX_PER_OWNER)
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        State s=new State();s.expiry=now.plus(sessionTtl);sessions.put(k,s);return s;
    }
    private State find(Actor a,UUID id){
        State s=sessions.get(key(a,id));
        if(s==null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return s;
    }
    private void check(State s){
        if(s.deleted||!s.expiry.isAfter(clock.instant())) throw new ResponseStatusException(HttpStatus.GONE);
    }
    private void touch(State s){ s.expiry=clock.instant().plus(sessionTtl); }
    private Reply simple(UUID id,String message,String status){ return new Reply(id,message,null,null,status); }
    private Reply pending(UUID id,Pending p){
        return new Reply(id,"Vérifiez le récapitulatif. Aucun crédit n'a été soumis. Validez ou annulez explicitement.",p,null,"NEEDS_CONFIRMATION");
    }
    /** Documented application workflow, never a model-generated financial recommendation. */
    private static String creditProcess(Actor actor,CreditIntent.Help language){
        if(language==CreditIntent.Help.EN){
            String text="In E-Bank, a customer provides a requested amount and a term in months. The application shows a summary before submission. The customer must explicitly confirm to create the request; cancellation before confirmation creates nothing. The new request starts as PENDING. An authorized advisor reviews it and records acceptance or refusal with a reason. The customer can check their own request history/status";
            text+=actor.isTelegram()?". Decision notifications are available in the secure web portal.":", and decision notifications in the customer portal.";
            return text+" The assistant neither decides the request nor promises eligibility, rates or approval. This explanation has not prepared or submitted a request.";
        }
        String text="Dans E-Bank, le client indique le montant souhaité et la durée en mois. L'application présente un récapitulatif avant tout envoi. Le client doit confirmer explicitement pour créer la demande ; annuler avant confirmation ne crée aucun crédit. La nouvelle demande est en attente (PENDING). Un conseiller autorisé l'examine et enregistre une acceptation ou un refus motivé. Le client peut ensuite consulter son historique et le statut de ses propres demandes";
        text+=actor.isTelegram()?". Les notifications de décision sont disponibles dans l'espace web sécurisé.":" ainsi que les notifications de décision dans son espace client.";
        return text+" L'assistant ne décide pas du crédit et ne garantit ni l'éligibilité, ni le taux, ni l'acceptation. Cette explication n'a préparé ni soumis aucune demande.";
    }
    private void expire(State s,UUID id) {
        if(s.pending!=null&&!s.pending.expiresAt().isAfter(clock.instant())){
            s.finalId=s.pending.operationId();s.pending=null;s.outcome=Outcome.EXPIRED;
            s.finalReply=simple(id,"La demande préparée a expiré. Aucun envoi automatique.", "EXPIRED");
        }
    }
    private String redact(String message){
        // Never store or forward recognizable credentials, JWT, email, telephone, or long identifiers.
        return message.replaceAll(SECRET_PATTERN,"[masqué]")
                .replaceAll("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}","[adresse masquée]")
                .replaceAll("(?<![0-9])[0-9]{13,}(?![0-9])","[identifiant masqué]")
                .replaceAll("\\p{Cntrl}"," ").strip();
    }
    Reply chat(Actor actor,UUID id,String message){
        validateActor(actor);
        if(!enabled) return simple(id,"L'assistant IA est désactivé. Les services bancaires restent disponibles.","OFFLINE");
        State s=open(actor,id);
        synchronized(s){
            check(s);touch(s);expire(s,id);
            if(s.pending!=null&&CANCEL.matcher(message).matches()) return cancelLocked(s,id,s.pending.operationId());
            if(message.matches("(?is).*(?:Bearer +[^\\s]+|eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.|sk-[A-Za-z0-9_-]{12,}).*"))
                return s.pending!=null?pending(id,s.pending):simple(id,"Ne partagez jamais de jetons ou de clés dans la conversation.","INVALID");
            String safe=redact(message);
            if(safe.isBlank()) return s.pending!=null?pending(id,s.pending):simple(id,"Précisez votre question sans données confidentielles.","INVALID");
            if(CANCEL.matcher(safe).matches()){
                if(s.pending!=null)return cancelLocked(s,id,s.pending.operationId());
                s.collectingCredit=false;s.partialAmount=null;s.partialMonths=null;s.previousHelp=null;
                return simple(id,"Demande en cours annulée. Aucun crédit n'a été soumis.","CANCELLED");
            }
            ReadChoice exactRead=preferredRead(actor,safe);
            CreditIntent.Help help=exactRead==null?CreditIntent.processHelp(safe,s.previousHelp):null;
            if(help!=null){
                // Educational help cannot reach model or banking MCP, seed a draft or revive stale details.
                s.collectingCredit=false;s.partialAmount=null;s.partialMonths=null;s.previousHelp=help;
                String text=creditProcess(actor,help);
                if(s.pending!=null){
                    text+=help==CreditIntent.Help.EN?" Your existing draft is unchanged; confirm or cancel explicitly.":" Le récapitulatif déjà préparé reste inchangé ; confirmez ou annulez explicitement.";
                    return new Reply(id,text,s.pending,null,"NEEDS_CONFIRMATION");
                }
                return simple(id,text,"OK");
            }
            s.previousHelp=null;
            if(s.pending!=null)return pending(id,s.pending);
            if(!model.available()) return simple(id,"Assistant IA indisponible. Utilisez les menus habituels.","OFFLINE");
            CreditIntent.Seen seen=CreditIntent.inspect(safe);
            if(s.collectingCredit&&s.partialAmount!=null&&s.partialMonths==null&&CreditIntent.bareNumeric(safe)){
                Integer months=CreditIntent.bareMonths(safe);
                if(months==null) return simple(id,"Indiquez une durée entière de 1 à 600 mois, ou une durée explicite en années.","CLARIFY");
                seen=new CreditIntent.Seen(false,false,null,months,false);
            }
            boolean creditTurn=seen.newRequest()||(s.collectingCredit&&!seen.readRequest()&&(seen.hasDetails()||seen.ambiguous()));
            Draft expected=null;
            if(creditTurn){
                if(!actor.role().equals("CLIENT")) return simple(id,"Les demandes de crédit sont réservées aux clients.","INVALID");
                if(seen.ambiguous()){
                    s.collectingCredit=false;s.partialAmount=null;s.partialMonths=null;
                    return simple(id,"Indiquez un montant unique en DH et une durée unique en mois ou années.","CLARIFY");
                }
                if(seen.newRequest()){s.partialAmount=null;s.partialMonths=null;}
                if(seen.amount()!=null)s.partialAmount=seen.amount();
                if(seen.months()!=null)s.partialMonths=seen.months();
                s.collectingCredit=true;
                if(s.partialAmount==null||s.partialMonths==null)
                    return simple(id,s.partialAmount==null?"Quel montant souhaitez-vous demander (en DH) ?":"Sur combien de mois ou d'années souhaitez-vous demander ce crédit ?","CLARIFY");
                try{expected=Draft.validate(s.partialAmount,s.partialMonths);}
                catch(IllegalArgumentException ex){s.collectingCredit=false;s.partialAmount=null;s.partialMonths=null;return simple(id,"Montant ou durée invalide.","CLARIFY");}
            }else if(s.collectingCredit){
                s.collectingCredit=false;s.partialAmount=null;s.partialMonths=null;
            }
            final Draft exact=expected;
            final ReadChoice preferred=exact==null?exactRead:null;
            String context=(preferred!=null||exact!=null?"":"Historique antérieur (contexte uniquement, ne jamais y répondre à la place de la dernière demande) :\n"+String.join("\n",s.history)+"\n\n")
                +"DEMANDE ACTUELLE — seule demande à traiter :\n"+safe;
            if(expected!=null)context+="\nDonnées exactes extraites et validées côté serveur : montant "+expected.amount()+" MAD, durée "+expected.months()+" mois. Appelle prepare_credit avec ces valeurs exactes.";
            if(preferred!=null){
                context+="\nOutil de lecture correspondant à la demande actuelle : "+preferred.tool()+".";
                if(preferred.reference()!=null)context+=" Référence exacte fournie : "+preferred.reference()+". Recopie-la à l'identique.";
                else context+=" Cet outil ne prend aucun paramètre : appelle-le avec {}." ;
            }
            s.history.addLast(safe.substring(0,Math.min(240,safe.length())));while(s.history.size()>MAX_HISTORY) s.history.removeFirst();
            var once=new AtomicBoolean();
            var selected=new AtomicReference<Selected>();
            var callbacks=allowed(actor).stream().filter(name->exact!=null?name.equals("prepare_credit"):
                    !name.equals("prepare_credit")&&(preferred==null?!name.equals("credit_status"):name.equals(preferred.tool())))
                .sorted().map(name->callback(actor,name,once,selected,exact,preferred==null?null:preferred.reference())).toList();
            try{model.choose(actor.role(),context,callbacks);}
            catch(RuntimeException ex){return simple(id,"L'assistant IA ou un service est indisponible. Réessayez plus tard.","OFFLINE");}
            check(s);validateActor(actor); if(sessions.get(key(actor,id))!=s) throw new ResponseStatusException(HttpStatus.GONE);
            Selected t=selected.get();
            if(t==null){
                // Free-form model prose is intentionally not presented as verified banking information.
                return simple(id,actor.role().equals("CLIENT")?"Je peux consulter vos données ou préparer un crédit. Précisez la référence, le montant et la durée si nécessaire. Pour une demande, vérifiez le récapitulatif puis confirmez.":"Précisez la statistique agrégée que vous souhaitez consulter.","CLARIFY");
            }
            if(t.result()==null||!t.result().path("ok").asBoolean(false))
                return simple(id,"Information indisponible ou demande non autorisée. Aucune opération bancaire n'a été effectuée.","UNAVAILABLE");
            JsonNode data=t.result().path("data");
            if("prepare_credit".equals(t.name())){
                Draft d=t.draft();
                try{
                    if(!"CLIENT".equals(actor.role())||d==null||data.path("durationMonths").asInt(-1)!=d.months()||
                        new BigDecimal(data.path("amount").asText()).compareTo(new BigDecimal(d.amount()))!=0||
                        !data.path("confirmationRequired").asBoolean(false)) throw new IllegalArgumentException();
                }catch(RuntimeException ex){return simple(id,"Le récapitulatif n'a pas pu être vérifié.","UNAVAILABLE");}
                Instant deadline=clock.instant().plus(confirmTtl);
                s.pending=new Pending(UUID.randomUUID(),d.amount(),d.months(),deadline);
                s.finalId=null;s.finalReply=null;s.outcome=Outcome.PREPARED;
                s.collectingCredit=false;s.partialAmount=null;s.partialMonths=null;
                return pending(id,s.pending);
            }
            return new Reply(id,render(t.name(),data),null,data,"OK");
        }
    }

    /** Fully matched read wording only. Never infer a reference from prior history or model output. */
    private static final Pattern CREDIT_STATUS=Pattern.compile(
        "(?iu)^(?:(?:(?:quel est le|comment (?:conna[iî]tre|consulter|v[eé]rifier|suivre) le) )?statut(?: de (?:la|ma) demande(?: de cr[eé]dit)?| du cr[eé]dit| de mon cr[eé]dit)?|(?:(?:what is the|how (?:do|can) i (?:check|see) the) )?status(?: of (?:the|my) (?:loan|credit|request))?) +(CR-[A-Za-z0-9_-]{1,61})[ ?.!]*$");
    private static final String READ_VERB="(?:(?:affiche|montre|consulte|liste|show|list) )?";
    private static final String END="[ ?.!]*";
    private static ReadChoice preferredRead(Actor actor,String message){
        String query=CreditIntent.normalize(message).replaceAll("\\s+"," ");
        if("CLIENT".equals(actor.role())){
            // Keep the original case of a reference; the backend stores case-sensitive uppercase references.
            String keepCase=message.replace('\u00a0',' ').replace('\u202f',' ')
                .replaceAll("\\s+"," ").strip();
            var ref=CREDIT_STATUS.matcher(keepCase);
            if(ref.matches())return new ReadChoice("credit_status",ref.group(1));
            if(query.matches(READ_VERB+"(?:mes|my) (?:credits|demandes de credit|credit requests|loan applications)"+END)
                    ||query.matches("(?:(?:affiche|montre|consulte|show) )?(?:l'historique|historique) de mes (?:credits|demandes de credit)"+END)
                    ||query.matches("combien de (?:demandes de credit|credits) ai-je (?:deposees?|soumis(?:es)?|fait(?:es)?)"+END)
                    ||query.matches("how many (?:credit requests|loan applications) have i (?:submitted|made)"+END))
                return new ReadChoice("my_credits",null);
            if(actor.isTelegram())return null;
            if(query.matches("(?:(?:quel est|affiche|montre|consulte|what is) )?(?:mon|le|my|the) (?:solde(?: total)?(?: disponible)?|balance(?: total)?)"+END)
                    ||query.matches("solde(?: total)?"+END))return new ReadChoice("my_balance",null);
            if(query.matches(READ_VERB+"(?:mes|my) (?:comptes(?: bancaires)?|accounts)"+END))return new ReadChoice("my_accounts",null);
            if(query.matches(READ_VERB+"(?:mes|my) notifications"+END))return new ReadChoice("my_notifications",null);
        }else if("CONSEILLER".equals(actor.role())){
            if(query.matches("(?:(?:presente|affiche|montre|resume|show) )?(?:les |the )?(?:statistiques des credits|credit statistics|loan statistics)"+END)
                    ||query.matches("(?:(?:presente|affiche|montre|resume) )?(?:les |un resume des )?demandes de credit en attente"+END))
                return new ReadChoice(query.contains("en attente")?"pending_summary":"advisor_statistics",null);
        }else if("ADMIN".equals(actor.role())){
            if(query.matches("(?:(?:presente|affiche|montre|resume) )?(?:les )?statistiques des clients et des comptes"+END)
                    ||query.matches("(?:(?:presente|affiche|montre|resume) )?(?:le |du )?portefeuille(?: bancaire)?"+END))
                return new ReadChoice("portfolio_summary",null);
            if(query.matches("combien de clients(?: avons-nous| y a-t-il)?"+END))
                return new ReadChoice("customer_directory",null);
        }
        return null;
    }
    private ToolCallback callback(Actor actor,String name,AtomicBoolean called,AtomicReference<Selected> selected,Draft exact,String exactReference){
        return new ToolCallback(){
            public ToolDefinition getToolDefinition(){return new DefaultToolDefinition(name,DESCRIPTIONS.get(name),
                name.equals("prepare_credit")?DRAFT:name.equals("credit_status")?REF:NONE);}
            public ToolMetadata getToolMetadata(){return ToolMetadata.builder().returnDirect(true).build();}
            public String call(String input){
                if(!called.compareAndSet(false,true)) {
                    AiDiagnostics.callback(diagnostics,name,"duplicate","na",-1,actor,clock.instant());
                    return "{\"ok\":false}";
                }
                if(!allowed(actor).contains(name)) return "{\"ok\":false}";
                String shape="unparsed";int fields=-1;
                String stage="arguments";
                try {
                    boolean noArgs=!name.equals("prepare_credit")&&!name.equals("credit_status");
                    if(input!=null&&input.length()>1024){shape="oversize";throw new IllegalArgumentException();}
                    JsonNode args;
                    if(input==null||input.isBlank()){
                        shape=input==null?"absent":"blank";
                        if(!noArgs)throw new IllegalArgumentException();
                        args=JSON.createObjectNode();
                    }else{
                        shape="malformed";
                        args=JSON.readTree(input);
                        if(args==null||args.isNull()){
                            shape="null";
                            if(!noArgs)throw new IllegalArgumentException();
                            args=JSON.createObjectNode();
                        }else if(args.isObject()){shape="object";fields=args.size();}
                        else {shape=args.isArray()?"array":"scalar";throw new IllegalArgumentException();}
                    }
                    AiDiagnostics.callback(diagnostics,name,"received",shape,fields,actor,clock.instant());
                    Draft draft=null;Map<String,Object> invocation=Map.of();
                    if(name.equals("prepare_credit")){
                        if(args.size()!=2||!args.path("amount").isTextual()||!args.path("durationMonths").isIntegralNumber()
                            || !args.path("durationMonths").canConvertToInt()) throw new IllegalArgumentException();
                        draft=Draft.validate(args.path("amount").asText(),args.path("durationMonths").asInt());
                        if(exact==null||!exact.equals(draft)) throw new IllegalArgumentException("Amounts or durations not identical");
                        invocation=Map.of("amount",draft.amount(),"durationMonths",draft.months());
                    }else if(name.equals("credit_status")){
                        String ref=args.path("reference").asText("");
                        if(args.size()!=1||!args.path("reference").isTextual()||!ref.matches("[A-Za-z0-9_-]{1,64}")||!ref.equals(exactReference)) throw new IllegalArgumentException();
                        invocation=Map.of("reference",ref);
                    }else if(args.size()!=0) throw new IllegalArgumentException();
                    stage="invoke";
                    AiDiagnostics.callback(diagnostics,name,"invoke",shape,fields,actor,clock.instant());
                    JsonNode result=mcp.invoke(actor,name,invocation,false);
                    AiDiagnostics.transport(diagnostics,name,"callback_result",AiDiagnostics.code(result),actor);
                    selected.set(new Selected(name,result,draft));
                } catch(RuntimeException ex){
                    AiDiagnostics.callback(diagnostics,name,"rejected_"+stage,shape,fields,actor,clock.instant());
                    AiDiagnostics.transport(diagnostics,name,"callback_exception",AiDiagnostics.exception(ex),actor);
                    selected.set(new Selected(name,null,null));
                }
                // Actual tool data never enters the LLM. Only our server-side result is delivered.
                return "{\"ok\":"+(selected.get()!=null && selected.get().result()!=null && selected.get().result().path("ok").asBoolean(false))+"}";
            }
        };
    }
    Reply confirm(Actor a,UUID id,UUID operation){
        validateActor(a);
        if(!enabled) return simple(id,"Assistant désactivé.","OFFLINE");
        if(!a.role().equals("CLIENT")) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        State s=find(a,id);synchronized(s){
            check(s);touch(s);expire(s,id);
            if(operation.equals(s.finalId)&&s.finalReply!=null) return s.finalReply;
            Pending p=s.pending;
            if(p==null||!operation.equals(p.operationId())) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            // Consume before external call. A lost response never causes new/different financial execution.
            s.finalId=operation;s.pending=null;s.outcome=Outcome.UNCERTAIN;
            s.finalReply=simple(id,"Résultat incertain. Consultez l'historique des crédits avant toute nouvelle demande.","UNCERTAIN");
            try{
                JsonNode r=mcp.invoke(a,"submit_confirmed_credit",Map.of("amount",p.amount(),"durationMonths",p.durationMonths(),"idempotencyKey",operation.toString()),true);
                JsonNode d=r.path("data");
                if(r.path("ok").asBoolean(false)&&d.path("reference").isTextual()&&d.path("reference").asText().matches("[A-Za-z0-9_-]{1,64}")
                    && List.of("PENDING","ACCEPTED","REJECTED").contains(d.path("status").asText())){
                    s.outcome=Outcome.CONFIRMED;
                    s.finalReply=new Reply(id,"Demande enregistrée. Référence : "+d.path("reference").asText()+". Statut : "+translate(d.path("status").asText())+".",null,d,"CONFIRMED");
                }
            }catch(RuntimeException ex){/* consumed; no auto retry */}
            return s.finalReply;
        }
    }
    Reply cancel(Actor a,UUID id,UUID operation){
        validateActor(a);
        if(!a.role().equals("CLIENT")) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        State s=find(a,id);synchronized(s){check(s);touch(s);expire(s,id);return cancelLocked(s,id,operation);}
    }
    private Reply cancelLocked(State s,UUID id,UUID op){
        if(op.equals(s.finalId)&&s.finalReply!=null) return s.finalReply;
        if(s.pending==null||!op.equals(s.pending.operationId())) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        s.finalId=op;s.pending=null;s.outcome=Outcome.CANCELLED;
        s.finalReply=simple(id,"Demande préparée annulée. Aucun crédit n'a été soumis.","CANCELLED");return s.finalReply;
    }
    void clear(Actor a,UUID id){
        validateActor(a);State s=sessions.get(key(a,id));if(s!=null)synchronized(s){
            s.deleted=true;s.pending=null;s.history.clear();s.finalReply=null;sessions.remove(key(a,id),s);
        }
    }
    static String translate(String status){return switch(status){case "PENDING"->"En attente";case "ACCEPTED"->"Acceptée";case "REJECTED"->"Refusée";default->"Indisponible";};}
    private static String money(JsonNode d){
        try{var f=NumberFormat.getNumberInstance(Locale.FRANCE);f.setMinimumFractionDigits(2);f.setMaximumFractionDigits(2);
            return f.format(new BigDecimal(d.asText()))+" DH";}catch(RuntimeException e){return "indisponible";}
    }
    private static String count(JsonNode d,String name){return d.path(name).isIntegralNumber()?d.path(name).asText():"indisponible";}
    private static String shortText(JsonNode d,String name,int max){String s=d.path(name).asText("");return s.length()>max?s.substring(0,max):s;}
    private static String credit(JsonNode x){return shortText(x,"reference",64)+" : "+money(x.path("amount"))+", "+count(x,"durationMonths")+" mois — "+translate(x.path("status").asText())+
        (x.path("decisionReason").isTextual()?" ; motif : "+shortText(x,"decisionReason",250):"");}
    private static String rows(JsonNode data,String tool){
        List<String> lines=new ArrayList<>();
        JsonNode items=data.path("items");
        if(items.isArray()){
            int i=0;for(JsonNode row:items){if(i++>=5)break;
                String line=switch(tool){
                    case "my_accounts"->shortText(row,"account",20)+" ("+shortText(row,"type",12)+") : "+money(row.path("balance"));
                    case "my_notifications"->shortText(row,"reference",64)+" : "+translate(row.path("status").asText());
                    default->credit(row);};
                lines.add(line);
            }
        }
        return lines.isEmpty()?"Aucun résultat dans la réponse du service.":String.join("\n",lines);
    }
    private static String render(String tool,JsonNode data){
        return switch(tool){
            case "my_balance"->"Votre solde total disponible : "+money(data.path("totalBalance"))+" ("+count(data,"accountCount")+" comptes).";
            case "my_accounts"->"Nombre de comptes : "+count(data,"totalElements")+".\n"+rows(data,tool);
            case "my_credits"->"Nombre de demandes : "+count(data,"totalElements")+". Dernières demandes autorisées :\n"+rows(data,tool);
            case "credit_status"->credit(data);
            case "my_notifications"->"Dernières notifications personnelles :\n"+rows(data,tool);
            case "advisor_statistics","pending_summary"->"En attente : "+count(data,"pending")+", acceptées : "+count(data,"accepted")+", refusées : "+count(data,"rejected")+".";
            case "portfolio_summary"->"Clients : "+count(data,"customerCount")+", comptes : "+count(data,"accountCount")+", solde cumulé : "+money(data.path("totalBalance"))+".";
            case "customer_directory"->"Nombre de clients : "+count(data,"customerCount")+". Les fiches individuelles restent dans l'espace gestionnaire.";
            default->"Information bancaire vérifiée.";
        };
    }
}
