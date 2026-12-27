# Recette Telegram réelle de l'assistant — QA uniquement

**Ne pas appliquer à l'application officielle**. Ce protocole ne concerne que
le projet Compose `ebank-spring-ai-qa` et ses volumes isolés. Les comptes,
soldes et crédits de la recette doivent être fictifs ; aucun identifiant de
client réel, mot de passe, jeton, code d'association, ni référence bancaire
n'est à copier dans le dépôt, un rapport public ou une capture.

## Un seul bot bancaire, deux modes

Le produit cible conserve le bot officiel existant, avec les commandes classiques et l'IA conversationnelle dans la même conversation privée. Même association, même Credit Service, serveur MCP (interfaces privées `/mcp` et `/ai-mcp`), base, outbox Kafka, notifications ; pas de bot permanent supplémentaire. Le bot réseau dédié QA n'est qu'un dispositif temporaire, avec un token, une base et une association distincts de l'officiel. Ollama seul, aucun appel OpenAI/Discord. Aucun déploiement/migration du bot officiel avant autorisation et vérification des sauvegardes.

## Préflight et activation explicitement autorisée

Préconditions : les régressions navigateur sont terminées, les 14 services
permanents QA ont été démarrés et l'agent Ollama est sain. Ne pas arrêter
l'application officielle. Le fichier privé `D:\E-Bank-Spring-AI-QA-20261227\.env.ai-qa`
doit continuer à définir `TELEGRAM_BOT_TOKEN=` (vide). Le jeton spécifique du bot
QA est fourni dans `D:\E-Bank-Spring-AI-QA-20261227\telegram-qa-token.txt`, hors Git ;
ne jamais le coller dans une commande ou afficher le contenu du fichier.
Le bot attendu est `@Wijdane_EBank_AI_QA_bot`. Ne pas lui envoyer de messages
avant activation : le lanceur refuse des mises à jour non encore examinées
et ne les supprime jamais.

Depuis PowerShell :

```powershell
Set-Location -LiteralPath 'D:\E-Bank-Spring-AI-20261227'
# Contrôle statique uniquement (aucun appel à Telegram, aucun changement Docker) :
.\scripts\Start-AiTelegramQa.ps1 -Action Validate

# Seulement après accord pour la recette réelle :
.\scripts\Start-AiTelegramQa.ps1 -Action Enable -ConfirmLiveQa
```

L'activation vérifie les ports de boucle locale `14500` / `28500`, les
volumes dédiés, le modèle local Ollama seul, l'absence de clé OpenAI, la
correspondance exacte du nom du bot et du préfixe d'identité avec `getMe`,
l'absence de webhook et de messages en attente. Elle vérifie aussi, exclusivement
en mémoire, qu'aucun autre conteneur Docker actif n'utilise le préfixe du
jeton QA (cela ne permet pas de déceler un processus externe à cet
ordinateur : le jeton dédié ne doit jamais être partagé avec un autre lecteur).
Le lanceur ne lit pas les jetons complets des conteneurs officiels.

Seuls **Credit Service QA** et **Telegram Bot QA** sont recréés, sans build,
sans pull, sans recréer les dépendances ni modifier de volume. Le nom du bot
utilisé dans les liens et l'origine `http://localhost:14500` sont imposés par
la surcouche temporaire. Le bot QA possède uniquement `mcp-plane` et
`telegram-egress`. Le token est transmis par une variable d'environnement de
processus temporaire, jamais en argument natif ni dans un fichier versionné.
En cas d'échec lors d'une modification, une restauration de la configuration
QA sans token est tentée automatiquement. Aucun autre bot n'est arrêté.

## Association d'un compte fictif

La seule personne habilitée à saisir les identifiants Telegram ou à associer
son compte Telegram est la propriétaire de la session. Utilisez un compte
bancaire **fictif QA** (créez un nouveau client de test si nécessaire). Ne
connectez jamais un compte bancaire officiel à ce bot.

