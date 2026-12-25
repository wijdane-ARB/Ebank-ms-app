# Captures du laboratoire E-Bank

Captures du **navigateur réel sur la pile native**, avec comptes de
démonstration uniquement. Aucun mot de passe, JWT, code ou lien à usage
unique n’est affiché. La ligne « Telegram » provient du test d’intégration
avec une identité fictive et le vrai protocole MCP, pas d’une discussion
effectuée via le réseau Telegram.

| Écran | Capture |
| --- | --- |
| Accueil et connexion au realm | [Accueil](angular-01-accueil.png) · [Keycloak](angular-02-login-keycloak.png) |
| Comptes et demande de crédit | [Comptes](angular-03-espace-client.png) · [Formulaire](angular-04-formulaire-credit.png) · [Récapitulatif](angular-05-recapitulatif.png) |
| Référence générée et historique commun | [Confirmation](angular-06-demande-confirmee.png) · [Historique](angular-07-historique.png) |
| Association et contrôle d’accès | [Association Telegram](angular-08-association-telegram.png) · [Accès refusé](angular-09-acces-refuse.png) |
| Conseiller : indicateurs, filtre, décisions | [Tableau de bord](angular-10-conseiller.png) · [Période](angular-11-filtre-date.png) · [Acceptation et refus](angular-12-decisions.png) |
| Infrastructure | [Eureka](infra-01-eureka.png) · [Swagger](infra-02-swagger.png) · [Realm et rôles Keycloak](infra-03-keycloak-roles.png) |
| Preuve d’intégration | [Rendu des sorties réelles des tests](infra-04-verification.png) |

Les captures historiques du tableau ci-dessus ne prétendent pas montrer des conteneurs Docker en marche ni une
conversation Telegram en ligne. Voir [VERIFICATION.md](../VERIFICATION.md).


## Vérification complémentaire du 25 décembre 2026

[Annulation Telegram réelle (preuve recadrée)](telegram-live-cancellation.jpg)
présente le canal Telegram du laboratoire historique. Elle ne capture pas un
nouveau test de cette branche de revue ni l'intérieur des conteneurs.
L'état Docker et les vérifications de persistance sont consignés dans
[VERIFICATION.md](../VERIFICATION.md), séparément des captures natives.
Ne pas publier des conversations privées, tokens, liens d'association
ou autres identifiants réels.

## Régression intégrée majeure (302340b, 25 décembre 2026)

[Les 19 captures majeures](major-302340b/) (12 navigateur + 7 régressions
et Telegram), [rapport et inventaire SHA-256](../docs/MAJOR_LIVE_REGRESSION.md),
sont distinctes des 16 historiques et de la capture d'annulation réelle
historique ci-dessus. Le rapport documente le vrai dépôt Telegram/MCP,
la décision, le retour d'état et la persistance.

**Aucune capture Kafka/Notifications :** le broker, le producteur et
le consommateur exigés par l'énoncé officiel n'existent pas ; ne pas
assimiler les preuves Angular/Telegram et MCP à des preuves Kafka.

## Candidat académique final 47d9ea8 — 25 décembre

[25 captures de la vraie pile Docker](academic-final-47d9ea8/) (SHA256SUMS.txt) : 12 scénario navigateur complet, 7 idempotence/Telegram et 6 preuves Kafka/Notifications. Aucun screenshot historique écrasé. Consumer arrêté, reprise, isolation, rejeu, notification Telegram et persistance sont visibles dans final-01 à final-06. Les messages réels Telegram annulé/confirmé/refusé ont été observés en captures recadrées dans la conversation de test; les captures versionnées montrent les écrans Angular correspondants, pas des reconstitutions. Les PNG ont été vérifiées individuellement par OCR, comparaison de secrets et métadonnées.
