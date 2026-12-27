package ma.enset.security.ai;

import java.text.Normalizer;
import java.math.BigDecimal;
import java.util.*;
import java.util.regex.*;
import static ma.enset.security.ai.Contract.*;

/** Conservative deterministic gate: model may not invent a new financial intent or its values. */
final class CreditIntent {
    private CreditIntent(){}
    private static final Pattern NOUN=Pattern.compile("\\b(?:credit|pret|loan)\\b");
    // A noun ("demande de crédit", "loan request") alone is not execution intent.
    private static final Pattern NEW=Pattern.compile("\\b(?:prepare|preparer|demander|soumettre|deposer|obtenir|souhaite|voudrais|aimerais|veux|besoin|faire|fais|creer|cree|apply|want|would like|need|submit|prepare)\\b|\\b(?:je demande|i request)\\b|^(?:(?:demande|request) (?:un|une|a|my|the) )");
    private static final Pattern PROCESS_NOUN=Pattern.compile("\\b(?:credits?|prets?|loans?)\\b");
    private static final Pattern PROCESS_FR=Pattern.compile("^(?:(?:bonjour|salut)[, ]+)?(?:comment (?:fonctionn(?:e|ent)|se passe(?:nt)?|ca (?:marche|fonctionne)|faire|demander|deposer|soumettre|obtenir|proceder|connaitre|consulter|verifier|suivre|puis-je|dois-je|est-ce que|est (?:traitee?|examinee?)|sont (?:traitees?|examinees?))|quelles? (?:sont )?(?:les? )?(?:etapes|demarches|procedure|conditions)|quel est (?:le processus|le parcours|le fonctionnement)|(?:explique(?:-moi|z-moi)?|decris|decrivez)|(?:peux-tu|pouvez-vous|pourriez-vous|tu peux) (?:m['’]|me )?(?:expliquer|decrire|dire comment)|(?:je (?:veux|voudrais|souhaite)|j['’]aimerais) (?:comprendre|savoir|connaitre)|c['’]est quoi|qu['’]est-ce qu['’]).*");
    private static final Pattern PROCESS_EN=Pattern.compile("^(?:(?:hello|hi)[, ]+)?(?:how (?:does|do|can|should|to|is (?:a|the))|what (?:is|are) (?:the |a )?(?:process|steps|procedure|loan|credit|application)|(?:please )?(?:explain|describe)|(?:can|could|would) you (?:please )?(?:explain|describe|tell me how)|i (?:want|would like|need) to (?:understand|know)).*");
    private static final Pattern FOLLOW_FR=Pattern.compile("^(?:et )?(?:ensuite|apres|comment ca (?:marche|fonctionne)|quelles sont les etapes|explique(?:-moi)? (?:la suite|les etapes)|etapes suivantes|la (?:suite|confirmation|decision|notification))\\s*[?!.]*$");
    private static final Pattern FOLLOW_EN=Pattern.compile("^(?:and )?(?:then|what next|what happens next|how does it work|next steps|the (?:confirmation|decision|notification))\\s*[?!.]*$");
    enum Help { FR, EN }
    static Help processHelp(String message,Help previous){
        String query=normalize(message).replaceAll("\\s+"," ");
        if(PROCESS_NOUN.matcher(query).find()){
            boolean asksPersonalOutcome=query.matches(".*(?:mon|ma|mes|my) .*?(?:refus|reject|accept|approved|decision|motif|raison).*")
                &&query.matches("^(?:explique|decris|explain|describe|tell me).*");
            if(!asksPersonalOutcome&&PROCESS_FR.matcher(query).matches())return Help.FR;
            if(!asksPersonalOutcome&&PROCESS_EN.matcher(query).matches())return Help.EN;
        }
        if(previous!=null){
            if(FOLLOW_FR.matcher(query).matches())return Help.FR;
            if(FOLLOW_EN.matcher(query).matches())return Help.EN;
        }
        return null;
    }
    private static final Pattern READ=Pattern.compile("\\b(?:statut|status|acceptee?s?|accepted?|refusee?s?|refusal|rejected?|reject|approve|approved|decision|historique|history|combien|how many|derniere?s?|last|latest|motif|raison|why|notification[s]?|solde|balance|compte[s]?|account[s]?|a-t-elle)\\b");
        private static final Pattern NEGATED=Pattern.compile("\\b(?:ne\\s+(?:veux|souhaite|demande|demander|prepare|preparer)\\s+pas|n['’]ai\\s+pas\\s+besoin|pas\\s+de\\s+(?:credit|pret)|(?:do not|don't|dont|never)\\s+(?:request|apply|prepare|want|need)|no\\s+loan|annul(?:e|er)|cancel)\\b");
    private static final Pattern AMBIGUOUS=Pattern.compile("(?:[-−]\\s*\\d|\\d+\\s*(?:a|to|ou|or|et|and|[-–—])\\s*\\d+|\\b(?:entre|between)\\s+\\d+)");
    private static final Pattern AMOUNT=Pattern.compile("(?<![0-9])([0-9][0-9 .,'’]*?)\\s*(?:dhs?|mad|dirhams?)\\b");
    private static final Pattern BARE_AMOUNT=Pattern.compile("\\b(?:credit|pret|loan)\\s+(?:(?:de|of|for)\\s+)?([0-9][0-9 .,'’]*?)\\s+(?:sur|pour|over|for)\\b");
    private static final Pattern DURATION=Pattern.compile("(?<![a-z0-9.,])([0-9]{1,4}(?:[.,][0-9]{1,4})?|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|one|two|three|four|five|seven|eight|nine|ten|eleven|twelve)\\s*(mois|months?|ans?|annees?|years?)\\b(\\s+et\\s+demi(?:e)?\\b)?");
    // Never accept the tail of a fraction, compound number or spaced decimal.
    private static final Pattern DURATION_UNIT=Pattern.compile("\\b(?:mois|months?|ans?|annees?|years?)\\b");
    private static final Pattern DURATION_PREFIX=Pattern.compile("(?:^|\\b(?:sur|pour|over|for|pendant|during|de|of|duree|duration|est|mad|dhs?|dirhams?)\\b)\\s*[:=,]?\\s*$");
    private static final Pattern DURATION_END=Pattern.compile("\\s*[,.!?;]*\\s*(?:(?:merci|please|s'il vous plait|svp)[,.!?;\\s]*)?$");

