# Recette Spring AI — guide PowerShell (données fictives)

**Ne pas appliquer cette recette sur le projet officiel `ebank-academic-final-qa2`.** La branche ne remplace pas l'application officielle. Le dossier privé de recette contient uniquement des secrets générés pour la recette et n'est pas versionné. Démarrer Docker Desktop uniquement lorsque cela est autorisé.

```powershell
Set-Location 'D:\E-Bank-Spring-AI-20261227'
$qa='D:\E-Bank-Spring-AI-QA-20261227\.env.ai-qa'
.\scripts\Start-AiQa.ps1 -Action Validate -EnvFile $qa
# Après validation et autorisation de reprise Docker :
.\scripts\Start-AiQa.ps1 -Action Build -EnvFile $qa
.\scripts\Start-AiQa.ps1 -Action Start -EnvFile $qa
# QA: http://localhost:14500 — issuer http://localhost:28500/realms/ebank-realm
# Aucun port AI/MCP/Kafka/PostgreSQL publié.
```

La recette de base utilise 14 conteneurs permanents + init Kafka, 6 volumes propres `ebank-spring-ai-qa_*`, aucun token Telegram réseau ni clé OpenAI. Les 14 services et sept builds sources ont été vérifiés sur une recette historique ; `0464180` est une ancienne version Agent, et les versions suivantes doivent être identifiées séparément. Le bot dédié QA est temporaire ; le produit cible conserve un seul bot officiel avec commandes classiques et IA. Ne pas utiliser `down -v`, `prune` ni réaffecter les ports 4200/28090. Le script vérifie le périmètre avant toute action.

## Nouveau checkout sans réutiliser de secrets ni de tags locaux

Ce candidat est local et non publié : un clone de `main` seul ne contient pas l'extension. Obtenir l'archive/source ou checkout exact approuvé, noter `git rev-parse HEAD`, vérifier les fichiers et les empreintes fournies. Prérequis : Docker Desktop Linux démarré avec accord, Compose compatible `!override`, Python 3.12 pour le bootstrap/tests, accès aux dépendances/image sources, Ollama local avec le modèle `qwen2.5:7b` déjà disponible et suffisamment de RAM/disque pour 14 services et le modèle (~4,7 Go). Vérifier les ports QA libres ou réservés au projet QA existant. N'utiliser aucune configuration de l'officiel.

Le lanceur QA réutilise normalement trois images locales de baseline vérifiées (discovery, Customer onboarding, notification). Sur un poste neuf, construire ces tags depuis les sources **du checkout candidat** avant le Build QA; ne pas supposer des images préexistantes :

```powershell
# Dans la racine du checkout candidat ; vérifier l'espace disque au préalable.
docker build -t ebank-discovery-final:source .\dicovery-sevice
docker build -t ebank-customer-onboarding-review:20261226-v2 .\Customer-Service
docker build -t ebank-notification-final:source .\notification-service
# Puis Start-AiQa.ps1 -Action Validate, Build et Start comme ci-dessus.
```

Créer `.env.ai-qa` à partir de `.env.example` dans un dossier privé hors dépôt (pour la recette Telegram, le lanceur exige le chemin privé exact documenté). Renseigner avec de nouveaux secrets aléatoires distincts: mots de passe de démo Keycloak et deux bases, clés bot/MCP/AI (au moins 32 caractères et distinctes entre elles), secret onboarding. Garder `TELEGRAM_BOT_TOKEN=`, `EBANK_OPENAI_KEY=`, `EBANK_AI_MAVEN_PROFILE=`, `EBANK_AI_EXTERNAL_AUTHORIZED=false`. Configurer `EBANK_WEB_PORT=14500`, `EBANK_FRONTEND_ORIGIN=http://localhost:14500`, `EBANK_KEYCLOAK_PORT=28500`, `EBANK_KEYCLOAK_URL=http://localhost:28500`, `EBANK_AI_ENABLED=true`, `EBANK_AI_TELEGRAM_ENABLED=true`, `EBANK_AI_PROVIDER=ollama`, `EBANK_AI_MODEL=qwen2.5:7b`, `EBANK_OLLAMA_URL=http://host.docker.internal:11434`. Si l'onboarding fait partie de la recette, activer `EBANK_ONBOARDING_ENABLED=true`; le lanceur applique le bootstrap Keycloak dans QA. Choisir le nom du bot fictif de base sans token ; le lanceur dédié impose le nom du bot QA lors du vrai réseau. Ne jamais imprimer la configuration résolue contenant ces secrets. Suivre [la CI du dépôt](../.github/workflows/ci.yml) pour les dépendances et tests locaux. Le nouveau build doit être validé par ses propres tests, non par une ancienne empreinte d'image.

