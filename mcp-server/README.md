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
