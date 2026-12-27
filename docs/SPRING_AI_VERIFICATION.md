# E-Bank Assistant — rapport de validation (27 décembre 2026)


> **Rapport historique de la version 164 tests / Agent `0464180`.** Les résultats restent traçables à l'image et au code ci-dessous ; ils ne remplacent pas la recette de stabilisation ultérieure. Voir le [rapport de stabilisation actuel](FINAL_STABILIZATION_REPORT.md) : code figé `92847ecf`, 186 tests réussis, images source/archive au JAR identique, pannes finales All EXIT 0, validation web et bancaire. Le retest contextuel final et la restauration du 27 décembre sont validés dans ce rapport de stabilisation (18:33:37 UTC). La recette réseau du bot Telegram sur le candidat reste non exécutée.

## Décision de livraison

**Candidat local révisable : recette Docker/web/bancaire PASS; Telegram externe non validé : accès Desktop expiré. Pas d'autorisation de remplacer le déploiement principal.** Branche `feature/spring-ai-banking-agent` issue de `a566848`. `main` distant vérifié initialement à `e4b55a7`; aucune publication. Le daemon a été repris sur autorisation; les 13 services officiels, les ports 4200/28090 et les données historiques demeurent préservés. Sept images sources modifiées construites; pile QA 14 services sur 14500/28500 et six volumes dédiés. Agent final code `0464180`, image `sha256:42354ae5a7cbe32c949dca9f1a2ebcdc4cc107aa7f8c3b18084c096f789812c6`. Les tests et preuves ci-après concernent uniquement des données fictives.

## Tests exécutés (pas de décompte double)

| Module | Réussis | Ignorés | Provenance |
|---|---:|---:|---|
| ai-agent-service | 36 | 0 | JUnit : 31 tests dialogue/sécurité et 5 HTTP MockMvc; Java 21.0.9 / Maven 3.9.16, `mvn -o -B -ntp clean verify`. JAR SHA-256 `2F3FD3FE8212DD171E06AEA63958141247762EDCF386C1217EF087786363CE95`. |
| Credit Service | 18 | 0 | 17 tests initiaux H2/contrats, plus migration réelle PostgreSQL fraîche et jetable PASS. Liaison Telegram atomique, réassociation, grant sans insertion, rejet clé incorrecte. |
| Gateway | 4 | 0 | Routes exactes, HTTP 401, chemins internes interdits, OpenAPI protégé; `mvn -o verify`. |
| Ebank Service | 8 | 0 | OpenFeign 5.0.4, six tests HTTP loopback et deux régressions, pas de redirect/retry, JWT et isolation, timeouts. |
| Customer Service | 16 | 0 | Régression onboarding/digital access; JDK21, H2. |
| Eureka Discovery | 1 | 0 | Démarrage contexte testé hors ligne. |
| Notification Service | 5 | 0 | 4 tests existants et PostgreSQL réel jetable : idempotence PASS. |
| Angular | 48 | 0 | 32 historiques + 16 assistant, dont verrouillage après résultat incertain; typecheck et build production Node 22.24.0 passés. |
| Python MCP | 7 | 0 | JWT RSA fictifs, appels JSON-RPC sur vrai transport Streamable HTTP/ASGI et aval simulé. Connexion loopback SDK 2025-11-25, 12 outils. |
| Telegram | 21 | 0 | 9 historiques et 12 tests supplémentaires, dont dispatch indépendant par utilisateur et limites de concurrence; vrai MCP socket loopback, aucun polling réseau externe. |
| **Total** | **164** | **0** | 0 échec des suites finales. Les deux tests PostgreSQL initialement ignorés ont été exécutés séparément sur une base fraîche jetable, sans doubler les totaux. |

## Tests réels, distinction stricte