## Scénario de démo

1. Se connecter comme Amal QA, ouvrir le bouton flottant **E-Bank Assistant**, la vue dédiée, mode sombre puis clair. Poser « Quel est mon solde total ? » (les données doivent correspondre à Mes comptes); demander « Combien de demandes de crédit ai-je déposées ? », puis « Quel est le statut de la demande <référence QA exacte> ? », puis « Mes notifications » dans la même session. Ce dernier scénario a été réellement retesté après le correctif de contexte.
2. « Je souhaite demander un crédit de 30 000 DH sur deux ans. » Contrôler montant 30 000, durée 24 mois, aucun crédit avant validation. Annuler; vérifier le nombre de crédits identique. Préparer un crédit fictif distinct; bouton confirmer. Vérifier la vraie référence, un seul dossier dans l'historique, test de relecture de l'opération sans doublon. Ne jamais exécuter sur l'environnement officiel.
3. Samir QA ne voit pas les crédits d'Amal; vérifier GET crédit 404 et confirmation étrangère 403/404. Conseiller: indicateurs agrégés, demandes en attente; refus des commandes d'approbation ou décision par l'assistant. Gestionnaire: synthèse portefeuille; refus des mutations de compte/identité. Tester l'onboarding historique séparément.
4. Associé à une identité Telegram fictive, tester message privé naturel, préparation, annulation et callback de confirmation; tester les commandes historiques `/credit` et `/status` même si IA désactivée. Le vrai réseau Telegram exige un bot de recette séparé autorisé ou un basculement temporaire du seul bot existant, **jamais deux instances pollant le même token**. Le fichier de base QA conserve un token vide; le préflight du bot dédié a passé getMe, absence webhook et zéro update en attente. Ne pas déclarer le chat réseau PASS avant la recette réelle.
5. Décision du conseiller via le flux historique, observer la notification Kafka du propriétaire. Arrêter/reprendre uniquement le consommateur du projet QA, rejouer un eventId exact dans QA, vérifier unicité et persistance. Ne pas toucher les données officielles.
6. Ne jamais arrêter Ollama partagé pour cette recette. Tester uniquement un endpoint volontairement inaccessible dans la configuration du service Agent QA avec `scripts/Test-AiDependencyOutage.ps1` (puis attendre la readiness authentifiée et restaurer); l'interface doit signaler OFFLINE sans bloquer les opérations ordinaires. Simuler MCP indisponible via arrêt du seul service MCP QA, reprendre ensuite. Tester session expirée, logout et nouveau login, sans mémoire croisée.

Test navigateur automatisé exécuté et retest ciblé disponibles : `ebank-angular/qa/assistant-browser.cjs`. Il impose des ports loopback isolés, demande des identités QA et refuse les ports officiels. Les requêtes d'écriture de confirmation sont opt-in uniquement sur QA.

```powershell
# Dans PowerShell, après build/start QA. Charger les secrets du fichier QA sans les imprimer.
Get-Content $qa | ForEach-Object { if ($_ -match '^([A-Z][A-Z0-9_]*)=(.*)$') { [Environment]::SetEnvironmentVariable($Matches[1],$Matches[2],'Process') } }
$env:EBANK_CHROMIUM='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$env:EBANK_SCREENSHOTS='D:\E-Bank-Spring-AI-QA-20261227\screenshots'
$env:EBANK_QA_AI_WRITE='true' # uniquement cette QA isolée, et confirmation fictive explicitement prévue
Set-Location 'D:\E-Bank-Spring-AI-20261227\ebank-angular'
node .\qa\assistant-browser.cjs
```

### Retests ciblés sans écritures

Pour reproduire la lecture après une référence sans rejouer une confirmation, sélectionner le cas documentaire suivant après chargement de l'environnement QA et démarrage des services :

```powershell
$env:EBANK_QA_AI_WRITE='false'
$env:EBANK_QA_AI_CASE='notification-focused'
node .\qa\assistant-browser.cjs
```

