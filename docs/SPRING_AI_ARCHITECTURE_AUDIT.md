# E-Bank Assistant — audit initial et architecture

**27 décembre 2026 — branche locale `feature/spring-ai-banking-agent`, worktree `D:\E-Bank-Spring-AI-20261227`.** Aucun push, aucune fusion, aucune modification des volumes ou du déploiement officiel.

## 1. État de départ vérifié avant modification

| Élément | Constat |
|---|---|
| GitHub | `git ls-remote` : `main` = `e4b55a74e68ea236c82787325be70290bbf59a48` |
| Source locale | `feature/secure-customer-onboarding` = `a566848`, arbre propre, descendant de `e4b55a7`. Onboarding sécurisé conservé dans le nouveau worktree. |
| Déploiement officiel | `ebank-academic-final-qa2`, port 4200, Keycloak 28090, 13 services. Le dernier rapport de recette du 26/12 a confirmé les images exactes Customer v2, Gateway et Angular onboarding, 4 clients, 7 comptes, 14 crédits, 9 notifications. Le 27/12 Docker Desktop est **manuellement en pause** : interrogation des images/conteneurs et nouvelle validation réelle Docker impossible avant reprise autorisée. Les chiffres précédents ne sont pas présentés comme une nouvelle mesure. |
| Versions existantes | Java 21, Spring Boot 4.1.4, Cloud 2025.1.6, Angular 22, Keycloak 26.8.2, Kafka KRaft 4.4.0, PostgreSQL 17.9, MCP Python 1.30.0 Streamable HTTP. |
| Compatibilité | Spring AI **2.0.x** supporte Boot 4.1.x selon la [documentation officielle](https://docs.spring.io/spring-ai/reference/2.0/getting-started.html). La série 2.1 requiert Boot 4.2.x; ne pas mettre à jour toute la plateforme. 2.0.1 résolu et compilé avec le BOM existant. [Spring Cloud OpenFeign](https://docs.spring.io/spring-cloud-openfeign/reference/spring-cloud-openfeign.html) : version 5.0.4 gérée par le BOM Cloud 2025.1.6. |
| Ressources | D: ~78,6 GB libres; ~13,9 GB mémoire physique libre au moment de l'audit avec Docker en pause. Compose v5.7.1. Pas de quota Docker mesurable tant que le daemon est en pause. |
| Ollama | 0.40.24, `qwen2.5:7b`, 4,683,087,332 octets, digest `845dbda0ea48ed749caafd9e6037047aa19acfcfd82e704d7ca97d631a0b697e`; `/api/show` annonce completion/tools. Test réel `/api/chat` avec une fonction fictive `demo_add(7,5)` : appel correctement structuré, 45,183 ms à froid. Aucun renseignement bancaire transmis. |

## 2. Architecture logique (14 services permanents quand l'option est activée)

```mermaid
flowchart LR
  W[Angular: 4200] --> GW[Gateway OAuth2]
  U[Utilisateur Telegram privé] --> TB[Bot Telegram]
  W --> KC[Keycloak: 28090]
  GW --> C[Customer Service]
  GW --> A[Ebank Service / OpenFeign]
  GW --> CR[Credit Service]
  GW --> N[Notification service]
  A -->|JWT utilisateur| C
  TB -->|Commandes classiques| MCP[Serveur MCP Python]
  TB -->|Clé interne + id Telegram vérifié| AI[Spring AI Agent]
  GW -->|JWT vérifié| AI
  AI -->|ChatClient; intention seulement| O[Ollama local Qwen]
  AI -. facultatif, autorisation explicite .-> OA[OpenAI]
  AI -->|MCP Streamable HTTP, contexte hors prompt| MCP
  MCP -->|JWT, lecture limitée| C & A & CR & N
  MCP -->|clé machine dédiée, liaison vérifiée| CR
  CR --> PG[(PostgreSQL crédit + outbox)]
  CR --> K[Kafka]
  K --> N
  N --> NP[(PostgreSQL notifications)]
  GW & AI & C & A & CR & N --> E[Eureka]
```

Le réseau `ai-banking` interne joint MCP uniquement aux services métier nécessaires et Keycloak; `mcp-plane` demeure séparé des bases et du réseau Kafka; l'agent ne rejoint aucune base ni le broker. `ai-egress` est nécessaire pour l'accès au modèle hôte. Le fournisseur Ollama est limité aux hôtes locaux explicitement autorisés. Aucun nouveau port publié, aucune base propre à l'agent, un unique service additionnel. `/internal/ai/**` n'est jamais routé par le Gateway. MCP `/mcp` historique est conservé; le nouveau `/ai-mcp` utilise identité par requête et deux clés indépendantes. L'ancienne autorisation Telegram n'est pas partagée avec l'agent.

## 3. Demande de crédit confirmée

```mermaid
sequenceDiagram
  actor Client
  participant UI as Angular ou Bot privé
  participant AI as Spring AI Agent
  participant LLM as Ollama ChatClient
  participant MCP as MCP /ai-mcp
  participant Credit as Credit Service
  participant DB as PostgreSQL + outbox
  Client->>UI: Je souhaite 30 000 DH sur 24 mois
  UI->>AI: chat + session + identité authentifiée
  AI->>LLM: texte filtré, outils autorisés uniquement
  LLM->>AI: choix prepare_credit(amount,durationMonths)
  AI->>MCP: contexte authentifié hors arguments modèle
  MCP->>Credit: validation identité/paramètres sans insertion
  MCP-->>AI: exact montant/durée, confirmation requise
  AI-->>UI: operationId UUID + expiration + résumé
  alt Annuler / expiration / abandon
    UI->>AI: cancel exact operationId
    AI-->>UI: aucun crédit soumis
  else Validation explicite
    Client->>UI: bouton Confirmer
    UI->>AI: POST confirm, session/operationId
    AI->>AI: propriétaire, rôle, expiration, consommation sous verrou
    AI->>MCP: submit_confirmed_credit + clé de confirmation transport
    MCP->>Credit: POST sécurisé idempotent ou grant Telegram existant
    Credit->>DB: écriture crédit et outbox dans la transaction
    Credit-->>AI: référence réelle via MCP
    AI-->>UI: reçu vérifié; aucun résultat inventé
  end
```

L'IA n'a **aucun outil de décision** (accepter/refuser), de création de compte ou de provisionnement. Le modèle choisit un outil autorisé; le serveur forme ensuite une réponse métier à partir de la sortie MCP; les résultats bancaires bruts ne sont pas réinjectés au modèle. Les montants/durées exacts sont validés côté serveur. En cas de réponse de confirmation perdue, état incertain, pas de retry financier automatique. Les rôles multiples sont refusés par l'agent (fail-closed) même si les tableaux de bord historiques ont leur priorité habituelle.

## 4. Frontières, limitations et données

- Contexte web: JWT Keycloak validé par Gateway, Agent et MCP; issuer, audience `ebank-api`, type Bearer, expiration, rôle. Token jamais transmis au modèle. Les services aval revérifient le JWT et la propriété. Mémoire éphémère limitée par session/identité/role; aucun stockage permanent de dialogue. Paiement/API externe interdit par défaut.
- Contexte Telegram: seul l'identifiant numérique d'une conversation privée et une clé machine dédiée sont acceptés. La liaison réelle est contrôlée dans Credit Service; `bindingId` tourne à chaque association, vérifié sous verrou pour lectures/grant. Les séances et confirmations anciennes ne peuvent pas suivre une réassociation. Les comptes/soldes/notifications détaillés restent dans l'espace web sécurisé; Telegram peut consulter ses crédits et préparer/confirmer un crédit. Aucun détail bancaire en canal public.
- Conseiller: statistiques et agrégats de demandes en attente; gestionnaire: agrégats clients/comptes, aucun nom/email d'autrui envoyé au modèle. Pour chercher une fiche nominative, l'interface Gestionnaire reste la voie appropriée.
- LLM local: disponibilité et qualité de choix d'outil non garanties sur toutes formulations. En l'absence d'outil exact, question de clarification. Pas d'inférence d'éligibilité, pas de taux d'intérêt inventés, pas d'approbation automatisée. Données fictives uniquement dans toutes les recettes.
- Modèle local non déterministe au niveau matériel/runtime; confirmer tous les résumés. Externalisation OpenAI requiert profil Maven `openai-provider`, clé neuve privée et autorisation explicite séparée; jamais activée ni appelée durant cette recette.
- Production bancaire publique: NO-GO (TLS, gestion des secrets, durcissement egress, inventaire CVE fournisseur, HA Kafka, gouvernance et conformité à traiter). L'ajout de Spring AI est un bonus académique; il ne doit pas bloquer la version déjà validée pour le dépôt.