1. **Ollama local** : Qwen2.5:7b, digest `845dbda0ea48ed749caafd9e6037047aa19acfcfd82e704d7ca97d631a0b697e`. Vrai appel `/api/chat` outil fictif `demo_add(7,5)` passé, 45,183 ms à froid.
2. **Vrai Spring AI + MCP, aval simulé** : service Java port 18865, Python MCP 18862, vrai Qwen; JWT RSA de fixture, statut OK, 100,01 MAD / un compte; 83,27 s CPU, deux lectures mockées, zéro soumission. JAR initial `495896500A91D2D0B069D9C36DE25DED33404C9C969827031D6AA39930BF3714`. Arrêt des deux processus confirmé. Voir `ai-agent-service/VERIFICATION.md`.
3. **Vraies APIs bancaires, identité de fixture / H2, pas Docker** : Customer-Service (JAR exact onboarding), Ebank-Service OpenFeign, Credit-Service, Gateway, Spring AI Agent et MCP Python réellement démarrés sur six ports loopback distincts, données fictives. Autorité JWT RSA de fixture séparée, pas de Keycloak. Le premier scénario de recette échouait sur la gestion d'un HTTP 401 sans corps du script; corrigé sans changement d'application. Le deuxième a validé JWT, Gateway, OpenAPI et vrai solde de 22 950 MAD via Spring AI/Qwen/MCP (7,56 s) mais la demande suivante en contexte était mal routée (status OK, pas de résumé). **Aucune insertion**. Correction : traiter `DEMANDE ACTUELLE`, filtrer les outils autorisés, valider indépendamment le montant et la durée exprimés, rejeter ambiguïté/négation et les valeurs différentes; le modèle doit toujours appeler l'outil MCP de préparation. Six tests additionnels, total 27/27. Nouvelle recette avec JAR final **PASS**, voir les résultats consolidés ci-dessous.
4. **Docker réel : PASS web/bancaire et reprise.** Les sept images changées ont été reconstruites depuis les sources; 14 services permanents démarrés (sondes configurées healthy), init Kafka code 0, seules les interfaces QA 14500/28500 exposées, six volumes propres. Keycloak QA avec bootstrap et délégation limitée, vrais PostgreSQL, Kafka, Angular et passerelle ont été utilisés. La recette Telegram externe reste distincte et bloquée par l'expiration de l'autorisation Desktop; son préflight dédié est PASS. Voir les résultats intégrés ci-dessous, et ne pas confondre les versions d'image du premier démarrage et du correctif final.

5. **OpenAI** : option build/runtime préparée, starter/modèle téléchargés depuis Maven Central; compilation complète optionnelle interrompue pour privilégier le local. Aucun appel externe ni clé OpenAI. **Non validé en live.**

## Recette hôte finale — PASS (JAR contextualisé)

Dossier de recette isolé `D:\E-Bank-Spring-AI-QA-20261227\host-live-c3353fff`, script `tests/ai_host_live_qa.py`, SHA-256 `01A120DF95F661989DC15D46F5401D30AA0AFBB7E500D7FD707222FD256CC3C6`. Modèle local Qwen2.5:7b, vrai Spring AI ChatClient, vrai MCP Streamable HTTP, Gateway, Customer-Service, Ebank-Service/OpenFeign et Credit-Service effectivement démarrés; tous les services et le serveur JWKS de fixture ont été arrêtés après le test. Aucune connexion Docker, Keycloak, Kafka, Telegram réseau ou fournisseur externe. Toutes les données sont inventées dans trois bases H2 séparées.

