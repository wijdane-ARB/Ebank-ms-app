# E-Bank Assistant — rapport de validation (27 décembre 2026)

## Décision de livraison

**Candidat local révisable. Pas d'autorisation de remplacer le déploiement principal.** L'extension est autonome sur `feature/spring-ai-banking-agent`, à partir de `a566848` (onboarding sécurisé). `main` distant vérifié à `e4b55a7`; aucune publication. Le déploiement officiel et les données précédentes sont conservés; Docker Desktop était manuellement en pause au début de cette intervention; la reprise a ensuite été autorisée. La construction source et la recette Docker/Keycloak/Kafka/Telegram réseau et les captures Angular live sont des jalons distincts; le démarrage Keycloak QA est déjà vérifié, la validation intégrée finale reste en cours. Ne pas présenter une capture de fixture ni des tests unitaires comme une recette officielle.

## Tests exécutés (pas de décompte double)

| Module | Réussis | Ignorés | Provenance |
|---|---:|---:|---|
| ai-agent-service | 31 | 0 | JUnit : 26 tests dialogue/sécurité et 5 HTTP MockMvc; Java 21.0.9 / Maven 3.9.16, `mvn -o -B -ntp clean verify`. JAR SHA-256 `407AB337D9C6F6CFE12C4C3AE18C9D36B554783BDBBD09D832B6A2A49F6900F7`. |
| Credit Service | 17 | 1 | Tests H2 (dont nouvelle liaison Telegram atomique, réassociation, grant sans insertion, rejet clé incorrecte). Test PostgreSQL réel ignoré faute de serveur QA. |
| Gateway | 4 | 0 | Routes exactes, HTTP 401, chemins internes interdits, OpenAPI protégé; `mvn -o verify`. |
| Ebank Service | 8 | 0 | OpenFeign 5.0.4, six tests HTTP loopback et deux régressions, pas de redirect/retry, JWT et isolation, timeouts. |
| Customer Service | 16 | 0 | Régression onboarding/digital access; JDK21, H2. |
| Eureka Discovery | 1 | 0 | Démarrage contexte testé hors ligne. |
| Notification Service | 4 | 1 | Tests existants H2; test PostgreSQL réel ignoré. |
| Angular | 48 | 0 | 32 historiques + 16 assistant, dont verrouillage après résultat incertain; typecheck et build production Node 22.24.0 passés. |
| Python MCP | 7 | 0 | JWT RSA fictifs, appels JSON-RPC sur vrai transport Streamable HTTP/ASGI et aval simulé. Connexion loopback SDK 2025-11-25, 12 outils. |
| Telegram | 21 | 0 | 9 historiques et 12 tests supplémentaires, dont dispatch indépendant par utilisateur et limites de concurrence; vrai MCP socket loopback, aucun polling réseau externe. |
| **Total** | **157** | **2** | 0 échec final des suites énumérées. Les tests ignorés ne sont pas déclarés réussis. |

## Tests réels, distinction stricte

1. **Ollama local** : Qwen2.5:7b, digest `845dbda0ea48ed749caafd9e6037047aa19acfcfd82e704d7ca97d631a0b697e`. Vrai appel `/api/chat` outil fictif `demo_add(7,5)` passé, 45,183 ms à froid.
2. **Vrai Spring AI + MCP, aval simulé** : service Java port 18865, Python MCP 18862, vrai Qwen; JWT RSA de fixture, statut OK, 100,01 MAD / un compte; 83,27 s CPU, deux lectures mockées, zéro soumission. JAR initial `495896500A91D2D0B069D9C36DE25DED33404C9C969827031D6AA39930BF3714`. Arrêt des deux processus confirmé. Voir `ai-agent-service/VERIFICATION.md`.
3. **Vraies APIs bancaires, identité de fixture / H2, pas Docker** : Customer-Service (JAR exact onboarding), Ebank-Service OpenFeign, Credit-Service, Gateway, Spring AI Agent et MCP Python réellement démarrés sur six ports loopback distincts, données fictives. Autorité JWT RSA de fixture séparée, pas de Keycloak. Le premier scénario de recette échouait sur la gestion d'un HTTP 401 sans corps du script; corrigé sans changement d'application. Le deuxième a validé JWT, Gateway, OpenAPI et vrai solde de 22 950 MAD via Spring AI/Qwen/MCP (7,56 s) mais la demande suivante en contexte était mal routée (status OK, pas de résumé). **Aucune insertion**. Correction : traiter `DEMANDE ACTUELLE`, filtrer les outils autorisés, valider indépendamment le montant et la durée exprimés, rejeter ambiguïté/négation et les valeurs différentes; le modèle doit toujours appeler l'outil MCP de préparation. Six tests additionnels, total 27/27. Nouvelle recette avec JAR final **PASS**, voir les résultats consolidés ci-dessous.
4. **Docker réel, état intermédiaire** : Docker Desktop repris; validation Compose et guard QA passées, 14 services + init Kafka et 6 volumes indépendants prévus; ports 14500/28500 exclusivement localhost; 4200/28090 préservés. Keycloak QA a réellement démarré; le bootstrap d'onboarding isolé et les permissions à périmètre limité sont vérifiés, sans reconfigurer Keycloak officiel. Trois images sources ont été construites et Angular reconstruit; quatre builds Java sont en cours au point de rédaction. Pas encore de GO sur les 14 services ni les recettes Docker PostgreSQL/Kafka/navigateur/Telegram. Ne pas confondre la recette historique du 26/12 avec cette extension.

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

