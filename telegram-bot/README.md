# Bot Telegram E-Bank

Le bot utilise l’[API officielle Telegram](https://core.telegram.org/bots/api)
en lecture longue `getUpdates` sur HTTPS. Pas de webhook ni de port public.
Créez un bot de démonstration avec [@BotFather](https://t.me/BotFather) et
renseignez son jeton seulement dans le fichier `.env` local. Configurez aussi
le nom public du bot utilisé dans les liens du service Crédit. N’utilisez pas
un bot dont un autre processus traite déjà le même jeton ; arrêtez les autres
lecteurs ou retirez au préalable un webhook existant pour ce bot de démo.
Ne collez le jeton ni dans les commandes enregistrées par le terminal, ni
dans une capture ou dans Git. Un jeton vide laisse le service inactif.

1. Connectez-vous comme client à Angular et ouvrez la rubrique **Telegram**.
2. Générez le lien privé de courte durée, puis ouvrez-le dans Telegram. Le
   bot envoie un code à saisir dans la session Angular d’origine ; le lien
   seul ne valide pas l’association. Testez la révocation dans Angular.
3. En discussion privée, lancez `/credit`, renseignez montant et durée ;
   vérifiez que la demande est absente de l’historique tant que le bouton
   **Confirmer** n’a pas été utilisé.
4. Confirmez, notez la référence, puis consultez `/status` ou
   `/status RÉFÉRENCE`. Le canal apparaît comme **Telegram** dans Angular.
5. Rejouez avec **Annuler**, `/cancel`, ou laissez la conversation expirer :
   aucune demande ne doit être créée. `/help` affiche les commandes.

Une conversation non confirmée est conservée en mémoire cinq minutes au plus ;
le redémarrage l’efface. Le client et son association active sont revérifiés
par le service Crédit. Une réponse réseau perdue après confirmation peut
correspondre à une demande déjà enregistrée : consultez d’abord `/status`.
La même confirmation transporte la même clé d’idempotence, et Credit Service
consomme le grant ou retourne la demande déjà créée au lieu de la dupliquer.
Le bot journalise les erreurs sans URL Telegram ni jeton.

### Vérification sans jeton

```sh
python -m pip install -c mcp-server/constraints-linux-py312.txt -r mcp-server/requirements.txt
python -m pip install -c telegram-bot/constraints-linux-py312.txt -r telegram-bot/requirements.txt
python -m unittest discover -s telegram-bot -v
```

La suite exécute le serveur, le SDK MCP client et Streamable HTTP réels ; elle
simule les réponses de Telegram et du service Crédit. Elle contrôle
le refus anonyme, la découverte de trois outils, les demandes avec
confirmation explicite, les répétitions, l’annulation, l’expiration, le
redémarrage, l’utilisation de l’identité Telegram numérique en discussion
privée et le refus d’une référence qui appartient à un autre client. Ce
n’est pas une preuve de livraison par Telegram ni de persistance PostgreSQL.

## Extension facultative Spring AI (Telegram)

Sans configuration IA, le bot classique reste inchangé. L'intégration de
l'assistant s'active uniquement avec une clé interne dédiée d'au moins 32
caractères, différente des autres secrets du bot et de MCP. Valeurs à
configurer exclusivement dans le fichier privé d'environnement :

- `AI_AGENT_BASE_URL` : URL interne du service (par défaut
  `http://ai-agent-service:8065`, hôte local également admis).
- `EBANK_AI_BOT_KEY` : clé d'authentification du canal interne de l'agent,
  jamais fournie à un client Telegram ni à un modèle.
- `EBANK_AI_TELEGRAM_ENABLED` : `false` pour désactiver l'assistant même avec
  une clé configurée. L'absence de clé laisse l'intégration inactive.

Le bot ne transmet des messages libres qu'après vérification du compte associé
et du véritable identifiant numérique Telegram dans une conversation privée.
La conversation reste isolée côté bot, avec expiration de 5 minutes, et est
écartée lors d'une nouvelle association, d'une demande classique ou de
l'annulation. Les appels sont authentifiés et dirigés vers
`/internal/ai/telegram/chat`, `confirm` ou `cancel`. La réponse de
préparation doit contenir le montant et la durée exacts, l'identifiant UUID
d'opération et une date d'expiration ISO 8601. Seuls les boutons associés à
cette opération permettent de confirmer ; écrire « oui » n'envoie jamais la
demande. En cas de confirmation interrompue, le bot invite à vérifier
`/status` sans rejouer automatiquement l'opération financière.

Les commandes `/start`, `/credit`, `/status`, `/help`, `/cancel` et les
boutons classiques continuent à fonctionner quand l'assistant est hors
service. Les tests de contrat sont **fictifs** et ne nécessitent aucune clé
réelle, aucun accès au réseau Telegram, aucune inférence LLM ni conteneur :

```powershell
python -m unittest -v test_ai_integration
```

### Ordonnancement du bot et résilience de l'IA

Le bot conserve **une seule boucle** `getUpdates`. Jusqu'à 16 utilisateurs
vérifiés peuvent être traités simultanément, avec une file FIFO par identité :
les messages, confirmations, annulations et tentatives d'un même utilisateur
restent ordonnés. Les demandes IA lentes n'empêchent donc pas les autres
utilisateurs d'utiliser `/credit` ou `/status`.

Le transport IA possède un pool de connexions indépendant et deux quotas :
4 conversations et 4 actions IA simultanées. À saturation, une nouvelle
conversation IA est refusée immédiatement avec les commandes déterministes de
secours, plutôt que d'attendre dans une file IA non bornée.

Une fenêtre de 100 mises à jour non acquittées limite la mémoire. Le polling
continue pendant leur traitement et déduplique les répétitions ; l'offset
Telegram ne dépasse jamais une mise à jour antérieure encore en cours (ou
en attente de ses tentatives bornées). Si la fenêtre est pleine derrière
une mise à jour lente, le bot applique une contre-pression jusqu'à ce que
l'acquittement soit possible. Il ne supprime pas d'updates en attente pour
continuer à recevoir. Après interruption, aucune opération financière IA
ambiguë n'est rejouée par le bot ; le backend conserve son propre contrôle
d'idempotence.

Tests hors réseau Telegram et hors LLM :

```powershell
python -m unittest -v test_concurrency test_ai_integration test_integration
```