    private static final Map<String,Integer> WORDS=Map.ofEntries(Map.entry("un",1),Map.entry("une",1),Map.entry("deux",2),Map.entry("trois",3),Map.entry("quatre",4),Map.entry("cinq",5),Map.entry("six",6),Map.entry("sept",7),Map.entry("huit",8),Map.entry("neuf",9),Map.entry("dix",10),Map.entry("onze",11),Map.entry("douze",12),Map.entry("one",1),Map.entry("two",2),Map.entry("three",3),Map.entry("four",4),Map.entry("five",5),Map.entry("seven",7),Map.entry("eight",8),Map.entry("nine",9),Map.entry("ten",10),Map.entry("eleven",11),Map.entry("twelve",12));

    record Seen(boolean newRequest,boolean readRequest,String amount,Integer months,boolean ambiguous) {
        boolean hasDetails(){return amount!=null||months!=null;}
        Draft complete(){return newRequest&&!readRequest&&amount!=null&&months!=null&&!ambiguous?Draft.validate(amount,months):null;}
    }
    static Seen inspect(String message){
        String s=normalize(message);
        boolean read=READ.matcher(s).find()||processHelp(message,null)!=null;
        boolean fresh=!read&&NOUN.matcher(s).find()&&NEW.matcher(s).find();
        String amount=null;Integer months=null;boolean ambiguous=NEGATED.matcher(s).find()||AMBIGUOUS.matcher(s).find();
        var matcher=AMOUNT.matcher(s);
        if(matcher.find()){
            amount=money(matcher.group(1));
            ambiguous|=amount==null||matcher.find();
        }else{
            matcher=BARE_AMOUNT.matcher(s);
            if(matcher.find()){amount=money(matcher.group(1));ambiguous|=amount==null||matcher.find();}
            else if(s.matches("[0-9][0-9 .,'’]*")) amount=money(s);
        }
        Matcher d=DURATION.matcher(s);
        if(d.find()){
            String text=d.group(1),unit=d.group(2);
            boolean half=d.group(3)!=null;
            boolean bounded=DURATION_PREFIX.matcher(s.substring(0,d.start())).find()
                && DURATION_END.matcher(s.substring(d.end())).matches()
                && DURATION_UNIT.matcher(s).results().count()==1;
            ambiguous|=!bounded;
            try{
                BigDecimal duration=text.matches("[0-9]+(?:[.,][0-9]+)?")?new BigDecimal(text.replace(',','.')):BigDecimal.valueOf(WORDS.get(text));
                boolean inMonths=unit.equals("mois")||unit.startsWith("month");
                if(inMonths && (half||text.matches(".*[.,].*"))) throw new IllegalArgumentException("Fractional month notation is unsupported");
                if(half) {
                    if(text.matches(".*[.,].*")) throw new IllegalArgumentException("Mixed fractional year notation");
                    duration=duration.add(new BigDecimal("0.5"));
                }
                int n=(inMonths?duration:duration.multiply(BigDecimal.valueOf(12))).intValueExact();
                months=n>=1&&n<=600?n:null;
            }catch(RuntimeException ex){months=null;}
            ambiguous|=months==null||d.find();
        }else if(DURATION_UNIT.matcher(s).find()){ambiguous=true;}
        // Multiple undeclared quantities or mixed read / write wording are never prepared automatically.
        return new Seen(fresh,read,amount,months,ambiguous);
    }
    static boolean bareNumeric(String raw){return normalize(raw).matches("[0-9][0-9 . ,]*");}
    static Integer bareMonths(String raw){
        String value=normalize(raw);
        if(!value.matches("[0-9]{1,3}"))return null;
        int n=Integer.parseInt(value);return n>=1&&n<=600?n:null;
    }
    static String normalize(String s){
        return Normalizer.normalize(s,Normalizer.Form.NFD).replaceAll("\\p{M}","").toLowerCase(Locale.ROOT)
            .replace('\u00a0',' ').replace('\u202f',' ').strip();
    }
    private static String money(String raw){
        String s=raw.strip().replace('’','\'');
        try{
            if(s.matches("[0-9]+(?:[.,][0-9]{1,2})?")) s=s.replace(',','.');
            else if(s.matches("[0-9]{1,3}(?:[ '][0-9]{3})+(?:[.,][0-9]{1,2})?")) s=s.replace(" ","").replace("'","").replace(',','.');
            else if(s.matches("[0-9]{1,3}(?:\\.[0-9]{3})+(?:,[0-9]{1,2})?")) s=s.replace(".","").replace(',','.');
            else if(s.matches("[0-9]{1,3}(?:,[0-9]{3})+(?:\\.[0-9]{1,2})?")) s=s.replace(",","");
            else return null;
            BigDecimal n=new BigDecimal(s);
            if(n.signum()<=0||n.compareTo(new BigDecimal("999999999999.99"))>0)return null;
            return n.setScale(2).toPlainString();
        }catch(RuntimeException ex){return null;}
    }
}