1. Ouvrez `http://localhost:14500`, connectez-vous en tant que CLIENT QA. Si une association au bot QA est déjà vérifiée, conservez-la et passez au scénario de lecture ; aucune nouvelle association n'est nécessaire.
2. Pour un compte non lié seulement, relevez le nombre de crédits existants dans ce compte. Vérifiez que le
   compte n'est pas déjà associé à une autre identité.
3. Ouvrez **Telegram**, générez un lien temporaire. Vérifiez que le nom du
   bot affiché est `Wijdane_EBank_AI_QA_bot` avant de l'ouvrir. Un lien vers
   l'ancien bot est un échec de la recette : ne pas le suivre.
4. Dans la conversation Telegram privée avec ce bot dédié, appuyez sur
   **Démarrer** pour transmettre le lien. Le bot génère un code éphémère.
5. Saisissez le code seulement dans la session Angular QA d'origine, puis
   vérifiez que l'état est **associé**. N'enregistrez pas le lien ni le code
   dans des captures ou des journaux. Sans association, les demandes doivent
   rester refusées.

## Diagnostic d'une association existante

Le correctif `9fb92f8e95db7322b680ff6b8722d0ecbd8dfa1b` a été vérifié par tests et sondes internes réelles : deux associations persistées, `/status` MCP authentifié et vérification binding côté agent; 24/24 tests bot, 8/8 MCP, 40/40 Agent, empreintes privées identiques avant/après. Ce n'est pas une preuve de conversation réseau finale. Voir [le rapport](evidence/telegram-association-correction-20261227.md). Un `/start` normal ou avec ancien lien profond ne doit plus réinitialiser la session d'une identité liée. Une erreur d'autorisation 401/403 n'est pas une preuve de révocation : vérifier l'état LINKED ou UNLINKED dans le service autoritatif et distinguer panne/mauvais contrat. Ne pas supprimer, révoquer ou recréer une association QA pendant ce diagnostic; ne pas effacer les mises à jour en attente ni relancer une confirmation incertaine. Conserver la session et l'historique, examiner seulement les diagnostics agrégés autorisés.

## Scénarios réels à exécuter et vérifier

Les actions Telegram ci-dessous sont faites par la personne connectée dans la
conversation privée ; ne pas utiliser de bot secondaire, ni simuler des
updates Telegram pour revendiquer une preuve réelle. Chaque assertion reste
**non vérifiée** tant que le scénario n'a pas effectivement été exécuté.

| Scénario | Action dans le bot QA | Critère (portail QA et bot) |
|---|---|---|
| Lecture privée | `mes crédits`, puis `et le statut ?` | Réponses du véritable assistant et données propres au client |
| Brouillon IA | « Je souhaite demander un crédit de 1500 MAD sur 12 mois » | Résumé exact, boutons Confirmer et Annuler ; nombre de crédits inchangé |
| Texte non autorisant | « oui » ou « confirme » dans le chat | Toujours le même brouillon ; aucune création |
| Confirmation explicite | Cliquer **Confirmer** une seule fois | Une demande QA créée avec canal TELEGRAM, référence renvoyée et visible |
| Rejeu | Cliquer à nouveau le même bouton, puis `/status` | Aucun doublon ; référence unique |
| Annulation | Nouvelle demande fictive de 1200 MAD sur 9 mois, puis **Annuler** | Nombre inchangé |
| Secours classique | `/credit`, saisir 1800 puis 15, appuyer **Confirmer** | Demande QA classique visible avec canal TELEGRAM |
| Consultation classique | `/status`, puis `/status <référence de test>` | Même état et même référence que le portail QA |
| Isolation / révocation optionnelle | Utiliser une autre fixture non liée, uniquement si un test de révocation distinct est autorisé | Accès refusé, pas de données privées ; conserver l’association QA de la recette active. |

Vérifiez également `/help` et `/cancel`. Un conseiller QA peut décider
explicitement sur une demande fictive puis vérifier l'événement et la
notification du seul client propriétaire. Ne pas laisser l'assistant décider
d'un crédit.

