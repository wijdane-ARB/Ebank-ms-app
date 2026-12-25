package ma.enset.security.credit;

import static ma.enset.security.credit.ApiData.*;
import java.time.*;
import java.util.List;
import java.util.EnumMap;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
class CreditWorkflow {
    private final CreditRepository credits;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final CreditOutbox outbox;

    CreditWorkflow(CreditRepository credits,TransactionTemplate tx,Clock clock,CreditOutbox outbox) {
        this.credits=credits; this.tx=tx; this.clock=clock; this.outbox=outbox;
    }
    CreditView submitAngular(Identity.Owner owner,CreditInput in,String intent) {
        if(intent==null || !intent.matches("[0-9A-Za-z._-]{8,128}")) throw bad("Clé Idempotency-Key requise (8 à 128 caractères)");
        try {
            return tx.execute(s->submit(owner,in,SubmissionChannel.ANGULAR,intent));
        } catch(DataIntegrityViolationException collision) {
            return credits.findByOwnerKeyAndChannelAndIntentKey(owner.ownerKey(),SubmissionChannel.ANGULAR,intent)
                .map(r->samePayload(r,in)).orElseThrow(()->collision);
        }
    }
    // Must be called in a transaction. Telegram consumes its single-use grant in that same transaction.
    CreditView submit(Identity.Owner owner,CreditInput in,SubmissionChannel channel,String intent) {
        var old=credits.findByOwnerKeyAndChannelAndIntentKey(owner.ownerKey(),channel,intent);
        if(old.isPresent()) return samePayload(old.get(),in);
        var r=new CreditRequest();
        r.ownerKey=owner.ownerKey(); r.customerId=owner.customerId(); r.intentKey=intent;
        r.reference="CR-"+UUID.randomUUID().toString().toUpperCase(java.util.Locale.ROOT);
        r.amount=in.amount(); r.durationMonths=in.durationMonths(); r.status=CreditStatus.PENDING;
        r.channel=channel; r.submittedAt=clock.instant();
        credits.saveAndFlush(r);
        outbox.created(r);
        return CreditView.of(r);
    }
    private CreditView samePayload(CreditRequest r,CreditInput in) {
        if(r.amount.compareTo(in.amount())!=0 || r.durationMonths!=in.durationMonths())
            throw conflict("Cette clé a déjà été utilisée pour des données différentes");
        return CreditView.of(r);
    }
    List<CreditView> mine(String owner) {
        return legacyList(credits.findTop1001ByOwnerKeyOrderBySubmittedAtDescIdDesc(owner));
    }
    List<CreditView> recentMine(String owner) {
        return credits.findTop10ByOwnerKeyOrderBySubmittedAtDescIdDesc(owner).stream().map(CreditView::of).toList();
    }
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public CreditPage minePage(String owner,int page,int size) {
        return CreditPage.of(credits.findAllByOwnerKeyOrderBySubmittedAtDescIdDesc(owner,checkedPage(page,size)));
    }
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public CustomerOverview overview(String owner) {
        var status=new EnumMap<CreditStatus,Long>(CreditStatus.class);
        for(var row:credits.ownerCounts(owner)) status.put((CreditStatus)row[0],((Number)row[1]).longValue());
        return new CustomerOverview(new StatusCounts(count(status,CreditStatus.PENDING),
            count(status,CreditStatus.ACCEPTED),count(status,CreditStatus.REJECTED)),
            credits.findTop4ByOwnerKeyOrderBySubmittedAtDescIdDesc(owner).stream().map(CreditView::of).toList());
    }
    private static long count(EnumMap<CreditStatus,Long> status,CreditStatus key) { return status.getOrDefault(key,0L); }
    private static List<CreditView> legacyList(List<CreditRequest> boundedRows) {
        if(boundedRows.size()>1000) throw bad("Trop de demandes pour cette ancienne route : utilisez la pagination");
        return boundedRows.stream().map(CreditView::of).toList();
    }
    private static PageRequest checkedPage(int page,int size) {
        if(page<0 || page>10000 || size<1 || size>100)
            throw bad("Pagination : page de 0 à 10000, taille de 1 à 100");
        return PageRequest.of(page,size);
    }
    CreditView one(String owner,String reference) {
        return credits.findByOwnerKeyAndReference(owner,reference).map(CreditView::of).orElseThrow(CreditWorkflow::missing);
    }
    CreditView decision(long id,String advisor,DecisionInput in) {
        if(in.status()==CreditStatus.PENDING || in.reason()==null ||
            in.reason().codePoints().allMatch(cp->Character.isWhitespace(cp)||Character.isSpaceChar(cp)))
            throw bad("Décision finale et motif requis");
        return tx.execute(s->{
            CreditRequest r=credits.locked(id).orElseThrow(CreditWorkflow::missing);
            if(r.status!=CreditStatus.PENDING) throw conflict("Cette demande a déjà reçu une décision");
            r.status=in.status(); r.decisionReason=in.reason().strip(); r.advisorId=advisor;
            r.decidedAt=clock.instant();
            outbox.decided(r);
            return CreditView.of(r);
        });
    }
    private record Period(Instant start,Instant end) {}
    private static Period period(LocalDate start,LocalDate end) {
        if(start!=null && end!=null && start.isAfter(end))
            throw bad("La date de début doit précéder la date de fin");
        LocalDate lower=LocalDate.of(1900,1,1), upper=LocalDate.of(9998,12,31);
        if((start!=null && (start.isBefore(lower) || start.isAfter(upper))) ||
           (end!=null && (end.isBefore(lower) || end.isAfter(upper)))) throw bad("Date hors limites");
        Instant a=(start==null?lower:start).atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant b=(end==null?upper:end).plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        return new Period(a,b);
    }
    List<CreditView> filtered(LocalDate start,LocalDate end) {
        var dates=period(start,end);
        return legacyList(credits.findTop1001BySubmittedAtGreaterThanEqualAndSubmittedAtLessThanOrderBySubmittedAtDescIdDesc(
            dates.start(),dates.end()));
    }
    private record DashboardSummary(Stats stats,ChannelCounts channels) {}
    private DashboardSummary summary(Period dates) {
        var status=new EnumMap<CreditStatus,Long>(CreditStatus.class);
        var channel=new EnumMap<SubmissionChannel,Long>(SubmissionChannel.class);
        for(var row:credits.dashboardCounts(dates.start(),dates.end())) {
            long n=((Number)row[2]).longValue();
            status.merge((CreditStatus)row[0],n,Long::sum);
            channel.merge((SubmissionChannel)row[1],n,Long::sum);
        }
        Double millis=credits.averageProcessingMillis(dates.start(),dates.end());
        var stats=new Stats(count(status,CreditStatus.PENDING),count(status,CreditStatus.ACCEPTED),
            count(status,CreditStatus.REJECTED),millis==null?null:millis/1000.0);
        return new DashboardSummary(stats,new ChannelCounts(channel.getOrDefault(SubmissionChannel.ANGULAR,0L),
            channel.getOrDefault(SubmissionChannel.TELEGRAM,0L)));
    }
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Stats stats(LocalDate start,LocalDate end) { return summary(period(start,end)).stats(); }

    // The filtered list, total count and all metrics are read from one DB snapshot.
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public AdvisorDashboard dashboard(LocalDate start,LocalDate end,int page,int size) {
        var requested=checkedPage(page,size);
        var dates=period(start,end);
        var summary=summary(dates);
        var rows=credits.findAllBySubmittedAtGreaterThanEqualAndSubmittedAtLessThanOrderBySubmittedAtDescIdDesc(
            dates.start(),dates.end(),requested);
        return new AdvisorDashboard(summary.stats(),summary.channels(),CreditPage.of(rows));
    }
    static ResponseStatusException missing() { return new ResponseStatusException(HttpStatus.NOT_FOUND,"Demande introuvable"); }
    static ResponseStatusException conflict(String message) { return new ResponseStatusException(HttpStatus.CONFLICT,message); }
    static ResponseStatusException bad(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST,message); }
}