| Étape | Résultat réel |
|---|---|
| 6 composants en loopback | PASS santé; JWT cryptographiquement vérifié par une autorité **de fixture**, Gateway interdit sans token, route interne inaccessible, OpenAPI réel protégé. |
| Solde client / comptes | PASS : 22 950 MAD, 2 comptes, via les vraies APIs bancaires et MCP; Qwen 60,73 s. |
| Préparer 1 250 DH / 6 mois | PASS statut `NEEDS_CONFIRMATION`, résumé exact, aucun crédit inséré; 29,77 s. |
| Autre client tente de confirmer, puis annulation du propriétaire | PASS refus croisé, aucune insertion. |
| Préparer 2 300 DH / 12 mois | PASS statut `NEEDS_CONFIRMATION`, résumé exact, aucun crédit avant bouton; 17,72 s. |
| Confirmation explicite via REST | PASS vrai crédit H2 créé, vraie référence, rejeu exact retourne même référence et aucun doublon. Autre client ne voit pas la demande. |
| Décision | PASS décision réellement effectuée via API conseiller autorisée, état accepté conservé; l'IA n'a jamais pris de décision. |
| Conseiller | PASS agrégats réels pending/accepted/rejected/total via MCP, Qwen 42,69 s. |
| Gestionnaire | PASS agrégats réels du portefeuille via MCP, Qwen 43,56 s, aucune identité nominative renvoyée au modèle. |
| Session | PASS effacement de session puis confirmation historique refusée. |
| Outbox après arrêt des services | PASS 1 crédit persistant, 2 événements uniques (1 `CREDIT_CREATED`, 1 `CREDIT_DECIDED`). **Kafka non démarré**, aucune revendication de publication ou notification sur ce test. |

Rapport agrégé seulement : `docs/evidence/ai-host-live-result.json` et `ai-host-outbox-aggregate.txt`. Les jetons, clés privées, bases et références de crédit ne sont pas inclus.

## Correctifs de durée, latence et résilience - vérifiés en loopback puis hors ligne

Commit de code `53964af`, mesures agrégées originales `a9393e9` dans [qa/evidence](../ai-agent-service/qa/evidence). Les véritables Spring AI ChatClient, Qwen et MCP ont été utilisés sur deux processus isolés (18865/18862), avec des APIs bancaires aval simulées et des JWT fictifs. Il ne s'agit pas de Keycloak/Docker ni des données du portail officiel.

| Scénario | Durée (s) | Résultat |
|---|---:|---|
| Solde fictif, modèle absent observé avant appel | 69,136 | OK |
| Solde fictif, modèle résident | 7,693 | OK |
| Solde fictif, modèle résident | 7,580 | OK |
| 1250 DH / 1,5 ans | 46,668 | Récapitulatif exact 1250.00 / 18 mois |
| 2300 DH sans durée | 0,044 | CLARIFY, aucun appel modèle |
| Réponse numérique seule « 18 » | 22,570 | Récapitulatif exact 2300.00 / 18 mois |
| 1250 DH / 1,5 mois | 0,024 | CLARIFY, aucune préparation |

**7/7 cas passés**, zéro soumission, zéro crédit créé (6 appels aval simulés). Qwen2.5:7b digest connu, contexte observé 4096, 5 069 917 388 octets de mémoire modèle, VRAM 0 (CPU). Médiane des deux mesures du solde chaud = 7,6365 s. Échantillon réduit, chargement et cache OS non contrôlés, constructions Docker concurrentes : aucune revendication de gain causal. Les deux processus QA ont été terminés, Ollama laissé disponible.

Le parseur convertit les années décimales en mois entiers exacts et refuse mois fractionnaires, valeurs non positives, ambiguïtés et nouvelles demandes niées. Le montant partiel est conservé uniquement lorsqu'une réponse numérique non ambiguë complète une durée manquante; une nouvelle demande explicite efface les champs précédents. Aucun crédit ne part sans confirmation distincte. Angular conserve le verrou d'incertitude même sur 2xx si l'état n'est pas un reçu vérifié. Telegram conserve un seul poller, une file bornée de 100 mises à jour, 16 travailleurs utilisateur, quatre places chat IA et quatre places d'actions IA réservées; la capacité de polling et des commandes classiques est séparée de celle de l'inférence. Ces corrections ont été vérifiées par les suites actualisées ci-dessus; la nouvelle interface et ces limites doivent encore être exercées dans la pile intégrée.

## Recette intégrée Docker réelle - résultat web/bancaire

