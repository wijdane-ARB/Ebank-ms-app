# E-Bank Assistant — audit initial et architecture

**27 décembre 2026 — branche locale `feature/spring-ai-banking-agent`, worktree `D:\E-Bank-Spring-AI-20261227`.** Aucun push, aucune fusion, aucune modification des volumes ou du déploiement officiel.

## 1. État de départ vérifié avant modification

| Élément | Constat |
|---|---|
| GitHub | `git ls-remote` : `main` = `e4b55a74e68ea236c82787325be70290bbf59a48` |
| Source locale | `feature/secure-customer-onboarding` = `a566848`, arbre propre, descendant de `e4b55a7`. Onboarding sécurisé conservé dans le nouveau worktree. |
| Déploiement officiel | `ebank-academic-final-qa2`, port 4200, Keycloak 28090, 13 services. Le dernier rapport de recette du 26/12 a confirmé les images exactes Customer v2, Gateway et Angular onboarding, 4 clients, 7 comptes, 14 crédits, 9 notifications. Au début du 27/12 Docker Desktop était manuellement en pause. Sa reprise a ensuite été autorisée et la recette isolée est en cours; aucun remplacement de l’application officielle. Les chiffres précédents ne sont pas présentés comme une nouvelle mesure. |
| Versions existantes | Java 21, Spring Boot 4.1.4, Cloud 2025.1.6, Angular 22, Keycloak 26.8.2, Kafka KRaft 4.4.0, PostgreSQL 17.9, MCP Python 1.30.0 Streamable HTTP. |
| Compatibilité | Spring AI **2.0.x** supporte Boot 4.1.x selon la [documentation officielle](https://docs.spring.io/spring-ai/reference/2.0/getting-started.html). La série 2.1 requiert Boot 4.2.x; ne pas mettre à jour toute la plateforme. 2.0.1 résolu et compilé avec le BOM existant. [Spring Cloud OpenFeign](https://docs.spring.io/spring-cloud-openfeign/reference/spring-cloud-openfeign.html) : version 5.0.4 gérée par le BOM Cloud 2025.1.6. |
| Ressources | D: ~78,6 GB libres; ~13,9 GB mémoire physique libre au moment de l'audit avec Docker en pause. Compose v5.7.1. Ces valeurs constituent l’inventaire historique de départ, pas une mesure après reprise Docker. |
| Ollama | 0.40.24, `qwen2.5:7b`, 4,683,087,332 octets, digest `845dbda0ea48ed749caafd9e6037047aa19acfcfd82e704d7ca97d631a0b697e`; `/api/show` annonce completion/tools. Test réel `/api/chat` avec une fonction fictive `demo_add(7,5)` : appel correctement structuré, 45,183 ms à froid. Aucun renseignement bancaire transmis. |

## 2. Architecture logique (14 services permanents quand l'option est activée)

```mermaid
flowchart LR
  W[Angular: QA 14500 / officiel 4200] --> GW[Gateway OAuth2]
  U[Utilisateur Telegram privé] --> TB[Bot unique: classique + IA]
  W --> KC[Keycloak: QA 28500 / officiel 28090]
  GW --> C[Customer Service]
  GW --> A[Ebank Service / OpenFeign]
  GW --> CR[Credit Service]
  GW --> N[Notification service]
  A -->|JWT utilisateur| C
  TB -->|Commandes classiques: /mcp| MCP[Serveur MCP Python]
  TB -->|Clé interne + id Telegram vérifié| AI[Spring AI Agent]
  GW -->|JWT vérifié| AI
  AI -->|ChatClient; intention seulement| O[Ollama local Qwen]
  AI -->|MCP Streamable HTTP: /ai-mcp, contexte hors prompt| MCP
  MCP -->|JWT, lecture limitée| C & A & CR & N
  MCP -->|clé machine dédiée, liaison vérifiée| CR
  CR --> PG[(PostgreSQL crédit + outbox)]
  CR --> K[Kafka]
  K --> N
  N --> NP[(PostgreSQL notifications)]
  GW & AI & C & A & CR & N --> E[Eureka]
```

Le réseau `ai-banking` interne joint MCP uniquement aux services métier nécessaires et Keycloak; `mcp-plane` demeure séparé des bases et du réseau Kafka; l'agent ne rejoint aucune base ni le broker. `ai-egress` est nécessaire pour l'accès au modèle hôte. Le fournisseur Ollama est limité aux hôtes locaux explicitement autorisés. Aucun nouveau port publié pour l'agent, aucune base propre à l'agent, un unique service additionnel. `/internal/ai/**` n'est jamais routé par le Gateway. MCP `/mcp` historique est conservé; le nouveau `/ai-mcp` utilise identité par requête et deux clés indépendantes. L'ancienne autorisation Telegram n'est pas partagée avec l'agent.

### Unification du bot et conservation des associations

Le candidat ajoute un mode conversationnel au bot bancaire existant, pas un second produit Telegram. En mise en service officielle approuvée, un seul processus de polling exploiterait le token officiel ; le bot d'origine continue d'assurer les commandes classiques sans agent, tandis que les messages naturels passent à Spring AI. Les deux chemins réutilisent l'identité Telegram déjà associée à la même fiche client, le même serveur MCP, le même service Crédit, la même base PostgreSQL, l'outbox Kafka et les notifications. Toute décision finale appartient au conseiller.

Le bot dédié QA est seulement un moyen temporaire de tester isolément le vrai réseau sans concurrencer le poller officiel. Il conserve les associations de **sa propre base QA** ; aucune association officielle n'est importée, déplacée ou révoquée. Le correctif `9fb92f8e95db7322b680ff6b8722d0ecbd8dfa1b` traite le symptôme « Angular associé / Telegram demande une association » : `/start` sur une identité liée (même lien profond périmé) conserve la liaison et la conversation ; un refus 401/403 recontrôle la liaison autoritative et n'est pas assimilé à `UNLINKED`. L'agent ne mappe en 403 que le résultat `not_linked` confirmé par MCP. Une réponse malformée ne donne aucun accès. Les protections confirmation, bindingId, propriétaire et idempotence sont inchangées. Ne pas révoquer une association QA existante pour diagnostiquer une panne, ni contourner la validation : vérifier d'abord la liaison autoritative et les services. [Preuves agrégées et limites](evidence/telegram-association-correction-20261227.md).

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

L'IA n'a **aucun outil de décision** (accepter/refuser), de création de compte ou de provisionnement. Le modèle choisit un outil autorisé; le serveur forme ensuite une réponse métier à partir de la sortie MCP; les résultats bancaires bruts ne sont pas réinjectés au modèle. Les montants/durées exacts sont validés côté serveur. Les années décimales sont multipliées par 12 en arithmétique décimale puis acceptées seulement si le résultat est un entier de 1 à 600 mois (1,5 an = 18 mois; 1,1 an est rejeté). Les mois fractionnaires, négations, durées négatives, plages et montants ambigus ne génèrent pas de préparation. Si un montant est déjà connu et la durée manque, une réponse numérique seule complète uniquement le nombre entier de mois; elle ne remplace pas le montant. Réciproquement, une réponse numérique seule après une durée connue peut compléter le montant. Une nouvelle demande explicite efface les anciens champs partiels. Le modèle reçoit uniquement `prepare_credit` pour une intention explicite et complète validée; il doit réellement appeler MCP avec les mêmes valeurs. Les demandes simples et non ambiguës de lecture restreignent l'outil au sein de la liste de rôle et n'envoient que le tour actuel, sans l'historique précédent. La référence de statut doit être explicitement saisie et strictement identique aux arguments du modèle; une référence ne peut pas être inventée. Les outils sans paramètres acceptent seulement une absence réelle, une chaîne vide, JSON null ou un objet vide, sans champs supplémentaires ni données JSON adjacentes. L'historique éphémère reste disponible pour les tours ambigus. Aucun outil de lecture ne devient accessible à un autre rôle. En cas de réponse de confirmation perdue, état incertain, pas de retry financier automatique. Angular verrouille les nouvelles actions lorsque le statut est `UNCERTAIN`, y compris avec HTTP 2xx, ou lorsque la mutation ne retourne ni un reçu vérifié ni un état terminal d'annulation/expiration. Le reçu exige notamment une référence valide, un statut métier reconnu et le rôle CLIENT; le dialogue invite à consulter l'historique avant toute nouvelle demande. Les rôles multiples sont refusés par l'agent (fail-closed) même si les tableaux de bord historiques ont leur priorité habituelle.

## 4. Frontières, limitations et données

- Contexte web: JWT Keycloak validé par Gateway, Agent et MCP; issuer, audience `ebank-api`, type Bearer, expiration, rôle. Token jamais transmis au modèle. Les services aval revérifient le JWT et la propriété. Mémoire éphémère limitée par session/identité/role; aucun stockage permanent de dialogue. Paiement/API externe interdit par défaut.
- Contexte Telegram: seul l'identifiant numérique d'une conversation privée et une clé machine dédiée sont acceptés. La liaison réelle est contrôlée dans Credit Service; `bindingId` tourne à chaque association, vérifié sous verrou pour lectures/grant. Les séances et confirmations anciennes ne peuvent pas suivre une réassociation. Les comptes/soldes/notifications détaillés restent dans l'espace web sécurisé; Telegram peut consulter ses crédits et préparer/confirmer un crédit. Aucun détail bancaire en canal public. Un seul poller Telegram, file bornée à 100 mises à jour, jusqu'à 16 travailleurs pour des utilisateurs différents (ordre préservé par utilisateur), quatre emplacements d'inférence chat et quatre emplacements distincts pour les actions IA. Les sockets du polling/commandes et de l'IA sont séparées afin que les tâches lentes ne monopolisent pas les commandes classiques d'autres utilisateurs.
- Conseiller: statistiques et agrégats de demandes en attente; gestionnaire: agrégats clients/comptes, aucun nom/email d'autrui envoyé au modèle. Pour chercher une fiche nominative, l'interface Gestionnaire reste la voie appropriée.
- LLM local: disponibilité et qualité de choix d'outil non garanties sur toutes formulations. En l'absence d'outil exact, question de clarification. Pas d'inférence d'éligibilité, pas de taux d'intérêt inventés, pas d'approbation automatisée. Données fictives uniquement dans toutes les recettes.
- Contexte de dialogue réduit à trois questions antérieures de 240 caractères pour les tours non résolus; aucun historique transmis pour les lectures précises ou préparations complètes, demande courante prioritaire, budget Ollama 4096 tokens de contexte / 128 tokens générés / keep-alive 15 min (configurable). Le profil a été réellement observé à 4096 et CPU-only (VRAM 0). Mesure isolée du solde : 69,136 s à froid observé, 7,693 et 7,580 s à chaud. Les valeurs ne démontrent pas une accélération causale ni des performances de production. Modèle local non déterministe au niveau matériel/runtime; confirmer tous les résumés. Externalisation OpenAI requiert profil Maven `openai-provider`, clé neuve privée et autorisation explicite séparée; jamais activée ni appelée durant cette recette.
- Production bancaire publique: NO-GO (TLS, gestion des secrets, durcissement egress, inventaire CVE fournisseur, HA Kafka, gouvernance et conformité à traiter). L'ajout de Spring AI est un bonus académique; il ne doit pas bloquer la version déjà validée pour le dépôt.

## 5. État de l'intégration (27 décembre, recette web/bancaire vérifiée)

Recette historique Docker web/bancaire, reprise autorisée : uniquement ports loopback 14500 / 28500, sans publier Agent/MCP/bases/Kafka. Sept images sources changées construites; 14 services permanents démarrés, sondes configurées healthy, init Kafka exit 0. Keycloak QA réel et bootstrap dédié vérifiés : délégation d’administration limitée au groupe onboarding CLIENT et compte de service sans audience métier. Issuer distinct de celui de l’instance officielle. L’image Agent `0464180` (`sha256:42354ae5a7cbe32c949dca9f1a2ebcdc4cc107aa7f8c3b18084c096f789812c6`) est une référence historique seulement.

- Trois espaces navigateur, rôles et JWT, ouverture de session/logout, lectures propriétaires, confirmation distincte/rejeu/annulation vérifiés. La lecture de notifications après un statut a échoué puis a réussi en retest réel après suppression de l'historique du prompt et resserrement des arguments; l'ancien échec n'avait pas encore de diagnostic instrumenté permettant d'en attribuer précisément le paramètre.
- Vrai crédit IA en PostgreSQL : broker indisponible et outbox durable, reprise, consommateur arrêté puis redémarré, notification récupérée et isolée, rejeu exact idempotent. Empreintes PostgreSQL inchangées après redémarrage. Persistance H2 de 5 clients et 5 comptes vérifiée après un HTTP 503 transitoire et un retest lecture seule.
- MCP indisponible : UNAVAILABLE 28,525 s; fournisseur inaccessible pour la QA seule : OFFLINE 2,459 s après readiness authentifiée; services bancaires ordinaires disponibles, aucun arrêt d'Ollama partagé. Ces contrôles ne garantissent pas les performances sous charge ni un délai fixe.
- Diagnostics QA opt-in `EBANK_AI_QA_DIAGNOSTICS` désactivés par défaut; uniquement outil de liste autorisée, étape, forme/compte de champs et catégories bornées, jamais prompt, argument, jeton, adresse, exception brute ou résultat bancaire.
- Historique : 164 tests passés, 0 ignoré sur la recette antérieure, documentés dans [SPRING_AI_VERIFICATION.md](SPRING_AI_VERIFICATION.md). Sur `9fb92f8`, 24/24 bot, 8/8 MCP et 40/40 Agent ; deux associations persistées vérifiées via le vrai handler avec réponse locale, vrai /status MCP, et endpoint binding Agent ; identité fictive non liée refusée ; empreintes privées inchangées. Les images exactes figurent dans [l’incident d’association](evidence/telegram-association-correction-20261227.md). Ces sondes n’émettent aucun message externe Telegram. Les résultats de recette utilisateur réelle et de bout en bout sur les images ultérieures doivent être documentés séparément.

L'application officielle 13 services, ports 4200/28090 et volumes préexistants n'ont pas été reconfigurés. Aucune publication, aucun remplacement, aucun fournisseur externe ni Discord. Prototype académique local uniquement; NO-GO bancaire public.

## Séquence de recette externe validée (27/12, images finales)

```mermaid
sequenceDiagram
  actor U as Client QA (Telegram réel)
  participant B as Bot unique
  participant AI as Spring AI / Ollama local
  participant M as MCP
  participant C as Credit Service
  participant P as PostgreSQL + outbox
  participant K as Kafka
  participant N as Notification Service
  participant D as PostgreSQL notifications
  participant G as Gateway / JWT
  actor A as Conseiller Angular
  U->>B: /credit ou demande naturelle
  B->>AI: mode naturel, identité liée
  AI->>M: prepare_credit (2678,53 MAD / 30 mois)
  M-->>B: récapitulatif par agent, pas encore de crédit
  U->>B: Confirmer explicitement
  B->>AI: confirmer opération exacte
  AI->>M: soumission confirmée et idempotente
  M->>C: identité et grant vérifiés
  C->>P: crédit PENDING + CREDIT_CREATED atomiques
  P->>K: publication avec clé référence
  A->>G: accepter demande Telegram, motif
  G->>C: rôle CONSEILLER
  Note over N: Consommateur QA arrêté avant décision
  C->>P: ACCEPTED + CREDIT_DECIDED atomiques
  P->>K: événement décision durable
  Note over D: 0 notification pendant arrêt
  A->>G: statut et KPI actualisés
  Note over N: Redémarrage et consommation
  K->>N: CREDIT_DECIDED
  N->>D: insertion idempotente par eventId
  U->>G: GET /api/notifications (JWT)
  G->>N: uniquement propriétaire authentifié
  N->>D: filtre ownerKey dérivé du JWT
  D-->>U: 1 notification acceptée via API Angular
  K->>N: rejeu identique du même événement
  N->>D: déduplication, toujours 1 notification
```

Preuve : [complément de recette Telegram et notifications](FINAL_TELEGRAM_LIVE_ADDENDUM.md). Le mode classique utilise MCP directement, sans Spring AI/Ollama. Pendant l'arrêt du service notifications (pas du bot), une lecture peut répondre HTTP 500 et afficher une erreur locale de chargement ; la reprise et l'actualisation rétablissent HTTP 200. Aucun filtrage par paramètre ownerKey fourni par l'utilisateur ni suppression de données pour tester une liste vide. Les tests contrôlés API et frontend couvrent aussi `200 []` pour un propriétaire sans notification.