## Conformité académique

Source officielle historique : [Projet E-Bank - Suite et Version Finale, Pr. Mohamed Youssfi](https://classroom.google.com/c/ODg2Mjg0NzYwODI4/a/OTAyODI4NjIyMjU1/details). Référence de conformité déjà validée : `docs/ACADEMIC_RELEASE_REVIEW.md` et `docs/SECURE_ONBOARDING_VERIFICATION.md`.

| Exigence / extension | État scientifique pour la nouvelle branche |
|---|---|
| Architecture microservices, Eureka, Gateway, Angular, Keycloak | Source/contrats préservés, routes et tests unitaires validés; recette Docker complète à refaire. |
| OpenFeign | Implémenté et testé indépendamment, commit `11483d7`. |
| Spring AI ChatClient + Ollama + MCP | Implémenté; inférence et MCP réels attestés; le modèle sélectionne des outils, pas un système de décision. |
| Authenticated REST, Swagger, Postman | JSON OpenAPI réellement servi avec JWT de fixture; collection sans secrets et contrôles exacts des routes. |
| Solde / comptes propres | Vrai résultat de fixture bancaire via OpenFeign/MCP/Ollama testé. |
| Crédit web préparé et confirmé explicitement | Contrat, état serveur et tests 31/31. Vraie recette hôte PASS : préparation, annulation, confirmation et rejeu, une seule ligne de crédit; voir ci-dessous. |
| Telegram commandes et chat privé | 21/21 tests Python; réassociation atomique + binding, dispatch borné et indépendance des utilisateurs testés; nouveau réseau Telegram réel non testé car aucun token QA. |
| Kafka outbox, décision, notification et persistance | Services/flux originaux inchangés; compression de scope : les tests historiques ne prouvent pas une recette réelle Kafka de la variante AI. PostgreSQL live, consumer recovery et replay à vérifier en QA. |
| Isolation, expiration, logout, résilience | Tests des contrats, rôle, identités, états, erreur/offline; deux circuit breakers Resilience4j distincts et timeouts; aucun retry financier automatique. Recette live indisponibilité/reprise et navigateur à compléter. |
| Documentation et démonstration | README FR, Mermaid, guide/rollback, scénario et collection préparés; captures Angular intelligentes uniquement après exécution réelle de la recette prévue. |

## Limitations et décision humaine minimale

1. Docker Desktop a repris avec autorisation; poursuivre exclusivement `ebank-spring-ai-qa` et son fichier privé, sans ports officiels, sans token Telegram réel ni OpenAI. Ne pas utiliser `down -v`.
2. Terminer les quatre builds Java en cours, vérifier les images exactes et prouver 14 services, vrai Keycloak, PostgreSQL, Kafka, notifications, navigateur, onboarding, mémoire, panne IA/MCP et redémarrage. Ressources et accès de `host.docker.internal` à Ollama à mesurer. Pas de certificat de production.
3. Pour un vrai chat Telegram externe, utiliser un **bot de recette distinct** ou approuver séparément l'arrêt temporaire du poller officiel avec restauration vérifiée. Jamais deux instances pollant le même token. Aucun besoin de Discord.
4. Publier ou remplacer l'application officielle seulement après revue et autorisation distincte de l'utilisateur. L'ancien dossier, les sauvegardes, les 13 services et les volumes n'ont pas été modifiés. Aucune donnée bancaire réelle utilisée, aucun accès fournisseur externe.
