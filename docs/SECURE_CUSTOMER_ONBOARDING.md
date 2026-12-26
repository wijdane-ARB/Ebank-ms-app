# Activation numérique sécurisée des clients — E-Bank

**Branche de revue :** `feature/secure-customer-onboarding` à partir de `e4b55a7` (main vérifié le 26 décembre 2026).
**Portée :** candidat local, pas une migration officielle. L'installation existante reste sur http://localhost:4200 et son issuer Keycloak sur http://localhost:28090/realms/ebank-realm. La recette temporaire utilise d'autres ports (14400 et 28400), des identités fictives et des volumes distincts.

## Fonctionnalités

- Gestionnaire : création d'une fiche bancaire seule ou inscription complète avec nom, e-mail, identifiant de connexion, mot de passe temporaire. Une fiche non liée peut recevoir un accès numérique ultérieurement depuis son détail.
- Le répertoire distingue les fiches enregistrées avec accès non provisionné, en attente, activé ou en échec. Une identité historique déjà liée reste activée ; son identifiant de connexion peut ne pas être connu du service bancaire.
- Le mot de passe temporaire est saisi ou généré aléatoirement dans le navigateur (Web Crypto), masqué, consultable une fois volontairement et transmis seulement lors de l'activation. Le gestionnaire doit le remettre au client par un canal sécurisé ; aucun e-mail n'est envoyé automatiquement. Keycloak exige UPDATE_PASSWORD avant la première connexion.
- Les API bancaires, les comptes, les crédits et les notifications continuent d'identifier le propriétaire par le couple exact issuer / sub. Aucun rapprochement sur nom, e-mail ou identifiant fourni par l'utilisateur.

## Architecture et opérations

```mermaid
sequenceDiagram
    actor A as Gestionnaire ADMIN
    participant W as Angular / Gateway
    participant C as Customer-Service
    participant D as H2
    participant K as Keycloak Admin API
    A->>W: Inscription / activation (identifiant + mot de passe temporaire)
    W->>C: JWT utilisateur ADMIN, demande validée
    C->>D: Réserver l'opération et la fiche
    D-->>C: Transaction confirmée, marqueur UUID serveur
    C->>K: Client credentials dédié, utilisateur désactivé dans le groupe CLIENT
    K-->>C: Identité exacte / groupes / rôles / obligations
    C->>D: Associer issuer + subject et confirmer
    D-->>C: Association durable
    C->>K: Activer uniquement l'identité vérifiée
    K-->>C: Vérifier l'état activé
    C->>D: ACTIVE
    C-->>W: customerId, username, status (aucun secret)
    A-->>W: Fiche et état vérifiables
```

Le compte de service confidentiel `ebank-customer-onboarding` bénéficie de FGAP V2 limité au groupe `/ebank-onboarding-customers`. Ce groupe possède le rôle métier CLIENT uniquement. Aucun rôle métier n'est assigné par le navigateur ou le service ; les rôles standard OIDC sont distincts. Le compte de service emploie le rôle filtré `query-users` et l'audience Admin API, sans audience `ebank-api`, sans `manage-users` global, sans administration du realm ni attribution directe de rôles. Le marqueur `ebankOnboardingOperation` est un attribut géré, visible/modifiable par les administrateurs autorisés seulement. Le groupe, la politique et le client sont établis par un bootstrap opérateur, pas par Angular.

Les opérations sont persistées dans une nouvelle table H2 `digital_access_operation`, ajoutée de manière additive par le mécanisme JPA/Hibernate existant. Les clés uniques (customer, username, normalized email, request UUID) et verrous transactionnels protègent contre les doublons. Le secret temporaire n'est pas un champ de la table ni de Customer. Les identités existantes sont préservées. La création désactivée précède le lien bancaire; l'activation suit son commit. Un échec de création, de liaison ou d'activation conserve une opération récupérable. Une nouvelle tentative réutilise le même UUID de demande, le même identifiant et les mêmes données ; l'utilisateur Keycloak ne peut être repris que s'il possède exactement le marqueur serveur de cette opération et le groupe attendu. Un compte déjà activé ne voit pas son mot de passe réinitialisé à la répétition.

Si un identifiant est réservé par une autre identité, la procédure échoue sans l'adopter. Les états d'échec ambigu doivent être examinés par l'opérateur et aucun rapprochement automatique ni suppression de compte distant n'est effectué. Si le gestionnaire a perdu un mot de passe temporaire après un résultat ambigu, il doit recourir à une procédure opérateur vérifiée ; ne jamais modifier les identités existantes pour résoudre un conflit.

## API

Toutes ces routes exigent ADMIN au niveau Customer-Service, avec validation JWT issuer/audience et contrôles de rôle. Le Gateway conserve ses routes authentifiées ; aucun nouvel accès public. Pour les deux POST d'inscription/activation uniquement, le délai de réponse est de 45 secondes (deux phases Keycloak bornées à 15 secondes chacune) ; les autres routes conservent le délai global de 10 secondes.

