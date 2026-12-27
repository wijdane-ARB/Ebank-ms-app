# Verdict final de conformité académique — E-Bank

**27 décembre 2026, 20:22 UTC — GO fonctionnel pour revue académique, sous réserve de joindre les deux captures finales de la conversation utilisateur et d'effectuer le dépôt demandé.** Ce verdict n'est ni une approbation de l'enseignant ni un GO de production. La remise, la publication GitHub et la migration officielle ne sont pas effectuées ni autorisées par ce verdict.

Source applicative gelée `92847ecfef7d52f8a40c0e04b061bd1a2b38d139`, image agent `sha256:e6c4c559c7d9d9ddb158dd4a0fc4bfd75911d555d04a1910f77ee677d758e61e`. Aucun changement du code applicatif depuis le gel ; révision documentaire précédente `c034abf6964058f8f08671d10574dde94fe8d3ec`.

Référence de l'énoncé : Pr. Mohamed Youssfi, « Projet E-Bank — Travail complémentaire en groupe », document officiel de trois pages (Classroom). Les résultats antérieurs, l'intégration réelle du 27/12 et les nouvelles vérifications sont distingués dans les rapports ; pas de reconstitution de preuves.

| Exigence | Verdict / preuve |
|---|---|
| Microservice crédits Spring Boot, base PostgreSQL propre, API Gateway, Eureka | PASS — architecture et images réelles, API protégée ; référence unique, état PENDING |
| Dépôt Angular authentifié, montant/durée, récapitulatif et confirmation | PASS — scénarios réels du navigateur, dont 19 000 MAD / 3 mois, propriétaire identique au crédit Telegram |
| Dépôt Telegram via MCP, liaison depuis Angular, confirmation explicite | PASS — vrai bot QA, association existante conservée, 600 MAD/1 mois et 50 000 MAD/3 mois ; confirmation IA 2 678,53 MAD/30 mois. Les deux modes utilisent le même backend. |
| Conseiller accepte/refuse avec motif ; décisions persistantes et indicateurs/filtre | PASS — acceptation/refus réels et contrôle statistiques ; acceptation du crédit Telegram IA exact |
| Kafka création/décision, identifiants uniques, clé référence, outbox après commit | PASS — création et décision de la même demande Telegram, chacune publiée une fois logiquement, ID distinct ; preuve de reprise broker antérieure |
| Notification persistante, idempotence, sécurisation et client propriétaire | PASS — consommateur arrêté avant décision de la demande Telegram, zéro notification pendant arrêt, reprise et rejeu exact, lag 0 et une notification PostgreSQL/API/UI ; Samir isolé ; HTTP 200 [] testé sous identité fictive sans notification |
| Vérification du scénario complet sur un même client | PASS — même propriétaire Angular et Telegram, décisions visibles et notification unique ; test exact du 27/12 EXIT 0 |
| Extension choisie Suivi des demandes via Telegram/MCP | PASS en parcours interne réel + historique externe classique ; suivi `/status` final du bot QA confirmé effectué par l'utilisatrice à 20:22 UTC. État ACCEPTED indépendant vérifié en base. Capture du retour final non reçue au moment de ce verdict. |
| Annulation avant consentement (aucune écriture) et absence de doublon | PASS en tests internes d'annulation/rejeu ; annulation manuelle externe déclarée terminée par l'utilisatrice. Montant inédit 1 586,41 MAD, zéro ligne dans toute la table des crédits QA après le test, y compris zéro TELEGRAM/18 mois. Capture finale non reçue ; absence de ligne vérifiée, pas d'affirmation d'avoir vu le chat. |
| Sécurité Keycloak / rôles, isolement, onboarding | PASS — quatre comptes testés par PKCE ; rôles/accès propres ; onboarding avec activation, mot de passe temporaire et tests de panne. |
| Spring AI local, Ollama, récupération conversationnelle, outils MCP réels, secours classique | PASS — 186 tests automatisés initiaux + 11 tests de notifications rejoués (ne pas les compter comme 197 tests distincts) ; pannes MCP/Ollama, commandes classiques indépendantes ; durée française 30 mois externe. CPU lent selon charge ; pas d'OpenAI ni Discord. |
| Reproductibilité, sources, README, architecture, preuves/démonstration | PASS pour le dossier local : clean build source, archive vérifiée, vidéo réelle silencieuse et documents. Deux captures finales status/annulation à joindre dès réception. Publication/dépôt dans Classroom non vérifiés. |

## Relecture finale indépendante

SQL en lecture seule, QA `ebank-spring-ai-qa` :

- `SELECT count(*) FROM credit_requests WHERE amount=1586.41` → **0** ; filtre `duration_months=18 AND channel='TELEGRAM'` → **0**.
- Demande IA externe 2 678,53 MAD / 30 mois → **1**, ACCEPTED. Événements outbox : CREDIT_CREATED/PENDING 1 publié, CREDIT_DECIDED/ACCEPTED 1 publié. Notification propriétaire : **1**.
- 14 conteneurs QA actifs, 13 officiels actifs, HTTP 200 sur 14500 et 4200 ; image agent exacte. QA reste active jusqu'à indication explicite de fin de test ; aucune migration, aucun push ni merge. Aucun nouveau crédit, rejeu Kafka ou mutation de données pendant cette vérification.
- Les deux captures de statut et annulation demandées n'étaient pas jointes au message utilisateur. Leur contenu n'est pas inventé ; la déclaration est une attestation utilisateur et les vérifications indépendantes sont les requêtes ci-dessus. Les captures antérieures de dépôt, historique Angular et preuves navigateur masquées sont documentées séparément. Les fichiers originaux de la conversation sont à joindre à réception selon contrôle de confidentialité.

**Décision : GO fonctionnel académique pour revue et dépôt dès décision de l'utilisateur, dossier de preuve final à compléter avec les deux captures. NO-GO pour prétendre à une validation visuelle indépendante du chat final absent, une publication déjà effectuée ou une utilisation bancaire publique.**

Voir [rapport de stabilisation](FINAL_STABILIZATION_REPORT.md), [complément externe](FINAL_TELEGRAM_LIVE_ADDENDUM.md), [architecture](SPRING_AI_ARCHITECTURE_AUDIT.md), [preuve de récupération](evidence/notification-outage-recheck-20261227.txt) et [preuve Telegram exacte](evidence/external-telegram-recovery-20261227.txt).