| Contrôle | Résultat et preuve |
|---|---|
| Construction source et démarrage | PASS 7 images changées, Angular reconstruit après correction du verrou incertain; 14 permanents et init Kafka exit 0, sondes configurées healthy, aucun OOM au relevé. [Démarrage initial](evidence/ai-docker-startup-20261227.txt); l'image de l'agent a ensuite été remplacée par le correctif final `0464180` (SHA ci-dessus). |
| Authentification et rôles | PASS navigateur et vraies API Gateway/Keycloak : CLIENT (solde/comptes, propre historique/statut), CONSEILLER (agrégats), ADMIN (portefeuille), refus anonymes/inter-rôles, isolation, confirmation étrangère refusée, logout et annulation/rejeu vérifiés. Les tests ne donnent jamais de pouvoir de décision au modèle. |
| Onboarding | PASS Keycloak réel, identité créée CLIENT seulement dans le groupe délégué, compte bancaire créé, mot de passe initial à changer, rattachement sûr, injection/duplication/inter-rôles refusés, isolation, demande Angular puis décision conseiller et notification Kafka. Activation d'un client existant sans recréation, liaison Telegram backend fictive et soumission MCP interne idempotente, panne IdP et reprise PASS. |
| Persistance H2 | La première lecture de persistance après redémarrage a renvoyé HTTP 503. Retest **lecture seule** après readiness : PASS, 5 clients et 5 comptes, empreinte canonique identique, propriétaires et identités inchangés; aucune écriture lors du retest. Pas d'effacement de cette première anomalie transitoire. |
| IA → crédit → Kafka/PostgreSQL | PASS préparation véritable (exacte, zéro insertion préalable), confirmation et rejeu = une ligne unique. Broker arrêté : crédit commis et outbox pending; reprise broker : création publiée avec référence comme clé. Consommateur arrêté : décision enregistrée, Kafka durable, zéro notification à cet instant; redémarrage : notification propriétaire récupérée, accès autre client interdit. Rejeu exact : lag groupe 0, une seule notification DB/API/UI. Redémarrage DB/service de notification et service/DB crédit : empreintes canoniques et référence acceptée inchangées. |
| MCP notifications direct | PASS vrai Authorization Code + PKCE, HTTP 200 en MCP/notification privée, tableau vide puis non vide; égalité exacte des champs autorisés sur l'unique enregistrement fictif. |
| Dépendance MCP indisponible | PASS `UNAVAILABLE` en 28,525 s, aucune carte/aucun brouillon, banque ordinaire disponible. |
| Fournisseur Ollama inaccessible | Première tentative après redémarrage agent : HTTP 503 transitoire. Retest après douze sondes de readiness authentifiées en lecture seule : PASS `OFFLINE` 2,459 s, zéro donnée/brouillon et banque ordinaire disponible. Agent rétabli healthy; le modèle hôte partagé n'a jamais été arrêté. |
| Tests PostgreSQL isolés | PASS migration fraîche et idempotence notifications dans une base jetable, 2/2, conteneur temporaire auto-supprimé sans volume persistant. Aucun accès aux données officielles ou QA existantes. |
| Telegram externe | Préflight du bot dédié : getMe, aucun webhook, aucune mise à jour en attente PASS. Test réseau/chat non exécuté : autorisation Telegram Desktop expirée; ne pas assimiler le MCP interne et l'association fictive à un succès réseau. |

Sources : [récapitulatif régression](evidence/ai-live-regression-20261227.txt), [pannes contrôlées et PostgreSQL réel](evidence/ai-dependency-outages-and-pg-tests-20261227.txt), `ebank-angular/qa/assistant-browser.cjs`, `tests/kafka-recovery.cjs`, `scripts/Test-AiDependencyOutage.ps1`. Données bancaires fictives exclusivement.

### Défaillance contextuelle notifications : reproduction, correctif, validation réelle

Les comptes, l'historique et le statut d'une référence précise fonctionnaient en navigateur, mais « Mes notifications » après d'autres tours renvoyait `UNAVAILABLE` de façon répétée, dont un essai à 50,808 s. Le MCP réel fonctionnait directement en données vides et non vides. Le défaut se situait donc dans le chemin conversationnel, sans preuve instrumentée de l'argument exact défectueux avant correction.

