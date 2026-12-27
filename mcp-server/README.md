# Serveur MCP privé

Ce module expose les outils E-Bank avec le SDK Python officiel de [Model Context
Protocol](https://github.com/modelcontextprotocol/python-sdk), sur
`http://mcp-server:8062/mcp` en Streamable HTTP. Le code du bot ouvre une session,
négocie la version du protocole, appelle `tools/list`, puis `tools/call`.
Aucun endpoint HTTP classique n’est renommé « MCP ».

| Outil | Arguments | Autorisation métier |
|---|---|---|
| `submit_credit_request` | `grant` | Grant d’une confirmation Telegram ; enregistré, vérifié et consommé transactionnellement par Credit Service |
| `get_credit_request_status` | `reference`, `telegramUserId` | Credit Service contrôle l’association active et la propriété de la demande |
| `list_my_credit_requests` | `telegramUserId` | Credit Service résout l’association et exclut les autres clients |

Le bot ne peut pas écrire une demande directement : sa clé lui permet de traiter
l’association et de demander un grant de confirmation, pas d’utiliser les
endpoints de crédit privés réservés au serveur MCP. Le bot reçoit l’identifiant
numérique de l’API Telegram, jamais d’un message libre. La signature de ce
périmètre est un secret distinct `MCP_BOT_SECRET`, partagé uniquement entre le
bot et MCP. `EBANK_MCP_KEY` protège le lien interne MCP → Crédit. Utiliser des
valeurs aléatoires différentes d’au moins 24 caractères. N’exposer ni le port
8062, ni les routes `/internal/**` de Crédit. Le transport entre conteneurs
utilise HTTP sur le réseau privé local ; pour une autre infrastructure, prévoir
TLS et l’authentification des charges de travail.

Démonstration depuis le dépôt, après démarrage de Compose :

```sh
docker compose exec -T mcp-server python inspect_tools.py
docker compose exec -T mcp-server python inspect_tools.py --telegram-user-id ID_NUMERIQUE_DE_DEMO
```

La deuxième commande exige un compte de démonstration déjà associé. Elle
affiche seulement le nombre de demandes visibles, sans donnée bancaire ni
identifiant de compte. Voir [tests Telegram et MCP](../telegram-bot/README.md).

## Extension Spring AI (branche dédiée)

Le transport du bot historique /mcp et ses trois outils ne changent pas.
Un second serveur FastMCP indépendant écoute le **chemin exact**
`http://mcp-server:8062/ai-mcp` (HTTP Streamable stateless). Les deux
applications utilisent leurs propres gestionnaires de session. L'endpoint de
santé de l'extension `/ai-health` ne modifie pas la santé historique `/health`.

L'extension est refusée (401) si sa configuration d'identité ou les deux
secrets dédiés manquent ou ne sont pas distincts. Aucune route AI ne doit être
exposée directement sur Internet ni au navigateur.

### Configuration privée (ne jamais placer les valeurs dans Git)

| Variable | Usage |
|---|---|
| `MCP_AI_SECRET` | Clé machine AI >= 32 caractères |
| `MCP_AI_CONFIRM_SECRET` | Clé de soumission >= 32 caractères, distincte des autres clés |
| `EBANK_ISSUER` | Issuer Keycloak exact des JWT existants |
| `EBANK_JWKS` | URL privée des clés publiques Keycloak (jamais déduite du JWT) |
| `EBANK_ACCOUNT_BASE_URL` | `http://ebank-service:8057` |
| `EBANK_CUSTOMER_BASE_URL` | `http://customer:8056` |
| `CREDIT_BASE_URL` | `http://credit-service:8058` (existant) |
| `EBANK_NOTIFICATION_BASE_URL` | `http://notification-service:8059` |
| `EBANK_AI_TELEGRAM_KEY` | Clé machine de l'API Telegram étroite (distincte des clés historiques) |
| `EBANK_MCP_KEY` | Clé historique MCP → Crédit, utilisée pour consommer un grant |

Chaque requête porte `Authorization: Bearer <MCP_AI_SECRET>`. Le
client Spring fournit dans une **en-tête HTTP de transport, non dans les
arguments du modèle**, soit `X-Ebank-User-Token` (JWT utilisateur brut),
soit `X-Ebank-Telegram-Id` (identifiant numérique Telegram vérifié côté bot).
Un appel Telegram non lié peut seulement résoudre son association via l'outil
serveur `telegram_binding()`. Les autres appels Telegram portent également
`X-Ebank-Telegram-Binding`, identifiant UUID de l'association actuelle.
Le token web est validé en plus de Spring (RS256, signature JWKS, issuer,
audience ebank-api, type Bearer, expiration, un seul rôle métier autorisé)
puis relayé exclusivement aux API bancaires privées dont les contrôles
de rôle et de propriété restent sources de vérité.

L'état d'identité MCP est contextuel à la requête, pas à une session ou un
argument généré par le LLM. Les en-têtes dupliqués, identités simultanées,
JWT invalides, rôles mélangés et associations périmées sont refusés.
Les appels HTTP en aval sont bornés (timeout 5s, réponses 2 MiB),
sans proxy d'environnement, redirection ou retry; les champs retournés sont
explicitement filtrés. Aucun JWT, clé machine, grant ou autre identifiant
d'authentification n'est envoyé dans un résultat métier.

### Outils de l'extension

| Outils | Périmètre |
|---|---|
| `my_accounts()`, `my_balance()` | CLIENT web : comptes personnels masqués, valeurs MAD, somme décimale exacte |
| `my_credits()`, `credit_status(reference)` | CLIENT web ou Telegram lié, propriétaire seulement |
| `my_notifications()` | CLIENT web : 20 notifications récentes |
| `advisor_statistics()`, `pending_summary()` | CONSEILLER web : statistiques agrégées seulement |
| `portfolio_summary()`, `customer_directory()` | ADMIN web : agrégats seulement, aucune fiche, nom ou e-mail individuel |
| `prepare_credit(amount,durationMonths)` | CLIENT : contrôle montant décimal textuel et durée, identité liée, **aucune insertion** |
| `submit_confirmed_credit(amount,durationMonths,idempotencyKey)` | **Serveur seulement**, confirmation explicite et clé dédiée |
| `telegram_binding()` | **Serveur seulement**, résolution de l'association (ne jamais exposer au modèle) |

Les appels `submit_confirmed_credit` ne font pas partie des callbacks du LLM.
Le contrôleur Spring doit vérifier la confirmation explicite, le propriétaire,
la durée de validité, le montant exact, la durée et l'opération stable avant
d'envoyer `X-Ebank-Confirmation: <MCP_AI_CONFIRM_SECRET>`. Le serveur MCP
vérifie cette capacité séparée avant de transmettre le POST à l'API existante
avec une clé d'idempotence stable, ou de demander puis consommer le grant
Telegram lié à l'association actuelle. Sans cette capacité serveur la
soumission est systématiquement refusée (`confirmation_required`). Les
opérations sont bornées et n'effectuent pas de retry automatique, même après
une erreur de transport.

Le modèle ne reçoit aucun résultat bancaire directement : le service Spring
utilise les réponses filtrées pour construire localement les messages/cartes
métier. Aucun outil de décision, d'identité, de création de compte bancaire
ou de base de données n'est exposé. Une réassociation Telegram invalide
l'ancien binding. Les API historiques Telegram ne permettent pas de lire les
comptes bancaires ou les notifications : ces outils restent réservés au web.
La lecture Telegram retourne uniquement les 10 derniers crédits;
`totalElements=null` empêche d'inventer un total.

### Vérification locale sans données réelles

Dans un environnement Python dédié:

```powershell
python -m pip install -r requirements.txt
python -B -m unittest -v test_ai_mcp
```

Les tests utilisent de vrais appels MCP JSON-RPC sur ASGI et un client SDK
Streamable HTTP (initialiser, lister, appeler), des JWT signés par une clé
RSA éphémère fictive et des services bancaires simulés avec HTTPX MockTransport.
Ils couvrent les deux endpoints séparés, isolation concurrente, signature et
claims invalides, rôles, agrégation, propriété, confirmation explicite,
erreur réseau sans retry et association Telegram obsolète.
Ce ne sont ni des tests Spring/Docker en direct, ni une mesure de l'Ollama,
ni une interaction réelle avec Telegram.

Pour vérifier le client Java avec un serveur HTTP réel sans Docker, le
fichier de recette `test_fixture_server.py` (exclu de l'image) peut lancer
Uvicorn en loopback et produire des JWT **fictifs** signés par une clé
éphémère. Créer un nouveau chemin de sortie hors du dépôt, par exemple :

```powershell
python -B test_fixture_server.py --port 18862 --fixture-out D:\QA\mcp-fictif.json
```

Le transport MCP et le point JWKS sont réels, les banques sont simulées.
Un mode expert `--real-banking-ports 18056 18057 18058 18059` (ports
distincts 18000–18999, exclusivement des processus Java locaux de recette
avec bases séparées et identités fictives) désactive la simulation.
Ne jamais utiliser les ports, l'issuer ou les volumes de l'application
officielle; ne pas importer ces JWT ou clés de test en production.
Le fichier de sortie n'est jamais écrasé. Arrêter le serveur de fixture
après la recette.
