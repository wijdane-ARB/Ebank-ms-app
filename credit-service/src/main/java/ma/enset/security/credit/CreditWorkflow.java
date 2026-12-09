package ma.enset.security.credit;

import static ma.enset.security.credit.ApiData.*;
import java.time.*;
import java.util.List;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
class CreditWorkflow {
    private final CreditRepository credits;
    private final TransactionTemplate tx;
    private final Clock clock;

    CreditWorkflow(CreditRepository credits,TransactionTemplate tx,Clock clock) {
        this.credits=credits; this.tx=tx; this.clock=clock;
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
        return CreditView.of(credits.saveAndFlush(r));
    }
    private CreditView samePayload(CreditRequest r,CreditInput in) {
        if(r.amount.compareTo(in.amount())!=0 || r.durationMonths!=in.durationMonths())
            throw conflict("Cette clé a déjà été utilisée pour des données différentes");
        return CreditView.of(r);
    }
    List<CreditView> mine(String owner) {
        return credits.findAllByOwnerKeyOrderBySubmittedAtDescIdDesc(owner).stream().map(CreditView::of).toList();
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
            return CreditView.of(r);
        });
    }
    List<CreditView> filtered(LocalDate start,LocalDate end) {
        if(start!=null && end!=null && start.isAfter(end))
            throw bad("La date de début doit précéder la date de fin");
        LocalDate lower=LocalDate.of(1900,1,1), upper=LocalDate.of(9998,12,31);
        if((start!=null && (start.isBefore(lower) || start.isAfter(upper))) ||
           (end!=null && (end.isBefore(lower) || end.isAfter(upper)))) throw bad("Date hors limites");
        Instant a=(start==null?lower:start).atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant b=(end==null?upper:end).plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        return credits.findAllBySubmittedAtGreaterThanEqualAndSubmittedAtLessThanOrderBySubmittedAtDescIdDesc(a,b)
                      .stream().map(CreditView::of).toList();
    }
    Stats stats(LocalDate start,LocalDate end) {
        var items=filtered(start,end);
        long pending=0,accepted=0,rejected=0; double seconds=0;
        for(var item:items) {
            switch(item.status()) {
                case PENDING -> pending++;
                case ACCEPTED -> accepted++;
                case REJECTED -> rejected++;
            }
            if(item.decidedAt()!=null) seconds+=Duration.between(item.submittedAt(),item.decidedAt()).toMillis()/1000.0;
        }
        return new Stats(pending,accepted,rejected,accepted+rejected==0?null:seconds/(accepted+rejected));
    }
    static ResponseStatusException missing() { return new ResponseStatusException(HttpStatus.NOT_FOUND,"Demande introuvable"); }
    static ResponseStatusException conflict(String message) { return new ResponseStatusException(HttpStatus.CONFLICT,message); }
    static ResponseStatusException bad(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST,message); }
}