## Vérifier les commandes classiques pendant une panne de l'agent QA

**Ne jamais arrêter Ollama sur l'hôte ni l'agent officiel**. Après le parcours
nominal, vérifiez la panne sur le seul conteneur agent QA par ID et labels :

```powershell
$qaAgentIds = @(docker ps -q --filter 'label=com.docker.compose.project=ebank-spring-ai-qa' --filter 'label=com.docker.compose.service=ai-agent-service')
if ($LASTEXITCODE -ne 0 -or $qaAgentIds.Count -ne 1) { throw 'Agent QA unique introuvable' }
$qaAgentId = $qaAgentIds[0].Trim()
$project = docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' $qaAgentId
if ($LASTEXITCODE -ne 0 -or $project -ne 'ebank-spring-ai-qa') { throw 'Refus hors QA' }
docker stop $qaAgentId
if ($LASTEXITCODE -ne 0) { throw 'Arrêt agent QA échoué' }
```

1. Envoyer « Mes crédits » : le bot doit indiquer l'indisponibilité IA sans
   inventer de résultat. Les autres clients ne doivent pas attendre une
   inférence lente.
2. Envoyer `/status` puis `/credit`, saisir un montant/durée fictifs ; vérifier
   que le récapitulatif classique est produit. **Annuler** ce brouillon pour
   vérifier l'absence de nouvelle demande. Pour une validation complète de la
   création pendant la panne, répéter avec une nouvelle demande de test,
   confirmer explicitement et vérifier précisément un seul crédit QA.
3. Redémarrer obligatoirement le même agent QA et attendre l'état sain :

```powershell
if ((docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' $qaAgentId) -ne 'ebank-spring-ai-qa') { throw 'Refus hors QA' }
docker start $qaAgentId
if ($LASTEXITCODE -ne 0) { throw 'Redémarrage agent QA échoué' }
$deadline = (Get-Date).AddMinutes(3)
do {
  $health = docker inspect --format '{{.State.Health.Status}}' $qaAgentId
  if ($LASTEXITCODE -ne 0) { throw 'État agent QA indisponible' }
  if ($health -eq 'healthy') { break }
  Start-Sleep -Seconds 3
} while ((Get-Date) -lt $deadline)
if ($health -ne 'healthy') { throw 'Agent QA non sain après redémarrage' }
```

Une demande libre réelle doit ensuite produire une réponse IA normale ; ne
pas modifier de nouveau l'environnement ni envoyer des données bancaires
réelles. Noter les résultats factuels (état, compteurs avant/après,
horodatage), sans jeton, identifiant Telegram, code d'association, lien privé
ni donnée personnelle.

## Restauration obligatoire

En fin de recette autorisée, conserver l'association QA et ses preuves tant qu'une revue est en cours. Restaurer le bot QA sans token via le lanceur; une révocation éventuelle est une action distincte qui ne doit jamais être utilisée comme dépannage. Puis :

```powershell
.\scripts\Start-AiTelegramQa.ps1 -Action Restore
.\scripts\Start-AiTelegramQa.ps1 -Action Validate
```

Le bot QA actif est arrêté, puis recréé avec le jeton vide et le réseau
interne seul ; Credit Service QA reprend le nom initial du bot de démo de la
configuration sans token. Les volumes, crédits de preuve et comptes fictifs
QA restent disponibles. Le lanceur ne supprime ni ne change aucun compte
ou volume officiel. La procédure de restauration n'effectue aucun appel à
Telegram. Le fichier du jeton dédié reste hors Git pour une future recette ;
ne le partager avec personne et le révoquer via BotFather si nécessaire.

**Limite :** une validation statique du lanceur ou des tests Python simulés ne
prouve pas une livraison Telegram réelle. La recette réelle exige l'accord
d'activation et la participation de la personne connectée, puis les
captures/constats observés. N'inscrire aucun résultat PASS avant les faits.