Correctif `0464180` : pour une intention de lecture explicite et un outil connu, transmettre uniquement le tour courant, sans l'historique précédent; pour statut explicite, référence saisie exacte obligatoire, jamais inventée à partir de l'historique. Les outils sans paramètres n'acceptent que l'objet vide ou une représentation réellement absente/vide/nulle; tableaux, scalaires, champs supplémentaires et contenus JSON adjacents restent interdits. Préparation et confirmation conservent leurs validations strictes. Diagnostics QA optionnels par liste fermée : nom d'outil, étape, forme/nombre de champs et catégorie d'expiration du JWT, sans prompt, argument, identifiant, jeton, donnée bancaire ni exception brute; désactivés par défaut.

| Retest navigateur final (image finale) | Temps | Vérification |
|---|---:|---|
| Notifications non vides, nouvelle session | 15,514 s | PASS égalité exacte référence/statut/canal/date et nombre avec API propriétaire |
| Statut de la référence explicitement saisie, même session | 53,245 s | PASS référence/statut exacts |
| Notifications après le statut, même session | 23,871 s | PASS données persistées non vides et exactes, aucun brouillon ni écriture |

[Preuve du retest final incluant traces expurgées](evidence/ai-notification-focused-20261227.txt). Cela vérifie le correctif sur ces cas précis; les temps CPU réels varient fortement selon le tour et la charge. Aucun objectif de latence de production ni généralisation à toutes les formulations n'est démontré.

## Conformité académique

