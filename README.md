# E-Bank · Circuit de demande de crédit

Travail complémentaire en groupe · Systèmes distribués et DevOps · Pr. Mohamed YOUSSFI.
Cette extension conserve le dépôt et les services d’origine. Elle relie deux canaux de
soumission, **le portail Angular et Telegram**, à une seule base de décisions de crédit.
Tout est limité à une démonstration locale avec des identités fictives.

**ÉTAT DE LIVRAISON ACADÉMIQUE : GO.** Validation intégrée le 25 décembre 2026 ; correction de compatibilité Compose `c3943bf` ; [PR #1 fusionnée](https://github.com/wijdane-ARB/Ebank-ms-app/pull/1) dans `main` (`4482279`). Production : NO-GO.

Le [PDF officiel, Projet E-Bank - Suite et Version Finale](https://classroom.google.com/c/ODg2Mjg0NzYwODI4/a/OTAyODI4NjIyMjU1/details) de Pr. Mohamed YOUSSFI (échéance : **27 décembre 2026, 23 h 59**) impose Kafka et un service Notifications en plus du parcours Angular / Telegram via MCP. Le candidat final ajoute ces composants au parcours historique validé en 302340b. Voir [la revue académique](docs/ACADEMIC_RELEASE_REVIEW.md). Le rendu sur Classroom reste à vérifier séparément.

## Révision gestionnaire et authentification (branche candidate)

Cette branche `feature/gestionnaire-auth-improvements` prolonge la version académique
déjà validée le 25 décembre, sans affaiblir les contrôles d'autorisation côté serveur,
les migrations de base, ni les données de l'installation existante. La validation du
candidat et la consolidation des deux déploiements sont des opérations distinctes.
La validation historique ci-dessus ne constitue pas une validation de cette révision.

| Rôle Keycloak | Accueil Angular | Fonctions autorisées |
| --- | --- | --- |
| CLIENT | `/client` | Comptes et crédits propres, Telegram, notifications personnelles |
| CONSEILLER | `/conseiller` | Consultation et décisions de crédit, statistiques et filtres |
| ADMIN | `/gestionnaire` | Répertoire client, création de fiches et de comptes, synthèse du portefeuille |

La priorité d'accueil d'un utilisateur multirôle est ADMIN, puis CONSEILLER,
puis CLIENT. Chaque route exige tout de même son rôle explicite. Une identité
authentifiée sans rôle reconnu reste sur une page neutre de refus avec déconnexion.
Un utilisateur authentifié n'affiche plus le portail public dans son tableau de bord.

Le gestionnaire utilise les véritables API du Gateway (`/api/customers` et
`/api/accounts`). Les indicateurs sont calculés à partir des résultats autorisés ;
la recherche, le tri et la pagination sont locaux pour ce jeu de démonstration.
Créer une fiche bancaire **ne crée ni n'associe une identité Keycloak**.
Les comptes sont rattachés à une fiche existante ; aucune suppression bancaire
ni liaison d'identité automatique n'est fournie.

Le port officiel validé après consolidation le 26 décembre est `http://localhost:4200`. La consolidation ne doit
pas modifier l'émetteur Keycloak de la base finale (port 28090), car la propriété
d'un crédit et d'une notification dépend de l'émetteur et du sujet JWT.
Les trois crédits historiques ont été migrés après sauvegardes vérifiées, contrôle des empreintes et approbation explicite. Les 13 crédits et 9 notifications ont été retrouvés après redémarrage intégral. L'ancien projet Compose est arrêté et reste récupérable ; ne pas supprimer les volumes.
Voir [l'audit sécurité gestionnaire](docs/ADMIN_SECURITY_AUDIT.md) et [la consolidation](docs/DEPLOYMENT_CONSOLIDATION.md). La réassociation sécurisée d'Amal sur le vrai bot a réussi ; une nouvelle demande fictive en attente est confirmée (14 crédits au total, 9 notifications inchangées). Ne pas redémarrer le projet historique avec le même jeton.
Les comptes et secrets de démonstration restent dans les fichiers d'environnement
privés, jamais dans le dépôt. Les tests mutateurs sont réservés à la pile QA jetable,
distincte de l'installation conservée.

## Aperçu du portail final

![Accueil E-Bank — interface finale validée sous Docker](screenshots/academic-final-47d9ea8/angular-01-accueil.png)

*Capture réelle du candidat académique `47d9ea8`, comptes fictifs ; la correction Compose ultérieure ne modifie pas l’interface.* [Galerie complète et preuves Kafka](#tests-captures-et-limites).

## Architecture et technologies

**Architecture du candidat final : Java 21 · Spring Boot 4.1.4 /
Spring Cloud 2025.1.6 · Eureka · Gateway WebFlux · Spring Security · JPA ·
H2 · PostgreSQL 17.9 · Angular 22.3.4 (CLI/build 22.3.2, TypeScript 6.0.3) ·
Keycloak 26.8.2 · Docker Compose.** Node.js 22.24.0 et Python 3.12.
Voir [migration Java](docs/JAVA_MAJOR_MIGRATION.md) et
[migration Angular](docs/MAJOR_UPGRADE_STATUS.md). Le MCP utilise le SDK
officiel Python, pas un
endpoint REST rebaptisé ni un LLM chargé d’autoriser une opération.

```mermaid
flowchart LR
  C["Client / conseiller"] --> A["Angular · interface FR"]
  A <-->|"OIDC · code + PKCE S256"| K["Keycloak"]
  A -->|"Bearer JWT"| G["API Gateway :9999"]
  G -->|"lb:// · Eureka"| U["Clients :8056 · H2"]
  G -->|"lb:// · Eureka"| B["Comptes :8057 · H2"]
  G -->|"lb:// · Eureka"| S["Crédits :8058"]
  B -->|"JWT original /me"| U
  S -->|"JWT original /me"| U
  S --> P[("PostgreSQL crédit + outbox")]
  P -->|"Après commit : publication confirmée"| Q["Kafka KRaft · ebank.credit.events.v1"]
  Q -->|"Décisions · eventId unique"| N["Notifications :8059"]
  N --> NP[("PostgreSQL notifications")]
  G -->|"GET /api/notifications (JWT)"| N
  T["Telegram · API officielle"] --> O["Bot · long polling"]
  O -->|"Association et autorisation ponctuelle"| S
  O -->|"Streamable HTTP · MCP"| M["Serveur MCP privé"]
  M -->|"Clé de service distincte"| S
```

| Module | Responsabilité |
| --- | --- |
| `dicovery-sevice` | Registre Eureka ; nom historique conservé. |
| `gateway-service` | Validation des JWT à l’entrée, routage Eureka, CORS limité à l’origine Angular ; aucun routage de `/internal/**`. |
| `Customer-Service` / `ebank-service` | Fiches Client et comptes existants ; consultation privée par identité, création historique réservée à l’administrateur. |
| `credit-service` | Autorité métier unique : association, création, consultation, décision et calcul des indicateurs. |
| `mcp-server` / `telegram-bot` | Outils MCP authentifiés et conversations françaises ; aucun accès direct du bot à la base et aucune soumission hors MCP. |
| `ebank-angular` | Portail client, formulaire, confirmation, historique, liaison Telegram et espace conseiller. |

## Événements et notifications

| Composant | Rôle |
| --- | --- |
| `credit_outbox` (Flyway V3) | Ligne d'événement immuable enregistrée dans la même transaction que le crédit. Publication asynchrone après validation durable. |
| Kafka | Topic `ebank.credit.events.v1`, clé = référence du crédit. Broker KRaft local, une partition, facteur de réplication 1, volume durable. |
| `notification-service` + PostgreSQL dédié | Consomme uniquement les décisions, persiste avec contrainte unique sur eventId avant acquittement. |
| Gateway + Angular | `GET /api/notifications?limit=50`, JWT et rôle CLIENT, propriétaire dérivé de (iss, sub) côté serveur. |

Les événements `CREDIT_CREATED` et `CREDIT_DECIDED` couvrent ANGULAR et TELEGRAM avec UUID stable distinct, référence, pseudonyme de propriétaire, canal, état et horodatage UTC. Aucun montant, motif, token ou e-mail n'est publié. En cas d'échec du broker, l'événement d'outbox reste en attente. Livraison au moins une fois, pas de promesse exactly-once entre DB et Kafka. Consommation idempotente : le rejeu n'insère pas de nouvelle notification. Les créations ne créent pas de notifications.

```mermaid
sequenceDiagram
  participant C as Angular ou Telegram/MCP
  participant S as Crédit
  participant P as PostgreSQL crédit
  participant K as Kafka
  participant N as Notifications
  participant D as PostgreSQL notifications
  participant A as Angular via Gateway
  C->>S: Confirmer
  S->>P: Transaction crédit + outbox CREATED
  P-->>S: Commit
  S-->>C: Référence
  S->>K: CREDIT_CREATED (clé référence)
  Note over S,P: Décision conseiller + outbox DECIDED, commit
  S->>K: CREDIT_DECIDED (UUID stable)
  K->>N: Livraison ou reprise
  N->>D: INSERT idempotent par eventId
  D-->>N: Commit
  N-->>K: Acquittement
  A->>N: GET notifications (JWT)
  N-->>A: Notifications du propriétaire
```

Kafka est sur un réseau interne sans port publié, et la DB Notifications est séparée. En production, TLS/SASL/ACL, haute disponibilité, supervision et rétention de l'outbox restent nécessaires. Le contournement JVM officiel pour CVE-2026-114938 (`-XX:-UseBASE64Intrinsics`) est appliqué, sans prétendre certifier l'image.

Les 19 captures historiques de 302340b sont conservées. La matrice et les preuves nouvelles sont suivies dans [ACADEMIC_RELEASE_REVIEW.md](docs/ACADEMIC_RELEASE_REVIEW.md). Le scénario arrêt du consommateur, reprise et rejeu a été exécuté avec succès : une seule notification persistante après rejeu exact.

## Séquences de soumission

```mermaid
sequenceDiagram
  participant C as Client
  participant A as Angular
  participant K as Keycloak
  participant G as Gateway
  participant S as Crédits
  participant U as Clients
  participant P as PostgreSQL
  C->>A: Ouvrir le portail
  A->>K: Authorization Code + PKCE S256
  K-->>A: Access token
  C->>A: Montant MAD et durée
  A-->>C: Récapitulatif sans création
  C->>A: Confirmer
  A->>G: POST /api/credits + Idempotency-Key
  G->>S: JWT original
  S->>U: GET /api/customers/me + JWT original
  U-->>S: ID client issu de (iss, sub)
  S->>P: Insérer PENDING avec clé unique
  P-->>A: Référence via Crédits et Gateway
```

```mermaid
sequenceDiagram
  participant C as Client Telegram
  participant B as Bot
  participant M as Serveur MCP
  participant S as Crédits
  participant P as PostgreSQL
  C->>B: /credit, montant, durée
  B-->>C: Récapitulatif et boutons
  alt Confirmer explicitement
    C->>B: Confirmer dans la conversation privée
    B->>S: Autorisation ponctuelle liée à l’identité et au récapitulatif
    B->>M: tools/call submit_credit_request (autorisation)
    M->>S: Appel authentifié avec cette autorisation
    S->>P: Vérifier, créer une fois, mémoriser le résultat
    M-->>B: Référence réelle de Crédits
    B-->>C: Référence
  else Annuler, interruption ou expiration
    B-->>C: Aucune demande créée
  end
```

## Données, identité et autorisation

- **CreditRequest** : ID, référence, client, montant exact `BigDecimal` en MAD,
  durée en mois, statut, canal, dates, motif et identité du conseiller.
  États : `PENDING → ACCEPTED` ou `PENDING → REJECTED`.
  Canaux : `ANGULAR` et `TELEGRAM`. On ne remplace pas une décision finale.
- **Intégrité** : le serveur valide les bornes et le motif, vérifie les contraintes
  uniques et verrouille les transitions concurrentes ; une répétition du même
  envoi réutilise la référence, pas une deuxième ligne.
- **Identité** : le service Clients recherche le couple signé `(iss, sub)`.
  Ni l’adresse e-mail, ni le nom, ni un ID fourni par le navigateur ne définissent
  le propriétaire. Les comptes et le crédit appliquent cette règle côté serveur.
  L’import du realm provisionne les sujets des deux clients fictifs. Un nouveau
  client créé par l’API d’administration n’est pas associé automatiquement :
  l’association avec le compte d’identité est une opération de provisionnement.
- **Rôles** : `CLIENT` pour les données personnelles et la demande ;
  `CONSEILLER` pour les indicateurs et décisions du crédit, sans accès aux annuaires historiques Client/Compte ; `ADMIN` pour les opérations
  historiques de création Client/Compte, sans accès automatique aux décisions.
  Les contrôles Angular améliorent l’interface, sans remplacer ceux des API.
- **JWT** : signatures JWKS, émetteur, expiration et audience `ebank-api`.
  Angular est un client public (aucun secret client), exclusivement code + PKCE S256.

## Association Telegram et décisions

1. Depuis le portail, cliquer **Telegram → Associer**. Le lien est court et à usage unique.
2. Ouvrir le lien dans une discussion privée avec le bot. Il utilise l’ID numérique
   de l’utilisateur reçu de l’API officielle, jamais un nom de compte ou un ID saisi.
3. Saisir dans Angular le code affiché par le bot. Jusqu’à cette validation, le
   compte n’est pas lié. L’association peut être révoquée depuis le portail.
4. `/credit` collecte le montant et la durée ; **Confirmer** déclenche l’opération
   après récapitulatif. `/status` relit les demandes du propriétaire.
   `/cancel` annule et `/help` liste les commandes. Une session expirée ou interrompue
   ne peut pas valider une ancienne demande.

Le conseiller voit **En attente**, **Acceptées**, **Refusées** et le **délai moyen**.
Les dates filtrent la **soumission** ; le délai moyen exclut les demandes non
décidées. Les deux canaux alimentent le même tableau. Les décisions sont motivées
et les dossiers traités sont en lecture seule.

## API et ports

| Méthode et chemin Gateway | Accès |
| --- | --- |
| GET `/api/customers/me`, `/api/accounts` | Client : identité et comptes propres. |
| GET `/customers`, `/accounts/customer/{id}` | Client : données propres ; ADMIN : administration. CONSEILLER exclu de ces annuaires. |
| POST `/customers`, `/accounts` | Administrateur. |
| GET `/api/credits/page?page=0&size=20`, `/api/credits/{reference}` | Client propriétaire ; page stable ordonnée du plus récent au plus ancien. |
| GET `/api/notifications?limit=50` | Client propriétaire ; notifications de décision, limite 1–100. |
| GET `/api/credits/overview` | Client propriétaire ; compteurs et quatre demandes récentes maximum. |
| GET `/api/credits` | Compatibilité historique, tableau limité à 1 000 demandes. |
| POST `/api/credits` | Client ; `Idempotency-Key` obligatoire. |
| GET `/api/advisor/dashboard?page=0&size=20` | Conseiller ; indicateurs, canaux et page de demandes sur la période. |
| GET `/api/advisor/stats`, `/api/advisor/credits` | Conseiller ; compatibilité historique, liste limitée à 1 000 demandes. |
| POST `/api/advisor/credits/{id}/decision` | Conseiller ; `{status, reason}`, statut final et motif non vide. |
| GET/POST/DELETE `/api/telegram/link`, POST `/api/telegram/link/confirm` | Client ; état, association, révocation et validation du code. |

Les pages retournent `{items,totalElements,page,size,totalPages}` ;
`page` commence à 0 (maximum 10 000), `size` vaut 20 par défaut
(1 à 100). Une page hors résultats renvoie une liste vide ; une borne
invalide ou une ancienne liste au-delà de 1 000 éléments renvoie 400.
Les filtres Conseiller `startDate` et `endDate` sont facultatifs,
des dates civiles UTC inclusives au format AAAA-MM-JJ. Les indicateurs
et compteurs du tableau de bord concernent toute la période filtrée,
pas seulement la page affichée. Telegram affiche les 10 demandes
récentes au maximum.


- Portail : [localhost:4200](http://localhost:4200/)
- Keycloak : [localhost:18089](http://localhost:18089/admin/)
- Gateway : [localhost:9999](http://localhost:9999/actuator/health)
- Eureka : [localhost:18761](http://localhost:18761/)
- Swagger crédit : [localhost:8058](http://localhost:8058/swagger-ui/index.html).
  Les routes internes ne sont pas documentées publiquement et ne passent pas par le Gateway.
- Les ports exposés par Compose écoutent exclusivement sur `127.0.0.1`.

## Installer et démarrer (candidat académique)

Partir de `main` après la fusion de la version académique (`4482279`), ou de la révision finale documentée. Le socle historique `302340b` est conservé ; Kafka et Notifications sont inclus. Docker Desktop Linux et Compose >= 2.24.4 ; les quatre variantes ont été vérifiées avec Compose 2.38.2 et 5.7.1.

Pour garantir un contexte Docker propre, partir d'une copie issue de Git
plutôt que d'un dossier local contenant des fichiers ignorés. Depuis la
révision auditée du dépôt, exporter les fichiers suivis :

```powershell
$archive = Join-Path $env:TEMP 'ebank-academic-source.zip'
$source = 'D:\E-Bank-Academic-Source'
if ((Test-Path $source) -or (Test-Path $archive)) { throw 'Choisir un chemin de copie neuf.' }
git archive --format=zip "--output=$archive" HEAD
if ($LASTEXITCODE -ne 0) { throw 'Export Git a échoué.' }
Expand-Archive -LiteralPath $archive -DestinationPath $source
Set-Location $source
```

Cette copie ne contient ni .env privée, ni node_modules, ni target/dist
locaux, ni les captures QA ignorées. Les captures approuvées versionnées
dans `screenshots/academic-final-47d9ea8/` et `screenshots/major-302340b/` restent incluses.


```powershell
Copy-Item .env.example .env.academic
notepad .env.academic
```

Renseigner des mots de passe fictifs distincts pour admin, amal, samir,
conseiller et gestionnaire, pour les deux PostgreSQL (EBANK_POSTGRES_PASSWORD et EBANK_NOTIFICATION_DB_PASSWORD distincts), et trois clés internes distinctes
d'au moins 32 caractères (`EBANK_BOT_KEY`, `EBANK_MCP_KEY`, `MCP_BOT_SECRET`).
Générer séparément chaque clé en PowerShell 7 via
`[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))`.
Ce fichier reste privé et ne reprend aucune valeur de la pile active.
Choisir des ports libres ; par exemple :

```dotenv
EBANK_WEB_PORT=14300
EBANK_FRONTEND_ORIGIN=http://localhost:14300
EBANK_KEYCLOAK_PORT=28090
EBANK_KEYCLOAK_URL=http://localhost:28090
TELEGRAM_BOT_TOKEN=
EBANK_TELEGRAM_BOT_USERNAME=
```

```powershell
docker compose -p ebank-academic --env-file .env.academic -f docker-compose.yml -f compose.hardening.yml -f compose.qa.yml config --quiet
# Après vérification des ressources et autorisation de lancement seulement :
docker compose -p ebank-academic --env-file .env.academic -f docker-compose.yml -f compose.hardening.yml -f compose.qa.yml up --build -d --wait
docker compose -p ebank-academic --env-file .env.academic -f docker-compose.yml -f compose.hardening.yml -f compose.qa.yml ps
```

Ouvrir http://localhost:14300/ ou http://localhost:28090/admin/.
Le profil renforcé ne publie ni Eureka, ni Gateway, ni Swagger, ni SQL,
ni MCP. Les volumes sont isolés par projet ; QA force le token Telegram vide.
La plateforme utilise 13 services permanents et un conteneur kafka-init qui doit terminer avec le code 0. Le topic est créé explicitement ; Kafka et les bases ne sont pas exposés à l'hôte. Les plafonds QA totalisent environ 7,625 Gio (7,875 Gio pendant l'init), hors Docker/WSL et compilation. Ne pas utiliser de volumes partagés, de nettoyage global ni de down -v sur la pile originale. Les neuf images ont été construites depuis les sources Git. En cas d’épuisement des pools Docker, vérifier les réseaux existants et les routes hôte puis adapter le fichier optionnel `compose.qa.ipam.example.yml` ; ne pas supprimer des réseaux/volumes existants. Ce fichier a été utilisé avec succès sur une pile QA isolée.

### Activer et vérifier Telegram / MCP

1. Créer son propre bot via le BotFather officiel ; garder son token uniquement
   dans `.env` (`TELEGRAM_BOT_TOKEN`) et renseigner son nom sans `@`
   dans `EBANK_TELEGRAM_BOT_USERNAME`.
2. Pour le Telegram réel, le profil QA précédent force le token vide.
   Utiliser un autre projet neuf, un fichier privé `.env.academic-telegram`,
   des ports libres distincts, des volumes distincts et un bot dédié.
   Le démarrage réel nécessite une autorisation ; jamais deux pollers
   pour le même token. Ne pas modifier la pile active.

   ```powershell
   docker compose -p ebank-academic-telegram --env-file .env.academic-telegram -f docker-compose.yml -f compose.hardening.yml config --quiet
   # Après approbation uniquement :
   docker compose -p ebank-academic-telegram --env-file .env.academic-telegram -f docker-compose.yml -f compose.hardening.yml up --build -d --wait
   ```
   Un seul processus doit faire le long polling pour ce token. Sans token, le
   service est volontairement inactif ; aucun message n’est envoyé.
3. Le client MCP du bot découvre et appelle trois outils :
   `submit_credit_request`, `get_credit_request_status`, `list_my_credit_requests`.
   Le chemin interne est `http://mcp-server:8062/mcp` avec
   `Authorization: Bearer …`. Les clés Bot→Crédit, Bot→MCP et MCP→Crédit sont
   distinctes. MCP n’a aucun port publié.
4. Depuis le conteneur : `docker compose -p ebank-academic-telegram --env-file .env.academic-telegram -f docker-compose.yml -f compose.hardening.yml exec -T mcp-server python inspect_tools.py`
   pour découvrir les outils. Voir [MCP](mcp-server/README.md) et
   [Telegram](telegram-bot/README.md) pour les vérifications détaillées.

## Tests, captures et limites

Voir [VERIFICATION.md](VERIFICATION.md) et
[régression intégrée majeure](docs/MAJOR_LIVE_REGRESSION.md).
Tests rapportés : 21 Java (dont PostgreSQL/Flyway jetable), 10 frontend,
9 Python précédemment validés. La pile majeure à 10 services (9 healthchecks
déclarés) a passé l'authentification, Angular, Telegram réel/MCP, idempotence,
décisions et persistance. Ces résultats appartiennent au socle historique. Le candidat final a validé 42/42 tests ciblés Java/Angular, 7/7 tests Java inchangés et 9/9 Python, le build intégral, les 13 services, la reprise Kafka, le rejeu et la persistance.

### Galerie finale — parcours Client, Conseiller et Notifications

Les **25 captures réelles du candidat `47d9ea8`** sont issues de la régression Docker intégrée du 25 décembre, avec données fictives. Les captures antérieures restent archivées, sans être présentées comme l'interface actuelle.

**Espace client — comptes et crédits**

![Espace client et panneau Notifications](screenshots/academic-final-47d9ea8/angular-03-espace-client.png)

**Demande de crédit — récapitulatif et confirmation**

![Récapitulatif avant confirmation](screenshots/academic-final-47d9ea8/angular-05-recapitulatif.png)

![Demande de crédit confirmée](screenshots/academic-final-47d9ea8/angular-06-demande-confirmee.png)

**Espace conseiller — décisions et indicateurs**

![Tableau de bord conseiller avec décision acceptée et refusée](screenshots/academic-final-47d9ea8/angular-12-decisions.png)

**Notifications — reprise après arrêt du consommateur**

![Notification récupérée après redémarrage du consommateur Kafka](screenshots/academic-final-47d9ea8/final-02-notification-recovered.png)

**Telegram / MCP et notification du client**

![Notification associée à une demande Telegram réellement soumise](screenshots/academic-final-47d9ea8/final-05-telegram-notification.png)

Autres preuves : [connexion Keycloak](screenshots/academic-final-47d9ea8/angular-02-login-keycloak.png), [historique](screenshots/academic-final-47d9ea8/angular-07-historique.png), [association Telegram](screenshots/academic-final-47d9ea8/major-telegram-associated.png), [isolation du second client](screenshots/academic-final-47d9ea8/final-03-other-customer-no-notification.png), [rejeu sans doublon](screenshots/academic-final-47d9ea8/final-04-identical-replay-no-duplicate.png), [persistance](screenshots/academic-final-47d9ea8/final-06-notification-persisted.png).

[Galerie finale complète](screenshots/academic-final-47d9ea8/) · [SHA-256](screenshots/academic-final-47d9ea8/SHA256SUMS.txt) · [Rapport de validation](docs/ACADEMIC_RELEASE_REVIEW.md) · [Index de toutes les preuves](screenshots/README.md). Les [19 captures majeures historiques](screenshots/major-302340b/) ne constituent pas une preuve Kafka. Les captures finales du portail montrent les résultats du test Telegram/MCP réel ; elles ne sont pas des captures reconstituées de l'application Telegram.

Pour la soutenance : ouvrir un compte Client, montrer le récapitulatif **avant**
la création, puis la référence dans l’historique. Passer au Conseiller, filtrer
la période et motiver une décision. Montrer la découverte MCP et préciser si le
canal Telegram a été testé en ligne ou uniquement en laboratoire.

### Scénario reproductible Kafka (uniquement pile QA fictive)

`tests/kafka-recovery.cjs` exige un checkout Git validé, un projet Compose jetable préfixé `ebank-academic`, des volumes dédiés, les ports loopback et les trois mots de passe fictifs (variables de processus). Il arrête temporairement broker et consommateur, crée une demande fictive, vérifie la reprise, rejoue un événement identique et redémarre la DB Notifications. Ne jamais le lancer sur la pile active.

```powershell
$env:EBANK_QA_DEMO='true'
$env:EBANK_QA_PROJECT='ebank-academic'
$env:EBANK_QA_BASE='http://localhost:14300/'
$env:EBANK_QA_KEYCLOAK='http://localhost:28090'
$env:EBANK_QA_HEAD=(git rev-parse HEAD).Trim()
# Configurer en privé EBANK_AMAL_PASSWORD, EBANK_SAMIR_PASSWORD,
# EBANK_CONSEILLER_PASSWORD et EBANK_CHROMIUM (si nécessaire).
# npm ci dans ebank-angular pour Playwright-core.
node tests/kafka-recovery.cjs --kafka
```

Validation : 11 événements uniques (13 records Kafka avec 2 doublons identiques), 5 notifications durables, lag 0. Le mode `--telegram-events` vérifie le dossier fictif du test réel (5432 MAD sur 10 mois, refusé). La revue académique décrit la procédure Telegram, les résultats et la restauration.

## Conclusion

**GO académique : 9/9 builds source, 13 services actifs, Kafka et Notifications validés en conditions réelles de reprise/rejeu.**

L’intérêt du projet est de faire respecter la même décision métier, avec la même
identité et la même trace, quel que soit le canal. Ce laboratoire ne constitue pas
un service bancaire exploitable en production : TLS, gestion de secrets dédiée,
exploitation et conformité devraient faire l’objet d’une conception distincte.


## Reproductibilité et CI

La CI publiée dans [`.github/workflows/ci.yml`](.github/workflows/ci.yml)
compile et teste les six modules Java 21, vérifie la migration PostgreSQL jetable, installe les dépendances Python
3.12 contraintes et teste Bot/MCP avec identités fictives, vérifie TypeScript,
les régressions de session et de nouvelle tentative, puis compile Angular.
Elle vérifie également les quatre variantes Compose avec des valeurs
fictives. Aucun déploiement ni appel Telegram réel n'est effectué par la CI.

**Résultat GitHub Actions pour `c3943bf` :** [push 10/10](https://github.com/wijdane-ARB/Ebank-ms-app/actions/runs/51835563968), [pull request 10/10](https://github.com/wijdane-ARB/Ebank-ms-app/actions/runs/51835572236) après relance du seul job Gateway (HTTP 429 de Maven Central). Le correctif Compose évite les doublons de `security_opt` sans supprimer `no-new-privileges:true`.

Les tests d'intégration navigateur `npm run qa:browser` et
`tests/stack_integration.py` nécessitent une pile locale jetable avec des
identités fictives ; ils peuvent créer/modifier des données de démonstration.
Ne pas les lancer contre la pile active sans validation. Les preuves de la
pile historique restent distinctes des résultats de cette revue.

Les secrets sont privés : `.env`, `.env.academic`, `.env.academic-telegram`, `.env.hardened`, `.env.production`,
tokens, mots de passe et captures générées ne doivent jamais être versionnés.
La configuration de production est un candidat de revue et non une solution
bancaire certifiée. Elle requiert TLS, provisionnement sécurisé d'identités,
migrations contrôlées et validation d'exploitation (voir [DEPLOYMENT_HARDENING.md](DEPLOYMENT_HARDENING.md)).

**Historique du build source du socle (avant reprise) : partiel.** Eureka a passé un véritable build multi-stage propre (Maven verify : 1/1). MCP et Telegram ont passé les builds source sans cache et le test isolé Python (9/9). Les quatre autres microservices Java et Angular n'ont pas été reconstruits intégralement depuis les Dockerfiles en raison de la réserve physique de D: (3,30 Gio disponibles). Ce premier build historique n'était pas complet ; le nouveau candidat a ensuite passé 9/9 builds propres. Voir [ACADEMIC_RELEASE_REVIEW.md](docs/ACADEMIC_RELEASE_REVIEW.md). Ce paragraphe décrit le précédent build du socle ; consulter la revue actuelle pour le nouveau candidat.
