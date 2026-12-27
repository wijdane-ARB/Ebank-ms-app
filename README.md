# E-Bank — Plateforme bancaire distribuée

> **Déploiement local officiel actualisé le 27 décembre 2026 :** Spring AI actif sur http://localhost:4200, issuer 28090. 14 services validés, pile QA arrêtée, données et identités officielles préservées. Voir [rapport de migration vérifiée](docs/OFFICIAL_SPRING_AI_MIGRATION.md). Les mentions historiques QA sont les preuves du candidat avant bascule. Aucun push/merge.

**Gestion sécurisée des comptes et des demandes de crédit, depuis le web et Telegram.**

[![CI](https://github.com/wijdane-ARB/Ebank-ms-app/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/wijdane-ARB/Ebank-ms-app/actions/workflows/ci.yml)
![Java](https://img.shields.io/badge/Java-21-ED8B00)
![Spring Boot](https://img.shields.io/badge/Spring%20Boot-4.1.4-6DB33F)
![Angular](https://img.shields.io/badge/Angular-22.3.4-DD0031)
![Kafka](https://img.shields.io/badge/Apache%20Kafka-KRaft-231F20)
![Keycloak](https://img.shields.io/badge/Keycloak-26.8.2-4D4D4D)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED)

Projet académique présenté par **Wijdane AARROUB** — Master Systèmes Distribués et Intelligence Artificielle, ENSET Mohammedia, sous l’encadrement du Pr. Mohamed Youssfi.

> **Version académique officielle, 27 décembre 2026.** 14 services permanents, trois espaces sécurisés, onboarding numérique et un bot Telegram unifié classique/IA. Les anciennes captures sont conservées à titre historique ; les captures ci-dessous proviennent de la version officielle après migration. Données de démonstration.

![Portail E-Bank — mode sombre](screenshots/official-full-dark-20261227/connexion.jpg)

L'activation numérique sécurisée est déployée. Voir [architecture onboarding](docs/SECURE_CUSTOMER_ONBOARDING.md) et [recette](docs/SECURE_ONBOARDING_VERIFICATION.md).

## Extension E-Bank Assistant (Spring AI)

Branche locale non fusionnée `feature/spring-ai-banking-agent`. Un agent Spring Boot / Spring AI avec ChatClient, MCP Streamable HTTP, JWT, Eureka et Gateway, intégré à Angular et **au même bot Telegram bancaire existant** : commandes classiques et dialogue IA naturel dans une seule conversation privée. Aucun second bot permanent, aucun compte ou stockage crédit parallèle. Les deux modes partagent la même association vérifiée, le même service MCP (routes privées distinctes), le même Credit Service, les mêmes bases et l’outbox Kafka. **Ollama Qwen2.5:7b local exclusivement pour cette recette** ; aucune clé OpenAI, profil externe ni appel payant. Aucun modèle ne décide des crédits. Les demandes sont préparées puis confirmées explicitement, sous contrôle métier. Les capacités sont limitées par rôle et propriétaire.

- [Audit initial et architecture](docs/SPRING_AI_ARCHITECTURE_AUDIT.md)
- [Démarrage QA, démonstration, rollback](docs/SPRING_AI_QA_GUIDE.md)
- [Collection Postman sans secrets](docs/Ebank_AI_QA.postman_collection.json)
- [Rapport de vérification](docs/SPRING_AI_VERIFICATION.md) — résultats exécutés et limites, distincts du protocole.

**Application officielle :** 4200/28090, 14 services ; candidat QA arrêté après migration validée. Ollama local uniquement, aucun Discord, aucune clé payante ni donnée bancaire réelle.

**Version de stabilisation locale, 27 décembre : 186 tests réussis** (Java Agent 44, autres Java 52, Angular 48, Telegram Python 26, MCP Python 16). Code applicatif figé `92847ecf`, construit depuis checkout propre et archive source ; image Agent source `sha256:e6c4c559c7d9d9ddb158dd4a0fc4bfd75911d555d04a1910f77ee677d758e61e`, image archive `sha256:dd89c1603b9e1af343e6c4316b98dfc74f58fa4c0d7bcc4c888a1a5008c8caac`, JAR SHA-256 identique `bb67d81164d1f240ee4986a58985d33a6ab5529600d9edd33a7e6b6d8d651a59`. Les tests et l'identité des images antérieures (164 tests) sont conservés dans le rapport historique, sans confusion de versions.

- **Crédit et assistant :** années décimales converties exactement en mois entiers (1,5 an → 18 mois), mois fractionnaires refusés, réponse de durée seule complète le montant sans l'altérer. Question de processus et suivi informatif sans brouillon : 204/154 ms. Les lectures précises n'envoient pas l'historique précédent au modèle.
- **Web et résilience bancaire :** trois rôles navigateur, comptes/historique/statut/notifications, confirmation distincte, annulation/rejeu, deux crédits classiques, décisions et indicateurs conseiller, onboarding et persistance H2 PASS. Crédit ANGULAR confirmé par IA avec broker arrêté/outbox durable, consommateur arrêté/décision, reprise, rejeu exact et persistance des deux PostgreSQL PASS ; transitoires 503/500 consignés, pas de soumission ni rejeu supplémentaire.
- **Pannes finales :** suite All EXIT 0 après correction de readiness de test ; MCP `UNAVAILABLE` 28,103 s, Ollama `OFFLINE` 2,872 s, banque ordinaire disponible. Commandes classiques internes sous fournisseur inaccessible : statut/annulation, ancien callback sans écriture, consentement explicite et rejeu unique avec vraie création outbox TELEGRAM. Transport Telegram externe non exercé ; dépendances QA rétablies. Ollama partagé jamais arrêté.
- **Latence CPU :** solde réel navigateur à froid 90,825 s, autres lectures 22–61 s, conseiller 58,818 s, gestionnaire 49,485 s. Le modèle reste CPU local, contexte 4096 et résidence 15 min ; résultats variables, pas de SLA.
- **Telegram :** un seul bot bancaire, avec commandes classiques et chat IA. Dépôts externes, décisions pendant arrêt consommateur, reprise/rejeu unique et annulation validés en QA ; après migration, deux nouvelles demandes via le bot officiel ont été enregistrées et vérifiées dans le portail, avec suivi réel de la demande IA acceptée. Voir les preuves de démonstration ci-dessous.
- [Rapport de stabilisation actuel](docs/FINAL_STABILIZATION_REPORT.md) ; [recette précédente identifiée (historique)](docs/SPRING_AI_VERIFICATION.md) ; [séquence manuelle Telegram](docs/TELEGRAM_AI_LIVE_QA.md).

Le dépôt/configuration/README/architecture et les démonstrations du PDF sont distingués de la vidéo réelle silencieuse et du ZIP additionnels demandés. Spring AI est également cité dans les supports de septembre ; il est inclus dans la recette convenue. Aucune URL cloud publique ; migration locale officielle achevée.

## Sommaire

- [Fonctionnalités](#fonctionnalités)
- [Démonstration intégrale](#démonstration-intégrale--mode-sombre-et-cinq-sessions-authentifiées)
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
| Gestionnaire | `ADMIN` | Consulter le portefeuille, rechercher et trier les clients, créer des fiches et des comptes. Inscription complète, activation numérique d'une fiche existante et états de provisionnement. |

- **Dépôt multicanal** — formulaire Angular ou conversation Telegram via un véritable serveur MCP.
- **Confirmation explicite** — récapitulatif avant enregistrement, référence unique, état initial `PENDING`. L'annulation avant confirmation ne crée aucun crédit.
- **Notifications asynchrones** — les décisions sont transmises via Kafka et apparaissent dans le compte du client concerné.
- **Persistance et isolation** — données conservées après redémarrage, propriétaire vérifié côté serveur.
- **Interface responsive** — navigation par rôle, thèmes clair et sombre, tableaux et formulaires en français.

## Démonstration intégrale — mode sombre et cinq sessions authentifiées

**[▶ Vidéo finale : démonstration en conditions réelles, sans voix ni sous-titres](docs/demo/Ebank_Complete_Live_Dark_Demo.mp4)**

Démonstration du 27 décembre, sur le portail officiel local : **4 min 11 s, 25 séquences réelles**, sans voix ni sous-titres. Les temps d’attente ont été raccourcis au montage. Cinq personnes connectées (nom visible en haut à droite) : **Amal, Samir, Nour, Lina et Yasmine**. Yasmine est une nouvelle cliente de démonstration inscrite par Lina ; accès numérique activé, compte épargne de 250,50 MAD créé et changement initial du mot de passe imposé. Les quatre assistants Spring AI ont répondu avec les droits et données de leur rôle.

| Canal | Montant | Durée | État vérifié |
|---|---:|---:|---|
| Angular | 7 250 MAD | 12 mois | Refusée avec motif par Nour |
| Telegram classique | 8 550 MAD | 18 mois | En attente, enregistrée une seule fois |
| Telegram IA | 11 500 MAD | 24 mois | Confirmée par l'utilisatrice, acceptée par Nour, statut Telegram vérifié |

Une seule demande par montant/canal ; deux notifications de décision reçues par Amal ; refus d'accès croisé pour Samir. Les anciens crédits et clients n'ont pas été écrasés. Les tests de récupération Kafka et de persistance après redémarrage antérieurs restent documentés dans le rapport de vérification ; aucune panne n'a été provoquée sur la pile officielle pendant ce tournage. [Provenance des séquences](docs/demo/Full_Demo_Provenance.json).

| Amal : comptes et crédit | Samir : espace personnel |
|---|---|
| ![Amal](screenshots/official-full-dark-20261227/amal-comptes.jpg) | ![Samir](screenshots/official-full-dark-20261227/samir-comptes.jpg) |

| Lina : onboarding | Yasmine : accès sécurisé et compte |
|---|---|
| ![Lina](screenshots/official-full-dark-20261227/lina-inscription.jpg) | ![Yasmine](screenshots/official-full-dark-20261227/yasmine-premiere-session.jpg) |

| Changement obligatoire du mot de passe | Création du compte |
|---|---|
| ![Keycloak](screenshots/official-full-dark-20261227/keycloak-premier-mot-de-passe.png) | ![Compte](screenshots/official-full-dark-20261227/lina-compte-cree.jpg) |

| Nour : refus motivé | Nour : acceptation |
|---|---|
| ![Refus](screenshots/official-full-dark-20261227/nour-refus.jpg) | ![Acceptation](screenshots/official-full-dark-20261227/nour-acceptation.jpg) |

| Historique et canaux | Notifications Kafka |
|---|---|
| ![Historique](screenshots/official-full-dark-20261227/amal-historique.jpg) | ![Notifications](screenshots/official-full-dark-20261227/amal-notifications.jpg) |

| Telegram classique | Telegram IA | Statut réel accepté |
|---|---|---|
| ![Classique](screenshots/official-full-dark-20261227/telegram-classique.jpg) | ![Préparation IA](screenshots/official-full-dark-20261227/telegram-ia-recap.jpg) | ![Suivi](screenshots/official-full-dark-20261227/telegram-statut-accepte.jpg) |

| Assistant client Amal | Assistant client Samir |
|---|---|
| ![Amal IA](screenshots/official-full-dark-20261227/amal-assistant.jpg) | ![Samir IA](screenshots/official-full-dark-20261227/samir-assistant.jpg) |

| Assistant conseiller | Assistant gestionnaire |
|---|---|
| ![Nour IA](screenshots/official-full-dark-20261227/nour-assistant.jpg) | ![Lina IA](screenshots/official-full-dark-20261227/lina-assistant.jpg) |


### Galerie complémentaire du parcours en direct

| Connexion | Association Telegram |
|---|---|
| ![Connexion](screenshots/official-full-dark-20261227/connexion.jpg) | ![Association](screenshots/official-full-dark-20261227/association-telegram.jpg) |

| Dépôt Angular | Indicateurs conseiller |
|---|---|
| ![Crédit Angular](screenshots/official-full-dark-20261227/angular-depot.jpg) | ![Indicateurs](screenshots/official-full-dark-20261227/nour-indicateurs.jpg) |

| Historique personnel de Samir |
|---|
| ![Historique de Samir](screenshots/official-full-dark-20261227/samir-historique.jpg) |

Les preuves historiques, y compris les premières versions de l'interface, sont classées dans la [galerie complète](screenshots/README.md). Elles ne remplacent pas les captures de la version officielle.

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
    BOT["Telegram Bot unifié"]
    AI["Spring AI Agent"]
    OLL["Ollama local · Qwen2.5:7b"]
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
    GW --> AI
    C --> H1
    C -.->|Admin API limitée au groupe CLIENT| KC
    A --> H2
    A -->|Identité vérifiée| C
    CR -->|Identité vérifiée| C
    T <--> BOT
    BOT -->|Association| CR
    BOT -->|Commandes classiques /mcp| MCP
    BOT -->|Conversation naturelle| AI
    AI -->|Outils privés /ai-mcp| MCP
    AI --> OLL
    MCP -->|Outils authentifiés| CR
    CR --> P
    CR -->|Publication après commit| K
    K --> N
    N --> NP
```

Le service Crédit centralise les validations métier pour les deux canaux. Dans la version officielle Spring AI, le Gateway et le bot existant appellent le même agent, qui utilise la route privée `/ai-mcp` du même MCP. Les commandes classiques conservent `/mcp` et restent utilisables même si l’agent est indisponible. Le diagramme détaillé de cette extension est dans [l’audit d’architecture](docs/SPRING_AI_ARCHITECTURE_AUDIT.md). La décision du conseiller est définitive et conserve sa justification.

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
| Assistant IA | Spring AI, MCP Streamable HTTP, Ollama local, Qwen2.5:7b |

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
├── ai-agent-service/        # Assistant IA local et confirmation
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

> **Installation officielle existante :** utiliser le lanceur canonique déjà configuré et les volumes préservés, conformément au [rapport de migration](docs/OFFICIAL_SPRING_AI_MIGRATION.md). Les commandes ci-dessous ne sont pas une procédure de migration.

Ces instructions concernent une **nouvelle installation de démonstration** avec des volumes neufs. Ne pas les exécuter sur une installation existante pour remplacer son issuer, ses secrets ou ses volumes. Pour la migration vers 4200, consulter le [rapport de consolidation](docs/DEPLOYMENT_CONSOLIDATION.md).

### 1. Prérequis

- Git et Docker Desktop en mode conteneurs Linux.
- Docker Compose 2.24.4 ou supérieur.
- Ressources suffisantes pour 14 services et leur construction (à titre indicatif, le profil QA prévoit environ 7,6 Gio de plafonds mémoire pour ses services, hors Docker/WSL et compilation).
- PowerShell pour les commandes suivantes.
- Ollama installé localement ; modèle `qwen2.5:7b` disponible (`ollama pull qwen2.5:7b`).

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

Pour le profil IA local, renseigner aussi `EBANK_AI_ENABLED=true`, `EBANK_AI_PROVIDER=ollama`, `EBANK_AI_MODEL=qwen2.5:7b`, `EBANK_OLLAMA_URL=http://host.docker.internal:11434`, et quatre secrets distincts (`MCP_AI_SECRET`, `MCP_AI_CONFIRM_SECRET`, `EBANK_AI_BOT_KEY`, `EBANK_AI_TELEGRAM_KEY`). Laisser `EBANK_AI_EXTERNAL_AUTHORIZED=false` et `EBANK_OPENAI_KEY=` vide. Pour l'activation numérique, suivre le [bootstrap Keycloak](keycloak/ONBOARDING_BOOTSTRAP.md) ; n'activer `EBANK_ONBOARDING_ENABLED=true` qu'après configuration du service account dédié. Le token Telegram est facultatif. Sans token, aucun polling réel n'est lancé. Activer `EBANK_AI_TELEGRAM_ENABLED=true` seulement après configuration du bot et des clés. Le fichier `.env` doit rester privé.

### 3. Démarrer les services

```powershell
docker compose -p ebank-demo -f docker-compose.yml -f compose.hardening.yml -f compose.ai.yml config --quiet
docker compose -p ebank-demo -f docker-compose.yml -f compose.hardening.yml -f compose.ai.yml up -d --build --wait --wait-timeout 420
docker compose -p ebank-demo -f docker-compose.yml -f compose.hardening.yml -f compose.ai.yml ps -a
```

Attendre les contrôles de santé des 14 services et la fin de `kafka-init` avec le code de sortie 0. Le profil renforcé publie uniquement le portail et Keycloak en boucle locale.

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
docker compose -p ebank-demo -f docker-compose.yml -f compose.hardening.yml -f compose.ai.yml stop
```

Relancer avec la même commande `up`, le même nom de projet et les mêmes volumes. Ne jamais utiliser `down -v` pour un environnement à conserver.

### 5. Activer Telegram

Créer un bot de test via [BotFather](https://t.me/BotFather). Dans le fichier `.env` privé, renseigner `TELEGRAM_BOT_TOKEN` et `EBANK_TELEGRAM_BOT_USERNAME` (sans @), puis recréer les services concernés avec la même configuration Compose :

```powershell
docker compose -p ebank-demo -f docker-compose.yml -f compose.hardening.yml -f compose.ai.yml up -d telegram-bot credit-service
```

Un seul processus de polling par token. Depuis l'espace client, créer un lien d'association temporaire, ouvrir le bot en conversation privée et confirmer le code à usage unique dans Angular. Essayer ensuite `/credit` ou `/status`.

## Parcours de démonstration

[Voir la démonstration complète en vidéo](#démonstration-intégrale--mode-sombre-et-cinq-sessions-authentifiées).

1. **Amal** saisit un montant et une durée dans Angular, vérifie le récapitulatif puis confirme. La référence apparaît dans son historique.
2. Amal associe Telegram et soumet une seconde demande en confirmant explicitement la conversation.
3. **Conseiller** consulte les deux dossiers, renseigne une décision et son motif, puis vérifie les indicateurs.
4. Amal retrouve les décisions et notifications dans son espace. **Samir** ne peut pas accéder aux données d'Amal.
5. **Gestionnaire** consulte le portefeuille et crée une fiche client, puis lui rattache un compte bancaire. Le gestionnaire choisit explicitement une inscription complète ou active une fiche non liée ; la première connexion impose le changement du mot de passe. Aucun rapprochement automatique par nom ou e-mail.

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

La validation historique du **26 décembre 2026** est documentée dans [GESTIONNAIRE_VERIFICATION.md](docs/GESTIONNAIRE_VERIFICATION.md).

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

Au terme de cette recette historique (avant Spring AI), 14 crédits étaient présents et 9 notifications conservées. La nouvelle demande était en attente. Les tests réels de décision/notification et de reprise Kafka figurent dans les rapports. À ce stade historique, le déploiement consolidé comptait 13 services en exécution et un conteneur d'initialisation Kafka terminé avec succès.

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
| [Rapport de recette onboarding](docs/SECURE_ONBOARDING_VERIFICATION.md) | Tests réels et limites du candidat testé avant déploiement |
| [Bootstrap Keycloak](keycloak/ONBOARDING_BOOTSTRAP.md) | Délégation FGAP et compte de service limité |
| [Audit de sécurité](docs/ADMIN_SECURITY_AUDIT.md) | Autorisations, tests et limites |
| [Consolidation du déploiement](docs/DEPLOYMENT_CONSOLIDATION.md) | Sauvegardes, migration, vérification et retour arrière |
| [Revue académique](docs/ACADEMIC_RELEASE_REVIEW.md) | Architecture finale, Kafka et notifications |
| [Régression intégrée](docs/MAJOR_LIVE_REGRESSION.md) | Scénarios historiques et preuves |
| [Serveur MCP](mcp-server/README.md) · [Telegram Bot](telegram-bot/README.md) | Configuration et outils |
| [Durcissement du déploiement](DEPLOYMENT_HARDENING.md) | Isolation et contraintes de production |
| [Galerie des captures](screenshots/README.md) | Index des preuves visuelles |

### Résultats de la version officielle et limites

- Source applicative validée : `92847ecf`. La stabilisation du 27 décembre rapporte 186 tests automatisés réussis ; voir [rapport final](docs/FINAL_STABILIZATION_REPORT.md).
- Migration locale validée : 14 services permanents, Keycloak sur 28090, portail sur 4200. La [matrice de conformité](docs/FINAL_ACADEMIC_COMPLIANCE_VERDICT.md) correspond au candidat testé avant la migration ; le [rapport de migration](docs/OFFICIAL_SPRING_AI_MIGRATION.md) et la vidéo officielle complètent ces preuves.
- Les vérifications de reprise Kafka, rejeu et persistance ont été réalisées en QA : [preuves visuelles](screenshots/academic-final-47d9ea8/), [complément Telegram](docs/FINAL_TELEGRAM_LIVE_ADDENDUM.md). Le tournage final n'a pas provoqué de panne du déploiement officiel.
- Pour la dernière vidéo, les trois crédits affichés ont bien été créés par l'application ; le statut Telegram de la demande IA acceptée a été vérifié. La confirmation Telegram a été réalisée par l'utilisatrice ; aucun clic n'a été simulé.
- Mémoire conversationnelle actuelle : historique web en mémoire, réinitialisé à l'actualisation ou à la déconnexion ; session serveur en mémoire avec expiration après 600 secondes. Le contexte IA contient au maximum trois messages utilisateur antérieurs et certaines lectures précises n'utilisent pas cet historique. La confirmation de crédit expire séparément après 180 secondes. Une mémoire durable sécurisée n'est pas incluse dans cette version.

### Vidéos complémentaires (archives)

- [Démonstration officielle précédente, 2 min 49](docs/demo/Ebank_Official_Complete_Demo_Silent.mp4) ([provenance](docs/demo/Ebank_Official_Complete_Demo_Provenance.json)) : preuves réelles, y compris séquences QA historiques.
- [Montage intermédiaire en mode sombre](docs/demo/Ebank_Official_Dark_Mode_Complete.mp4) ([provenance](docs/demo/Dark_Mode_Provenance.json)) : remplacé par la vidéo finale de 4 min 11.

**Périmètre :** démonstration académique locale. L'onboarding et Spring AI sont intégrés à la pile officielle après recette et migration sauvegardée ; les nouveaux déploiements doivent configurer explicitement les secrets et permissions requis. La pagination gestionnaire reste locale et Kafka privilégie le laboratoire mono-broker. Une exploitation bancaire réelle nécessiterait notamment TLS, politique et gestion de secrets dédiée, canal d'invitation sécurisé, haute disponibilité, supervision, tests de charge, sécurité et conformité.

---

**Wijdane AARROUB** · Master SDIA — ENSET Mohammedia

[GitHub](https://github.com/wijdane-ARB)