Source officielle historique : [Projet E-Bank - Suite et Version Finale, Pr. Mohamed Youssfi](https://classroom.google.com/c/ODg2Mjg0NzYwODI4/a/OTAyODI4NjIyMjU1/details). Référence de conformité déjà validée : `docs/ACADEMIC_RELEASE_REVIEW.md` et `docs/SECURE_ONBOARDING_VERIFICATION.md`.

| Exigence / extension | État scientifique pour la nouvelle branche |
|---|---|
| Architecture microservices, Eureka, Gateway, Angular, Keycloak | PASS vrai Docker, 14 services QA, trois rôles navigateur, Keycloak, Gateway/Eureka; application officielle inchangée. |
| OpenFeign | Implémenté et testé indépendamment, commit `11483d7`. |
| Spring AI ChatClient + Ollama + MCP | Implémenté; inférence et MCP réels attestés; le modèle sélectionne des outils, pas un système de décision. |
| Authenticated REST, Swagger, Postman | PASS OpenAPI sécurisé en fixture et routes réelles Gateway/Keycloak; collection Postman sans secrets. |
| Solde / comptes propres | PASS vrais comptes, historique, statut et notifications dans le navigateur QA, données comparées aux APIs propriétaires. |
| Crédit web préparé et confirmé explicitement | Contrat et tests 36/36; PASS recette hôte et Docker réels, préparation, annulation, confirmation/rejeu, une seule ligne de crédit. |
| Telegram commandes et chat privé | 21/21 tests Python; réassociation atomique + binding, dispatch borné et indépendance des utilisateurs testés; préflight réseau du bot QA dédié PASS; chat externe non exécuté (autorisation Desktop expirée). |
| Kafka outbox, décision, notification et persistance | PASS crédit créé par IA, outbox broker en panne/reprise, décision/consommateur arrêté, notification récupérée, rejeu idempotent et PostgreSQL persistant. |
| Isolation, expiration, logout, résilience | Tests des contrats, rôle, identités, états, erreur/offline; deux circuit breakers Resilience4j distincts et timeouts; aucun retry financier automatique. PASS navigateur et pannes contrôlées MCP/Ollama/IdP, readiness et reprise; charge prolongée non validée. |
| Documentation et démonstration | README FR, Mermaid, guide/rollback, scénario et collection préparés; preuves réelles web et agrégats documentés; 27 captures réelles QA et démo vidéo web vérifiée; preuve externe Telegram manquante. |

## Limitations et décision humaine minimale

1. **GO académique local sur le périmètre web/bancaire validé; extension Telegram externe à terminer.** Pile candidate isolée, 14 services; aucune décision de déploiement officiel, publication ou fusion n'est prise. Utiliser exclusivement `ebank-spring-ai-qa` et ne jamais supprimer un volume pour cette recette.
2. **CPU, non SLA.** Le modèle local ne garantit pas une réponse rapide ni un bon routage sur toutes les formulations. Le solde de fixture chaud est autour de 7,6 s, mais le navigateur réel a donné 15,514 à 53,245 s sur les lectures ciblées et certaines préparations locales jusqu'à 46,668 s. Les mesures ne prouvent ni débit ni gain causal; un modèle/accélérateur différent nécessiterait sa propre validation. Au démarrage, laisser les services atteindre la readiness authentifiée.
3. **Telegram.** Bot réseau dédié, jamais deux pollers pour le même token. Préflight PASS; terminer la recette externe puis vérifier restauration et état officiel avant d'en déclarer le succès. [Guide Telegram](TELEGRAM_AI_LIVE_QA.md). Aucune intégration Discord.
4. **Production bancaire publique : NO-GO.** TLS de production, gestion des secrets, audit de sécurité et conformité, haute disponibilité, limitations réseau et tests de charge à traiter. OpenAI non activé/non appelé, profil optionnel non validé. Aucune donnée bancaire réelle utilisée.
5. Publier ou remplacer l'application officielle seulement après revue et autorisation distincte. L'ancien dossier, les sauvegardes, les 13 services et les volumes préexistants restent préservés; aucune fusion/push/déploiement réalisé.

## Clôture vérifiée et limite Telegram externe

Le préflight du bot de recette dédié a confirmé getMe, absence de webhook et zéro update en attente. L'autorisation de contrôle Telegram Desktop a expiré; aucun message privé réel, aucune association à ce bot et aucune demande de crédit Telegram externe n'ont été exécutés pour cette extension. L'activation complète du poller n'est pas attestée. Le token était vide lors du contrôle final. Les 21 tests Python, la preuve réelle MCP interne et la notification Kafka n'établissent pas à eux seuls le succès externe. La seule validation restante est d'autoriser à nouveau l'accès Desktop et de terminer la recette dédiée avec un compte fictif, selon le guide.

À 15:58:29 UTC, arrêt vérifié des 14 services QA, conservation des six volumes; 20/20 conteneurs non liés restaurés exactement à leur état running, 3 conteneurs Airflow initialement pausés préservés, 13 services officiels running. HTTP 200 réel sur localhost:4200 après restauration. Aucune suppression de volume, aucun push, merge ni remplacement de l'application officielle. Voir [preuve de restauration](evidence/ai-qa-restoration-20261227.txt).

## Démonstration visuelle livrée

Le fichier `Ebank_Spring_AI_Demo_Silent_Final.mp4` dure 2 min 22,133 s, H.264 1440×950, 15 images/s, 2 132 images intégralement décodées. 15 scènes capturées réellement en navigateur QA : solde, préparation/annulation/confirmation du crédit, mode sombre/mobile, comptes/historique, notifications finales avant/après référence, conseiller/gestionnaire, indisponibilités MCP et fournisseur. Aucun son, sous-titre, écran de connexion, contenu factice rendu ni conversation Telegram externe. Les longues attentes sont raccourcies au montage; ne pas utiliser cette vidéo pour mesurer la latence. Les résultats et la provenance sont explicitement distingués des premières captures antérieures au correctif final de notification. SHA-256 `20386bc64dcd59a73deb5a87d73a85eed7428ac28558788f3b9ea8cddb95b61b`. La vidéo, le manifeste de provenance et l'inventaire des scènes sont fournis avec l'archive de revue.