| Méthode | Route | Données |
|---|---|---|
| GET | `/api/customers/digital-access` | liste customerId, username, status |
| POST | `/api/customers/onboarding` | requestId UUID, name, email, username, temporaryPassword |
| POST | `/api/customers/{id}/digital-access` | username, temporaryPassword |

Les chemins sans préfixe /api sont également validés par la sécurité du service. Aucun rôle, issuer, subject, groupe ou champ supplémentaire n'est accepté. La réponse n'inclut jamais le mot de passe, le marqueur de corrélation ou l'identité technique Keycloak. Les erreurs sont génériques ; 400 pour entrées invalides, 401/403 pour authentification/autorisation, 409 pour conflit et 503 pour indisponibilité. L'intégration est désactivée par défaut lorsque les paramètres privés ne sont pas fournis.

## Recette reproductible (uniquement pile jetable)

Le projet QA local utilise `ebank-secure-onboarding-qa`, `compose.onboarding.qa.yml` et les images historiques déjà vérifiées, plus les images candidates Customer-Service, Gateway et Angular. Le fichier d'environnement privé QA doit fournir toutes les clés obligatoires de `.env.example`, avec valeurs aléatoires distinctes; ne jamais réutiliser un fichier d'environnement officiel ni publier de valeurs réelles. Adresses attendues : `EBANK_WEB_PORT=14400`, `EBANK_KEYCLOAK_PORT=28400`, `EBANK_FRONTEND_ORIGIN=http://localhost:14400`, `EBANK_KEYCLOAK_URL=http://localhost:28400`, `TELEGRAM_BOT_TOKEN=` (vide), `EBANK_ONBOARDING_ENABLED=true`, `EBANK_ONBOARDING_ADMIN_URL=http://keycloak:8080`, `EBANK_ONBOARDING_CLIENT_ID=ebank-customer-onboarding` et un `EBANK_ONBOARDING_CLIENT_SECRET` aléatoire distinct.

L'opérateur utilise une copie fraîche, avec le projet et volumes dédiés, jamais les volumes de la pile officielle:

```powershell
$qa = 'D:\E-Bank-Onboarding-QA-20261226'
$project = 'ebank-secure-onboarding-qa'
$files = @('--project-name',$project,'--env-file',"$qa\.env.qa",'-f','docker-compose.yml','-f','compose.hardening.yml','-f','compose.qa.yml','-f','compose.onboarding.qa.yml')
docker compose @files config --quiet
docker compose @files up -d --no-build --wait keycloak
python -u keycloak/bootstrap_onboarding.py --base-url http://localhost:28400 --credentials-file "$qa\.env.qa" --apply
docker compose @files up -d --no-build --wait
docker compose @files ps
# Importer seulement les variables du fichier QA dans le processus courant, sans les afficher.
Get-Content -LiteralPath "$qa\.env.qa" | ForEach-Object {
  if ($_ -match '^([A-Z_]+)=(.*)$') { Set-Item -Path "env:$($Matches[1])" -Value $Matches[2] }
}
$env:EBANK_QA_DEMO='true'
$env:EBANK_QA_PROJECT=$project
$env:EBANK_QA_BASE='http://localhost:14400'
$env:EBANK_QA_KEYCLOAK='http://localhost:28400'
# NODE_PATH doit contenir playwright-core, EBANK_CHROMIUM peut désigner Edge.
python tests/keycloak_onboarding_permissions.py --credentials-file "$qa\.env.qa"
node tests/onboarding-e2e.cjs
node ebank-angular/qa/onboarding-ui.cjs
# Arrêter uniquement la pile de recette, sans suppression des volumes.
docker compose @files stop
```

Les images historiques référencées dans l'override QA sont celles déjà disponibles sur la machine de test ; ne pas les reconstruire ni écraser les tags utilisés par la pile officielle. Le bootstrap refuse tout port autre que les ports de recette 28400/29190, ou le port officiel 28090 avec autorisation opérateur séparée `--allow-official`. L'origine doit correspondre exactement à celle déclarée dans le fichier privé. Le passage en production locale officielle nécessite une décision et des sauvegardes explicites ; aucun changement automatique de realm, d'issuer ou de configuration n'est effectué par le candidat.

## Limites et exploitation

- Le transport de la démonstration reste local (loopback et réseau Docker interne) ; une mise en production publique nécessite TLS, politique de mots de passe, gestion sécurisée/rotation des secrets, délivrance sécurisée des invitations, surveillance et audit des images.
- La délégation Keycloak gère les utilisateurs du groupe dédié, ce qui reste un privilège sensible. Les opérations sur les autres utilisateurs et rôles doivent être refusées au niveau Keycloak et testées indépendamment.
- Aucun token Telegram officiel n'est utilisé en QA. Le protocole d'association et MCP peut être exercé réellement contre les services locaux avec un identifiant Telegram fictif ; cela ne constitue pas une nouvelle interaction avec le réseau Telegram.
- Pas de suppression de volume, de changement de port officiel, de push ni de fusion.

Voir le rapport `SECURE_ONBOARDING_VERIFICATION.md` pour les résultats vérifiés de cette recette.
