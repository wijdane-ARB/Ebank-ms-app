# E-Bank — Plateforme bancaire distribuée

**Gestion sécurisée des comptes et des demandes de crédit, depuis le web et Telegram.**

[![CI](https://github.com/wijdane-ARB/Ebank-ms-app/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/wijdane-ARB/Ebank-ms-app/actions/workflows/ci.yml)
![Java](https://img.shields.io/badge/Java-21-ED8B00)
![Spring Boot](https://img.shields.io/badge/Spring%20Boot-4.1.4-6DB33F)
![Angular](https://img.shields.io/badge/Angular-22.3.4-DD0031)
![Kafka](https://img.shields.io/badge/Apache%20Kafka-KRaft-231F20)
![Keycloak](https://img.shields.io/badge/Keycloak-26.8.2-4D4D4D)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED)

Projet académique réalisé individuellement par **Wijdane AARROUB** — Master Systèmes Distribués et Intelligence Artificielle, ENSET Mohammedia, sous l’encadrement du Pr. Mohamed Youssfi.

> **Version académique consolidée • 26 décembre 2026.** Application locale à 13 services, trois espaces sécurisés et deux canaux de dépôt. La révision gestionnaire est intégrée à `main` ([PR #3](https://github.com/wijdane-ARB/Ebank-ms-app/pull/3)). Données et identités fictives uniquement.

![Portail E-Bank](screenshots/academic-final-47d9ea8/angular-01-accueil.png)

> **Candidat activation numérique sécurisée (branche locale `feature/secure-customer-onboarding`, non publiée).** La recette isolée des 13 services a validé l'inscription et l'activation Keycloak, le changement obligatoire du premier mot de passe, la propriété des comptes, le crédit, Kafka, l'association Telegram/MCP locale et la récupération après panne. L'application officielle sur `localhost:4200` et son issuer `localhost:28090` ne sont pas remplacés. Voir [protocole et démarrage QA](docs/SECURE_CUSTOMER_ONBOARDING.md) et [rapport de recette](docs/SECURE_ONBOARDING_VERIFICATION.md).

![Inscription complète depuis le gestionnaire (recette fictive)](screenshots/secure-onboarding-qa-20261226/02a-onboarding-form.png)

## Extension E-Bank Assistant (Spring AI)

Branche locale non fusionnée `feature/spring-ai-banking-agent`. Un agent Spring Boot / Spring AI avec ChatClient, MCP Streamable HTTP, JWT, Eureka et Gateway, intégré à Angular et **au même bot Telegram bancaire existant** : commandes classiques et dialogue IA naturel dans une seule conversation privée. Aucun second bot permanent, aucun compte ou stockage crédit parallèle. Les deux modes partagent la même association vérifiée, le même service MCP (routes privées distinctes), le même Credit Service, les mêmes bases et l’outbox Kafka. **Ollama Qwen2.5:7b local exclusivement pour cette recette** ; aucune clé OpenAI, profil externe ni appel payant. Aucun modèle ne décide des crédits. Les demandes sont préparées puis confirmées explicitement, sous contrôle métier. Les capacités sont limitées par rôle et propriétaire.

- [Audit initial et architecture](docs/SPRING_AI_ARCHITECTURE_AUDIT.md)
- [Démarrage QA, démonstration, rollback](docs/SPRING_AI_QA_GUIDE.md)
- [Collection Postman sans secrets](docs/Ebank_AI_QA.postman_collection.json)
- [Rapport de vérification](docs/SPRING_AI_VERIFICATION.md) — résultats exécutés et limites, distincts du protocole.

**L'application officielle 4200/28090 et ses 13 services demeurent préservés.** Le candidat 14 services est isolé sous 14500/28500, pas de remplacement avant accord et validation. Aucun Discord, aucune clé payante ni donnée bancaire réelle.

**Preuves historiques du 27 décembre (versions antérieures identifiées dans les rapports) :** 164 tests réussis, 0 ignoré, 0 échec. Sept images sources construites; 14 services QA démarrés, init Kafka terminée (code 0). Les vrais Keycloak, Spring AI/Qwen, MCP, OpenFeign, PostgreSQL, Kafka et les trois espaces navigateur ont été exercés. Ces preuves ne valent pas validation automatique des images suivantes. La recette Telegram externe utilise temporairement un bot QA distinct pour éviter tout conflit avec le poller officiel; sa validation sur les derniers correctifs reste à documenter.

- **Crédit et lecture IA :** années décimales converties exactement en mois entiers (1,5 an → 18 mois); mois fractionnaires refusés; durée seule complète le montant préexistant. Une nouvelle demande efface les valeurs partielles. Le tour courant explicite ne transmet pas l'historique au modèle; référence exacte obligatoire, zéro argument métier pour une lecture sans paramètre.
- **Web et Kafka :** lectures des comptes, historique, statut et notifications personnelles comparées aux API réelles; isolation des trois rôles, annulation, confirmation, rejeu, logout, reprise broker/consommateur, persistance PostgreSQL et H2 vérifiées. Un échec contextuel de notifications a été reproduit puis corrigé; retests réels avec et sans contexte PASS. La confirmation incertaine verrouille les nouvelles actions même sur HTTP 2xx.
- **Résilience :** MCP indisponible → UNAVAILABLE (28,525 s); Ollama volontairement inaccessible seulement pour le service QA → OFFLINE (2,459 s), après readiness authentifiée. Les opérations bancaires ordinaires restent disponibles. Le modèle Ollama partagé n'a jamais été arrêté.
- **Latence CPU :** fixture isolée, solde 69,136 s à froid observé, 7,693 / 7,580 s à chaud; navigateur réel, notifications 15,514 s sans historique et 23,871 s après une demande de statut (53,245 s). Le contexte est 4096 et la résidence 15 min; performances variables, aucun gain causal ou objectif de production revendiqué.
- **Telegram :** un seul poller par environnement et par token, commandes `/credit`, `/status`, `/help`, `/cancel` et conversation IA sur le même bot. Le correctif vérifié `9fb92f8` préserve l’association existante lors de `/start` et recontrôle la liaison avant d’interpréter un refus d’autorisation comme absence de liaison. Deux associations persistées ont passé les sondes internes réelles; aucune révocation/réassociation nécessaire pendant le diagnostic. Les 24 tests bot, 8 MCP et 40 Agent de ce commit et les empreintes privées inchangées sont documentés [ici](docs/evidence/telegram-association-correction-20261227.md). Les sondes internes ne remplacent pas une conversation Telegram externe. Voir le [protocole de recette](docs/TELEGRAM_AI_LIVE_QA.md).
- [Preuves agrégées de démarrage, reprise, lecture et persistance](docs/evidence/) et [rapport de vérification détaillé](docs/SPRING_AI_VERIFICATION.md).

## Sommaire

- [Fonctionnalités](#fonctionnalités)
- [Aperçu de l'application](#aperçu-de-lapplication)
- [Architecture](#architecture)
- [Démarrage rapide](#démarrage-rapide)
- [Parcours de démonstration](#parcours-de-démonstration)
- [Sécurité et fiabilité](#sécurité-et-fiabilité)
- [Tests et validation](#tests-et-validation)
- [Documentation](#documentation)

## Fonctionnalités

### Trois espaces, trois rôles

| Espace | Rôle Keycloak | Fonctionnalités |
| --- | --- | --- |
| Client | `CLIENT` | Consulter ses comptes, déposer une demande, suivre les décisions, associer Telegram et consulter ses notifications personnelles. |
| Conseiller | `CONSEILLER` | Examiner les dossiers, accepter ou refuser avec motif, filtrer par période, consulter les statistiques et le délai moyen de traitement. |
| Gestionnaire | `ADMIN` | Consulter le portefeuille, rechercher et trier les clients, créer des fiches et des comptes. Candidat onboarding : inscription complète, activation numérique d'une fiche existante et états de provisionnement. |

- **Dépôt multicanal** — formulaire Angular ou conversation Telegram via un véritable serveur MCP.
- **Confirmation explicite** — récapitulatif avant enregistrement, référence unique, état initial `PENDING`. L'annulation avant confirmation ne crée aucun crédit.
- **Notifications asynchrones** — les décisions sont transmises via Kafka et apparaissent dans le compte du client concerné.
- **Persistance et isolation** — données conservées après redémarrage, propriétaire vérifié côté serveur.
- **Interface responsive** — navigation par rôle, thèmes clair et sombre, tableaux et formulaires en français.

## Aperçu de l'application

### Espace client

![Tableau de bord et notifications du client](screenshots/academic-final-47d9ea8/angular-03-espace-client.png)

### Espace conseiller

![Demandes de crédit et indicateurs](screenshots/academic-final-47d9ea8/angular-12-decisions.png)

### Espace gestionnaire

![Administration : portefeuille et répertoire clients](screenshots/official-20261226/official-gestionnaire.png)

### Telegram et notifications

| Association Telegram | Notification de décision |
| --- | --- |
| ![Association sécurisée](screenshots/academic-final-47d9ea8/major-telegram-associated.png) | ![Notification liée à un crédit Telegram](screenshots/academic-final-47d9ea8/final-05-telegram-notification.png) |

Captures réelles, données fictives. Les captures Client/Conseiller/Telegram datent de la validation du 25 décembre ; le gestionnaire illustre la consolidation du 26 décembre. [Galerie des preuves](screenshots/README.md).

## Architecture

```mermaid
flowchart LR
    Web["Angular<br/>Client · Conseiller · Gestionnaire"]
    KC["Keycloak<br/>OIDC / PKCE"]
    GW["API Gateway"]
    E["Eureka"]
    C["Customer-Service"]
    A["Ebank-Service"]
    CR["Credit-Service"]
    MCP["MCP Server"]
    BOT["Telegram Bot"]
    T["Telegram"]
    H1[("H2 Clients")]
    H2[("H2 Comptes")]
    P[("PostgreSQL<br/>Crédits + Outbox")]
    K["Kafka KRaft"]
    N["Notification-Service"]
    NP[("PostgreSQL<br/>Notifications")]

    Web <-->|OIDC| KC
    Web -->|JWT| GW
    GW -.->|Découverte| E
    GW --> C
    GW --> A
    GW --> CR
    GW --> N
    C --> H1
    C -.->|Admin API limitée au groupe CLIENT - candidat| KC
    A --> H2
    A -->|Identité vérifiée| C
    CR -->|Identité vérifiée| C
    T <--> BOT
    BOT -->|Association| CR
    BOT -->|Streamable HTTP| MCP
    MCP -->|Outils authentifiés| CR
    CR --> P
    CR -->|Publication après commit| K
    K --> N
    N --> NP
```

Le service Crédit centralise les validations métier pour les deux canaux. Dans le candidat Spring AI, le Gateway et le bot existant appellent le même agent, qui utilise la route privée `/ai-mcp` du même MCP. Les commandes classiques conservent `/mcp` et restent utilisables même si l’agent est indisponible. Le diagramme détaillé de cette extension est dans [l’audit d’architecture](docs/SPRING_AI_ARCHITECTURE_AUDIT.md). La décision du conseiller est définitive et conserve sa justification.

### Stack technique

| Couche | Technologies |
| --- | --- |
| Backend | Java 21, Spring Boot 4.1.4, Spring Cloud 2025.1.6, Spring Security, Spring Data JPA |
| Frontend | Angular 22.3.4, TypeScript 6.0.3, RxJS, Node.js 22.24.0 |
| Infrastructure | Eureka, Spring Cloud Gateway WebFlux, Docker Compose, Nginx |
| Identité | Keycloak 26.8.2, OAuth 2.0 / OpenID Connect, PKCE S256, JWT |
| Données | H2 persistante pour clients/comptes, PostgreSQL 17.9 pour crédits/notifications, Flyway |
| Événements | Apache Kafka en mode KRaft, pattern Transactional Outbox, consommation idempotente |
| Chatbot | Python 3.12, Telegram Bot API, SDK MCP officiel |

### Organisation du dépôt

```text
Ebank-ms-app/
├── Customer-Service/        # Fiches clients et isolation
├── ebank-service/           # Comptes bancaires
├── credit-service/          # Demandes, décisions, liaison Telegram, outbox
├── notification-service/    # Consommateur Kafka et notifications
├── dicovery-sevice/         # Eureka (nom historique)
├── gateway-service/         # Point d'entrée API
├── ebank-angular/           # Portail Angular et tests frontend
├── mcp-server/              # Outils MCP authentifiés
├── telegram-bot/            # Conversations Telegram
├── keycloak/                # Configuration du realm
├── tests/                   # Scénarios d'intégration
├── scripts/                 # Vérification et migration contrôlée
├── docs/                    # Audits et documentation détaillée
├── screenshots/             # Preuves visuelles
└── docker-compose.yml
```

## Démarrage rapide

Ces instructions concernent une **nouvelle installation de démonstration** avec des volumes neufs. Ne pas les exécuter sur une installation existante pour remplacer son issuer, ses secrets ou ses volumes. Pour la migration vers 4200, consulter le [rapport de consolidation](docs/DEPLOYMENT_CONSOLIDATION.md).

### 1. Prérequis

- Git et Docker Desktop en mode conteneurs Linux.
- Docker Compose 2.24.4 ou supérieur.
- Ressources suffisantes pour 13 services et leur construction (à titre indicatif, le profil QA prévoit environ 7,6 Gio de plafonds mémoire pour ses services, hors Docker/WSL et compilation).
- PowerShell pour les commandes suivantes.

### 2. Cloner et configurer

```powershell
git clone https://github.com/wijdane-ARB/Ebank-ms-app.git
Set-Location Ebank-ms-app
Copy-Item .env.example .env
notepad .env
```

Compléter les valeurs vides à l'aide de secrets aléatoires locaux et différents :

| Variables | Utilisation |
| --- | --- |
| `EBANK_ADMIN_PASSWORD` | Administration Keycloak |
| `EBANK_AMAL_PASSWORD`, `EBANK_SAMIR_PASSWORD` | Clients de démonstration |
| `EBANK_CONSEILLER_PASSWORD`, `EBANK_GESTIONNAIRE_PASSWORD` | Comptes professionnels |
| `EBANK_POSTGRES_PASSWORD`, `EBANK_NOTIFICATION_DB_PASSWORD` | Deux bases PostgreSQL |
| `EBANK_BOT_KEY`, `EBANK_MCP_KEY`, `MCP_BOT_SECRET` | Trois clés internes distinctes, au moins 32 caractères chacune |

Exemple de configuration des ports, alignée sur le portail consolidé (uniquement si ces ports sont disponibles) :

```dotenv
EBANK_WEB_PORT=4200
EBANK_FRONTEND_ORIGIN=http://localhost:4200
EBANK_KEYCLOAK_PORT=28090
EBANK_KEYCLOAK_URL=http://localhost:28090
TELEGRAM_BOT_TOKEN=
EBANK_TELEGRAM_BOT_USERNAME=
```

Le token Telegram est facultatif. Sans token, aucun polling réel n'est lancé. Le fichier `.env` doit rester privé.

### 3. Démarrer les services

```powershell
docker compose -p ebank-demo -f docker-compose.yml -f compose.hardening.yml config --quiet
docker compose -p ebank-demo -f docker-compose.yml -f compose.hardening.yml up -d --build --wait --wait-timeout 420
docker compose -p ebank-demo -f docker-compose.yml -f compose.hardening.yml ps -a
```

Attendre les contrôles de santé et la fin de `kafka-init` avec le code de sortie 0. Le profil renforcé publie uniquement le portail et Keycloak en boucle locale.

| Accès | Adresse |
| --- | --- |
| Portail E-Bank | [http://localhost:4200](http://localhost:4200/) |
| Keycloak | [http://localhost:28090](http://localhost:28090/) |
| Console d'identité | [http://localhost:28090/admin/](http://localhost:28090/admin/) |

Les valeurs d'exemple du dépôt pour une installation neuve utilisent sinon le port Keycloak 18089. Les ports doivent être cohérents dans le fichier d'environnement. Une installation existante conserve son issuer pour préserver les identités historiques.

### 4. Se connecter

| Identifiant | Espace | Mot de passe |
| --- | --- | --- |
| `amal` | Client | Valeur locale de `EBANK_AMAL_PASSWORD` |
| `samir` | Client | Valeur locale de `EBANK_SAMIR_PASSWORD` |
| `conseiller` | Conseiller | Valeur locale de `EBANK_CONSEILLER_PASSWORD` |
| `gestionnaire` | Gestionnaire | Valeur locale de `EBANK_GESTIONNAIRE_PASSWORD` |

Pour arrêter sans supprimer les données :

```powershell
docker compose -p ebank-demo -f docker-compose.yml -f compose.hardening.yml stop
```

Relancer avec la même commande `up`, le même nom de projet et les mêmes volumes. Ne jamais utiliser `down -v` pour un environnement à conserver.

### 5. Activer Telegram

Créer un bot de test via [BotFather](https://t.me/BotFather). Dans le fichier `.env` privé, renseigner `TELEGRAM_BOT_TOKEN` et `EBANK_TELEGRAM_BOT_USERNAME` (sans @), puis recréer les services concernés avec la même configuration Compose :

```powershell
docker compose -p ebank-demo -f docker-compose.yml -f compose.hardening.yml up -d telegram-bot credit-service
```

Un seul processus de polling par token. Depuis l'espace client, créer un lien d'association temporaire, ouvrir le bot en conversation privée et confirmer le code à usage unique dans Angular. Essayer ensuite `/credit` ou `/status`.

## Parcours de démonstration

1. **Amal** saisit un montant et une durée dans Angular, vérifie le récapitulatif puis confirme. La référence apparaît dans son historique.
2. Amal associe Telegram et soumet une seconde demande en confirmant explicitement la conversation.
3. **Conseiller** consulte les deux dossiers, renseigne une décision et son motif, puis vérifie les indicateurs.
4. Amal retrouve les décisions et notifications dans son espace. **Samir** ne peut pas accéder aux données d'Amal.
5. **Gestionnaire** consulte le portefeuille et crée une fiche client, puis lui rattache un compte bancaire. Dans la version officielle actuelle, la création bancaire reste indépendante de Keycloak. Dans le candidat onboarding, le gestionnaire choisit explicitement une inscription complète ou active une fiche non liée ; la première connexion impose le changement du mot de passe. Aucun rapprochement automatique par nom ou e-mail.

```mermaid
sequenceDiagram
    participant U as Client
    participant W as Angular ou Telegram/MCP
    participant C as Crédit
    participant P as PostgreSQL + Outbox
    participant A as Conseiller
    participant K as Kafka
    participant N as Notifications

    U->>W: Montant et durée
    W-->>U: Récapitulatif
    U->>W: Confirmation explicite
    W->>C: Demande authentifiée
    C->>P: Crédit PENDING + événement CREATED
    C-->>U: Référence
    A->>C: Décision motivée
    C->>P: Décision finale + événement DECIDED
    C->>K: Publication après commit
    K->>N: Événement DECIDED
    N->>N: Persistance idempotente
    U->>N: Consulter ses notifications via Gateway
```

## Sécurité et fiabilité

- **Authentification** — OIDC Authorization Code avec PKCE S256, validation JWT, contrôle de l'issuer et de l'audience, gestion de l'expiration de session.
- **Autorisation** — les routes Angular sont protégées et les microservices appliquent leurs propres restrictions. ADMIN n'accorde pas les permissions de décision de crédit ni les notifications des clients.
- **Isolation** — le propriétaire est dérivé du couple signé `(iss, sub)`, jamais du nom ou de l'identifiant fourni par le navigateur.
- **MCP** — serveur interne, clés de service séparées, preuve d'association Telegram à usage limité et aucune connexion directe du chatbot à PostgreSQL.
- **Idempotence** — clé de soumission, décision finale non modifiable, outbox transactionnelle, UUID stable et contrainte d'unicité pour les notifications. La livraison Kafka est au moins une fois.
- **Persistance** — volumes dédiés, sauvegardes privées et migration contrôlée. Aucune notification synthétique créée pour les anciens crédits migrés.

### API principales (via Gateway)

| Méthode | Endpoint | Rôle |
| --- | --- | --- |
| POST | `/api/credits` | CLIENT |
| GET | `/api/credits/page` | CLIENT |
| GET | `/api/notifications` | CLIENT |
| POST | `/api/telegram/link` | CLIENT |
| GET | `/api/advisor/dashboard` | CONSEILLER |
| POST | `/api/advisor/credits/{id}/decision` | CONSEILLER |
| GET | `/api/customers`, `/api/accounts` | ADMIN : ensemble ; CLIENT : périmètre propre |
| POST | `/api/customers`, `/api/accounts` | ADMIN |

## Tests et validation

La validation locale du **26 décembre 2026** est documentée dans [GESTIONNAIRE_VERIFICATION.md](docs/GESTIONNAIRE_VERIFICATION.md).

| Validation locale rapportée | Résultat |
| --- | --- |
| Angular : modèles, sessions, notifications, dates et idempotence | 27 tests réussis |
| Java : six modules | 34 tests réussis, 2 PostgreSQL opt-in ignorés |
| Python : Telegram et MCP | 9 tests réussis (API Telegram simulée) |
| Navigateur : quatre comptes, trois rôles | 21 contrôles réussis |
| Administration | 5 scénarios réussis |
| Régression client/conseiller | 4 scénarios réussis |
| Kafka : reprise, rejeu et persistance | 7 scénarios réussis |
| Persistance H2 | Empreinte canonique identique après redémarrage |
| Consolidation | 13 crédits historiques et 9 notifications préservés |
| Telegram externe après migration | 1 nouvelle demande réelle de démonstration, vérifiée en PostgreSQL |

Au terme du test, 14 crédits étaient présents et 9 notifications conservées. La nouvelle demande était en attente. Les tests réels de décision/notification et de reprise Kafka figurent dans les rapports. Le déploiement consolidé compte 13 services en exécution et un conteneur d'initialisation Kafka terminé avec succès.

### Intégration continue

Le workflow [GitHub Actions](.github/workflows/ci.yml) couvre les modules Java, une migration PostgreSQL isolée, les tests Python, TypeScript, une sélection de tests frontend, la compilation Angular et les variantes Compose. Les tests navigateur et Telegram externes sont réalisés séparément.

- [CI de la branche gestionnaire](https://github.com/wijdane-ARB/Ebank-ms-app/actions/runs/51975047717) : réussie.
- [CI après fusion sur main](https://github.com/wijdane-ARB/Ebank-ms-app/actions/runs/51975166898), consultée le 26 décembre : **10 jobs réussis sur 10** après relance du job `ebank-service` (le premier essai avait rencontré une limitation HTTP 429 de Maven Central).

Consulter le badge CI en haut de page pour l’état courant de main (pas une preuve de CI distante pour la branche locale non publiée). Le workflow candidat inclut également le module Agent, les tests Python avec dépendances verrouillées et la validation Compose AI. La recette externe Telegram, le vrai navigateur et la mesure Ollama locale restent des preuves séparées. Pour un nouveau checkout et des identifiants QA indépendants, suivre le [guide reproductible](docs/SPRING_AI_QA_GUIDE.md). Ne pas exécuter les tests d’intégration mutatifs sur les données d’une installation conservée.

## Documentation

| Document | Contenu |
| --- | --- |
| [Revue gestionnaire](docs/GESTIONNAIRE_VERIFICATION.md) | Authentification, administration et résultats de régression |
| [Activation numérique sécurisée](docs/SECURE_CUSTOMER_ONBOARDING.md) | Architecture, provisionnement, configuration privée et recette |
| [Assistant Spring AI : validation](docs/SPRING_AI_VERIFICATION.md) | Résultats locaux, preuve de latence et état de la recette Docker isolée |
| [Assistant Spring AI : architecture](docs/SPRING_AI_ARCHITECTURE_AUDIT.md) | Limites des rôles, MCP, confirmation, résilience et modèle local |
| [Rapport de recette onboarding](docs/SECURE_ONBOARDING_VERIFICATION.md) | Tests réels, résultats et limites du candidat non déployé |
| [Bootstrap Keycloak](keycloak/ONBOARDING_BOOTSTRAP.md) | Délégation FGAP et compte de service limité |
| [Audit de sécurité](docs/ADMIN_SECURITY_AUDIT.md) | Autorisations, tests et limites |
| [Consolidation du déploiement](docs/DEPLOYMENT_CONSOLIDATION.md) | Sauvegardes, migration, vérification et retour arrière |
| [Revue académique](docs/ACADEMIC_RELEASE_REVIEW.md) | Architecture finale, Kafka et notifications |
| [Régression intégrée](docs/MAJOR_LIVE_REGRESSION.md) | Scénarios historiques et preuves |
| [Serveur MCP](mcp-server/README.md) · [Telegram Bot](telegram-bot/README.md) | Configuration et outils |
| [Durcissement du déploiement](DEPLOYMENT_HARDENING.md) | Isolation et contraintes de production |
| [Galerie des captures](screenshots/README.md) | Index des preuves visuelles |

**Périmètre :** démonstration académique locale. L'onboarding reste un candidat validé sur une pile QA séparée et désactivé par défaut ; sa mise en service officielle nécessite une décision et une procédure de sauvegarde/cutover distinctes. La pagination gestionnaire reste locale et Kafka privilégie le laboratoire mono-broker. Une exploitation bancaire réelle nécessiterait notamment TLS, politique et gestion de secrets dédiée, canal d'invitation sécurisé, haute disponibilité, supervision, tests de charge, sécurité et conformité.

---

**Wijdane AARROUB** · Master SDIA — ENSET Mohammedia

[GitHub](https://github.com/wijdane-ARB)

### Démonstration Spring AI (recette isolée)

La vidéo réelle silencieuse `Ebank_Spring_AI_Demo_Silent_Final.mp4` (2 min 22, 15 scènes) et les 27 captures QA sont incluses dans l'archive locale de revue; voir le [rapport de validation](docs/SPRING_AI_VERIFICATION.md). Le montage raccourcit les attentes, sans simuler de résultat, et ne prétend pas montrer une conversation Telegram externe validée.