Les lectures non vides ont réellement passé le test (15,514 s, statut 53,245 s, puis notification contextuelle 23,871 s); le script compare l'API propriétaire. L'ancien défaut contextuel a été corrigé en ne transmettant pas les tours précédents pour les lectures explicites. Les diagnostics Agent `EBANK_AI_QA_DIAGNOSTICS=true` ne sont autorisés que par surcouche temporaire QA, restent `false` par défaut et n'émettent aucun contenu d'argument, prompt, JWT ou donnée bancaire. Voir [preuves finales](evidence/ai-notification-focused-20261227.txt). Pour les scénarios de panne, utiliser la procédure contrôlée du script `Test-AiDependencyOutage.ps1`; l'essai Ollama inaccessible a nécessité une readiness authentifiée après recréation Agent, sans arrêt du modèle partagé.

### Réseau Telegram dédié, état distinct

[Procédure complète](TELEGRAM_AI_LIVE_QA.md). Ne jamais démarrer un deuxième poller pour le même token, ouvrir le bot officiel avec une association QA ni partager de token. Le bot dédié QA a passé le préflight ; le correctif `9fb92f8` a aussi validé deux associations persistées par sondes internes sur les vrais services. Ne révoquer ni recréer le lien pendant un diagnostic : vérifier si le service confirme réellement UNLINKED. Les preuves réseau sur la dernière version ne doivent pas être confondues avec les résultats antérieurs ni les tests simulés. La recette réelle nécessite le lanceur dédié et les actions explicitement autorisées.

Swagger/OpenAPI JSON: GET `/api/ai/openapi` par le Gateway avec JWT autorisé; Swagger UI du microservice est interne au réseau. Collection Postman [`Ebank_AI_QA.postman_collection.json`](Ebank_AI_QA.postman_collection.json): uniquement port 14500. Renseigner localement des access tokens courts issus d'une session QA légitime (pas de grant=password ajouté, pas de stockage des secrets dans le dépôt); ne jamais exécuter la collection en bloc: le POST de confirmation est une écriture fictive réelle, volontaire, à exécuter manuellement après lecture du résumé. Effacer les tokens avant export de la collection.

## Arrêt et retour arrière

```powershell
Set-Location 'D:\E-Bank-Spring-AI-20261227'
.\scripts\Start-AiQa.ps1 -Action Stop -EnvFile $qa
```

Les 6 volumes QA restent récupérables. Le lanceur officiel préexistant `D:\E-Bank-Cutover-Private-20261226\official-config\Start-Ebank.ps1` et son mécanisme de sauvegarde/rollback ne sont pas modifiés. Aucun basculement officiel sans autorisation distincte, nouvelle sauvegarde et empreintes vérifiées. Ne jamais restaurer une ancienne copie sur de nouvelles transactions sans sauvegarder au préalable les nouveaux volumes.

## Recette locale de secours (sans Docker)

`tests/ai_host_live_qa.py` est le script exact de la recette hôte, qui lance les vrais JAR Customer, Ebank, Credit, Gateway, Agent et le vrai serveur Python MCP sur des ports loopback privés 18556/18557/18558/18599/18650/18863. Un serveur JWKS RSA de fixture signe uniquement des identités fictives; ce n'est **pas** Keycloak. H2 isolé, Kafka désactivé; jamais de volume Docker ou de compte officiel. Les JAR ont été construits/identifiés localement, l'interpréteur Python isolé possède les dépendances MCP. Le script vérifie la branche et les ports libres, génère ses propres secrets, journalise des agrégats et termine uniquement ses propres processus. En cas de reproduction, lire et adapter les chemins en tête, construire les JAR, autoriser le modèle local et créer le fichier local `GO_HOST_MODEL` dans le dossier QA avant de lancer avec Python 3.11 et dépendances verrouillées. Ce fichier ne constitue pas un contournement du confirmateur : le script effectue une confirmation explicite sur sa propre base fictive. Aucune clé réelle nécessaire.

Ce test ne remplace pas le scénario Docker/Keycloak/PostgreSQL/Kafka/Telegram réel. La recette Docker web/bancaire a ensuite été exécutée; voir le [rapport de vérification](SPRING_AI_VERIFICATION.md) (164 tests passés, 0 ignoré), résultats vérifiés et étapes Telegram réseau distinctes.
