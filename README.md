# E-Bank · Circuit de demande de crédit

Travail complémentaire en groupe · Systèmes distribués et DevOps · Pr. Mohamed YOUSSFI.
Cette extension conserve le dépôt et les services d’origine. Elle relie deux canaux de
soumission, **le portail Angular et Telegram**, à une seule base de décisions de crédit.
Tout est limité à une démonstration locale avec des identités fictives.

## Architecture et technologies

**Java 21 · Spring Boot 3.5.16 / Spring Cloud 2025.0.3 · Eureka · Gateway WebFlux ·
Spring Security · JPA · H2 · PostgreSQL · Angular 20 · Keycloak 26.8.2 · Docker Compose.**
La [release historique Spring Cloud](https://spring.io/blog/2025/12/17/spring-cloud-2025-0-1-aka-northfields-has-been-released/)
documente la compatibilité de cette famille Boot/Cloud ; cette revue actualise les versions correctives. Le MCP utilise le SDK officiel Python, pas un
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
  S --> P[("PostgreSQL")]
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

## Installer et démarrer

Dans PowerShell, avec Docker Desktop en mode Linux, dans un nouveau dossier :

```powershell
git clone https://github.com/wijdane-ARB/Ebank-ms-app.git
cd Ebank-ms-app
git switch feature/ebank-credit-integration
Copy-Item .env.example .env
notepad .env
docker compose config --quiet
docker compose up --build -d --wait
docker compose ps
```

Choisir des mots de passe locaux différents et trois valeurs aléatoires distinctes
pour `EBANK_BOT_KEY`, `EBANK_MCP_KEY` et `MCP_BOT_SECRET` (32 caractères
minimum chacune). Par exemple, en PowerShell 7, exécuter séparément pour chaque
valeur : `[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))`.
Ne pas partager le fichier `.env`. Les comptes de démonstration sont
`amal`, `samir`, `conseiller` et `gestionnaire` avec les mots de passe choisis.
Keycloak n’écrase pas un realm déjà importé : modifier les mots de passe dans sa
console si tu changes les valeurs après le premier lancement. `docker compose down`
conserve les volumes ; ne pas utiliser `-v` si l’on souhaite relire les décisions.
En cas de changement de port, adapter également les URL publiques correspondantes
dans `.env` (origine Angular et émetteur Keycloak).

### Activer et vérifier Telegram / MCP

1. Créer son propre bot via le BotFather officiel ; garder son token uniquement
   dans `.env` (`TELEGRAM_BOT_TOKEN`) et renseigner son nom sans `@`
   dans `EBANK_TELEGRAM_BOT_USERNAME`.
2. Appliquer la configuration : `docker compose up -d credit-service telegram-bot`.
   Un seul processus doit faire le long polling pour ce token. Sans token, le
   service est volontairement inactif ; aucun message n’est envoyé.
3. Le client MCP du bot découvre et appelle trois outils :
   `submit_credit_request`, `get_credit_request_status`, `list_my_credit_requests`.
   Le chemin interne est `http://mcp-server:8062/mcp` avec
   `Authorization: Bearer …`. Les clés Bot→Crédit, Bot→MCP et MCP→Crédit sont
   distinctes. MCP n’a aucun port publié.
4. Depuis le conteneur : `docker compose exec -T mcp-server python inspect_tools.py`
   pour découvrir les outils. Voir [MCP](mcp-server/README.md) et
   [Telegram](telegram-bot/README.md) pour les vérifications détaillées.

## Tests, captures et limites

Voir [VERIFICATION.md](VERIFICATION.md) pour les résultats observés et
[screenshots/](screenshots/) pour les preuves disponibles. Les captures historiques proviennent du navigateur réel sur pile native, avec simulation de Telegram via MCP. La vérification Docker/Telegram réel du laboratoire du 25 décembre 2026 est documentée séparément dans VERIFICATION.md. Elle ne démontre pas l’exécution de cette nouvelle branche de revue. Tests automatisés :
compilation Maven par module, Angular, règles métier et isolation client, puis
tests Python du bot/MCP. Ne pas confondre un vrai appel MCP ou une simulation de
mise à jour Telegram avec une conversation exécutée via le réseau Telegram.

![Accueil de l’application de démonstration](screenshots/angular-01-accueil.png)

![Connexion au realm E-Bank](screenshots/angular-02-login-keycloak.png)

![Confirmation avec référence et historique des deux canaux](screenshots/angular-06-demande-confirmee.png)

![Tableau de bord avec acceptation, refus et indicateurs](screenshots/angular-12-decisions.png)

![Résultats observés en Java, PostgreSQL et MCP](screenshots/infra-04-verification.png)

Pour la soutenance : ouvrir un compte Client, montrer le récapitulatif **avant**
la création, puis la référence dans l’historique. Passer au Conseiller, filtrer
la période et motiver une décision. Montrer la découverte MCP et préciser si le
canal Telegram a été testé en ligne ou uniquement en laboratoire.

## Conclusion

L’intérêt du projet est de faire respecter la même décision métier, avec la même
identité et la même trace, quel que soit le canal. Ce laboratoire ne constitue pas
un service bancaire exploitable en production : TLS, gestion de secrets dédiée,
exploitation et conformité devraient faire l’objet d’une conception distincte.


## Reproductibilité et CI (revue locale, non publiée)

La CI proposée dans [`.github/workflows/ci.yml`](.github/workflows/ci.yml)
compile et teste les cinq modules Java 21, installe les dépendances Python
3.12 contraintes et teste Bot/MCP avec identités fictives, vérifie TypeScript,
les régressions de session et de nouvelle tentative, puis compile Angular.
Elle vérifie également les quatre variantes Compose avec des valeurs
fictives. Aucun déploiement ni appel Telegram réel n'est effectué par la CI.

Les tests d'intégration navigateur `npm run qa:browser` et
`tests/stack_integration.py` nécessitent une pile locale jetable avec des
identités fictives ; ils peuvent créer/modifier des données de démonstration.
Ne pas les lancer contre la pile active sans validation. Les preuves de la
pile historique restent distinctes des résultats de cette revue.

Les secrets sont privés : `.env`, `.env.hardened`, `.env.production`,
tokens, mots de passe et captures générées ne doivent jamais être versionnés.
La configuration de production est un candidat de revue et non une solution
bancaire certifiée. Elle requiert TLS, provisionnement sécurisé d'identités,
migrations contrôlées et validation d'exploitation (voir [DEPLOYMENT_HARDENING.md](DEPLOYMENT_HARDENING.md)).
