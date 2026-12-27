package ma.enset.security.credit;

import static ma.enset.security.credit.ApiData.*;
import static ma.enset.security.credit.CreditWorkflow.*;
import java.time.*;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
class TelegramWorkflow {
    private static final Duration LINK_TTL=Duration.ofMinutes(5);
    private static final Duration GRANT_TTL=Duration.ofMinutes(5);
    private static final int MAX_ATTEMPTS=5;
    private final LinkRepository links;
    private final GrantRepository grants;
    private final CreditWorkflow credits;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final String username, botKey;

    TelegramWorkflow(LinkRepository links,GrantRepository grants,CreditWorkflow credits,TransactionTemplate tx,Clock clock,
                     @Value("${ebank.telegram-bot-username}") String username,@Value("${ebank.bot-key}") String botKey) {
        this.links=links; this.grants=grants; this.credits=credits; this.tx=tx; this.clock=clock;
        this.username=username; this.botKey=botKey;
    }
    LinkIssued start(Identity.Owner owner) {
        if(!username.matches("[A-Za-z0-9_]{5,32}") || botKey.length()<32)
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Bot Telegram non configuré");
        try { return tx.execute(s->startLocked(owner)); }
        catch(DataIntegrityViolationException e) { throw conflict("Une association est déjà en cours ; réessayez"); }
    }
    private LinkIssued startLocked(Identity.Owner owner) {
        var link=links.lockOwner(owner.ownerKey()).orElseGet(TelegramLink::new);
        if(link.telegramUserId!=null) throw conflict("Révoquez d’abord l’association active");
        String token=Credentials.randomToken();
        link.clearPending(); link.ownerKey=owner.ownerKey(); link.customerId=owner.customerId();
        link.linkTokenHash=Credentials.sha256(token); link.expiresAt=clock.instant().plus(LINK_TTL);
        links.saveAndFlush(link);
        return new LinkIssued("https://t.me/"+username+"?start="+token,link.expiresAt);
    }
    LinkInfo info(String owner) {
        return links.findById(owner).map(this::state).orElseGet(TelegramWorkflow::unlinked);
    }
    LinkInfo infoByTelegram(long id) {
        return links.findByTelegramUserId(id).map(this::state).orElseGet(TelegramWorkflow::unlinked);
    }
    private static LinkInfo unlinked() { return new LinkInfo("UNLINKED",null,null); }
    private LinkInfo state(TelegramLink link) {
        if(link.telegramUserId!=null) return new LinkInfo("LINKED",link.telegramUserId,null);
        if(link.expiresAt!=null && link.expiresAt.isAfter(clock.instant())) return new LinkInfo("PENDING",null,link.expiresAt);
        return unlinked();
    }
    Redeemed redeem(RedeemInput in) {
        return tx.execute(s->{
            String digest=Credentials.sha256(in.token());
            TelegramLink l=links.lockToken(digest).orElseThrow(TelegramWorkflow::expired);
            if(l.linkTokenHash==null || !Credentials.constantEquals(l.linkTokenHash,digest)
                    || l.expiresAt==null || !l.expiresAt.isAfter(clock.instant())) throw expired();
            if(links.findByTelegramUserId(in.telegramUserId()).isPresent())
                throw conflict("Ce compte Telegram dispose déjà d’une association");
            String code=Credentials.code();
            l.linkTokenHash=null; l.pendingTelegramUserId=in.telegramUserId();
            l.codeHash=hashCodeForLink(l.ownerKey,code);
            return new Redeemed(code,l.expiresAt);
        });
    }
    LinkInfo confirm(String owner,String code) {
        try {
            LinkInfo result=tx.execute(s->{
                TelegramLink l=links.lockOwner(owner).orElseThrow(TelegramWorkflow::expired);
                if(l.codeHash==null || l.pendingTelegramUserId==null || l.telegramUserId!=null ||
                   l.expiresAt==null || !l.expiresAt.isAfter(clock.instant())) throw expired();
                if(!Credentials.constantEquals(l.codeHash,hashCodeForLink(owner,code))) {
                    if(++l.attempts>=MAX_ATTEMPTS) l.clearPending();
                    return null;
                }
                if(links.findByTelegramUserId(l.pendingTelegramUserId).isPresent())
                    throw conflict("Ce compte Telegram dispose déjà d’une association");
                l.telegramUserId=l.pendingTelegramUserId; l.bindingId=UUID.randomUUID().toString();
                l.clearPending();
                links.flush(); // The unique Telegram ID also handles concurrent claims.
                return state(l);
            });
            // Throw after the transaction so throttling is not rolled back.
            if(result==null) throw bad("Code de confirmation incorrect");
            return result;
        } catch(DataIntegrityViolationException e) { throw conflict("Ce compte Telegram dispose déjà d’une association"); }
    }
    void revoke(String owner) {
        tx.executeWithoutResult(s->links.lockOwner(owner).ifPresent(l->{
            l.telegramUserId=null; l.bindingId=null; l.clearPending();
        }));
    }
    GrantIssued grant(GrantInput in) { return grant(in,null); }
    GrantIssued grantForAi(AiGrantInput in) { return grant(in.grantInput(),in.bindingId()); }
    private GrantIssued grant(GrantInput in,String expectedBinding) {
        return tx.execute(s->{
            TelegramLink link=links.lockTelegram(in.telegramUserId()).orElseThrow(TelegramWorkflow::notLinked);
            if(expectedBinding!=null && !Credentials.constantEquals(expectedBinding,link.bindingId)) throw notLinked();
            String token=Credentials.hmac(botKey,"credit-grant-v1\0"+link.bindingId+"\0"+in.intentId());
            String key=Credentials.sha256(token);
            var existing=grants.findById(key);
            if(existing.isPresent()) {
                TelegramGrant old=existing.get();
                if(old.amount.compareTo(in.amount())!=0 || old.durationMonths!=in.durationMonths())
                    throw conflict("Cette confirmation a déjà été utilisée");
                if(old.creditReference==null && !old.expiresAt.isAfter(clock.instant())) throw expired();
                return new GrantIssued(token);
            }
            TelegramGrant g=new TelegramGrant();
            g.grantHash=key; g.ownerKey=link.ownerKey; g.bindingId=link.bindingId;
            g.telegramUserId=in.telegramUserId(); g.amount=in.amount(); g.durationMonths=in.durationMonths();
            g.expiresAt=clock.instant().plus(GRANT_TTL);
            grants.saveAndFlush(g);
            return new GrantIssued(token);
        });
    }
    CreditView useGrant(String token) {
        return tx.execute(s->{
            TelegramGrant g=grants.locked(Credentials.sha256(token)).orElseThrow(TelegramWorkflow::expired);
            TelegramLink link=links.lockTelegram(g.telegramUserId).orElseThrow(TelegramWorkflow::notLinked);
            if(!g.ownerKey.equals(link.ownerKey) || !g.bindingId.equals(link.bindingId)) throw notLinked();
            if(g.creditReference!=null) return credits.one(g.ownerKey,g.creditReference);
            if(!g.expiresAt.isAfter(clock.instant())) throw expired();
            CreditView credit=credits.submit(new Identity.Owner(link.ownerKey,link.customerId),
                new CreditInput(g.amount,g.durationMonths),SubmissionChannel.TELEGRAM,g.grantHash);
            g.creditReference=credit.reference();
            return credit;
        });
    }
    List<CreditView> list(long telegramId) {
        return tx.execute(s->credits.recentMine(links.lockTelegram(telegramId).orElseThrow(TelegramWorkflow::notLinked).ownerKey));
    }
    CreditView get(long telegramId,String reference) {
        return tx.execute(s->credits.one(links.lockTelegram(telegramId).orElseThrow(TelegramWorkflow::notLinked).ownerKey,reference));
    }
    // Binding rotates on every association; the new AI transport cannot use a
    // conversation or confirmation prepared for a revoked/reassigned identity.
    AiBinding aiBinding(long telegramId) {
        return tx.execute(s->links.lockTelegram(telegramId)
            .filter(l->l.bindingId!=null).map(l->new AiBinding("LINKED",l.bindingId))
            .orElseGet(()->new AiBinding("UNLINKED",null)));
    }
    private TelegramLink lockedBinding(long id,String binding) {
        TelegramLink link=links.lockTelegram(id).orElseThrow(TelegramWorkflow::notLinked);
        if(binding==null || !Credentials.constantEquals(binding,link.bindingId)) throw notLinked();
        return link;
    }
    List<CreditView> listForAi(long id,String binding) {
        return tx.execute(s->credits.recentMine(lockedBinding(id,binding).ownerKey));
    }
    CreditView getForAi(long id,String binding,String reference) {
        return tx.execute(s->credits.one(lockedBinding(id,binding).ownerKey,reference));
    }
    private String hashCodeForLink(String owner,String code) {
        return Credentials.hmac(botKey,"link-code-v1\0"+owner+"\0"+code);
    }
    private static ResponseStatusException notLinked() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN,"Association Telegram requise");
    }
    private static ResponseStatusException expired() {
        return new ResponseStatusException(HttpStatus.GONE,"Jeton ou code invalide ou expiré");
    }
}
