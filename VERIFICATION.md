# Vérification du travail complémentaire E-Bank

Ce fichier distingue les tests exécutés des étapes qui nécessitent encore un
environnement ou des identifiants. Les données sont fictives.

| Contrôle | Résultat |
| --- | --- |
| Maven / Java 21 | 13 tests réussis : 3 Client, 2 Comptes, 1 Eureka, 1 Gateway et 6 Crédit. Les cinq modules ont produit leurs JAR exécutables. |
| Frontend Angular | Vérification TypeScript et compilation optimisée réussies. |
| Bot et MCP | Six tests Python réussis : découverte et appel via le vrai SDK MCP en Streamable HTTP sur loopback, accès refusé sans clé, association, confirmation explicite, annulation, expiration et rejeu. Telegram et le service crédit sont doublés dans cette suite. |
| Pile native et authentification | Keycloak 26.8.2, Eureka, Gateway, Clients, Comptes, Crédits, serveur MCP et Angular démarrés. JWT obtenu avec code et S256 ; routes historiques et isolation des clients vérifiées côté serveur. |
| Navigateur Chromium 141 | Code + PKCE S256, deux soumissions depuis le formulaire, comptes, historique, isolation entre deux clients, affichage mobile, rôle interdit et déconnexion ; tableau conseiller, motif, acceptation/refus et filtre ; écrans Eureka et Swagger affichés. La console Keycloak a été vérifiée séparément via le realm master. |
| Crédit et vrai PostgreSQL | PostgreSQL 16.2 natif : demande, idempotence, double confirmation Telegram simulée, vraie soumission via MCP 2025-11-25 au service Crédit, historique commun, deux décisions et filtre par date contrôlés. Un redémarrage de Crédit et PostgreSQL conserve la décision et son motif. |
| Telegram public | Non exécuté : aucun token de bot réel fourni. |
| Docker Desktop | Compose v2.40.3 : configuration validée, 10 services résolus. Docker Desktop 29.9.3 sous Windows : configuration validée et premier build lancé. Dernier contrôle : téléchargement d’images en cours, aucun des 10 conteneurs E-Bank encore observé en marche. Aucun résultat Docker n’est déduit de la pile native. |

## Commandes de vérification

```sh
for module in dicovery-sevice Customer-Service ebank-service gateway-service credit-service; do
  bash mvnw -f "$module/pom.xml" verify || exit 1
done
npm --prefix ebank-angular ci
npm --prefix ebank-angular run typecheck
npm --prefix ebank-angular run build
python -m venv .venv
. .venv/bin/activate
python -m pip install -r mcp-server/requirements.txt -r telegram-bot/requirements.txt
python -m unittest discover -s telegram-bot -v
```

Le [scénario navigateur](ebank-angular/qa/) et `tests/stack_integration.py`
s’exécutent uniquement sur le laboratoire jetable. Ils créent de vraies demandes
fictives. Préparer les mêmes valeurs locales que pour le realm, fixer
`EBANK_QA_DEMO=true` et ne jamais utiliser des comptes réels.


### Rejouer le test de bout en bout

Sur une **pile locale dédiée et jetable**, avec PostgreSQL de démonstration,
Keycloak sur 18089 et un accès MCP uniquement en loopback : fournir localement
les mots de passe des trois comptes fictifs, `EBANK_BOT_KEY` et `MCP_BOT_SECRET`,
puis lancer `EBANK_QA_DEMO=true python tests/stack_integration.py`. Le script
obtient les JWT avec code + PKCE, crée une demande Angular par HTTP et une
demande Telegram avec une mise à jour simulée en amont ; le serveur MCP et
PostgreSQL sont réels. Ne jamais exposer le port MCP du Compose pour ce test :
utiliser une pile native ou lancer la partie MCP depuis le réseau privé.
Après redémarrage de Crédit et PostgreSQL, ajouter
`--verify-persistence <référence-de-démo>`.

Sur le portail, `npm --prefix ebank-angular run qa:browser` rejoue les
scénarios Chromium après configuration du navigateur de test ; le parcours
crée et décide de vraies demandes fictives. Attendre que les instances soient
enregistrées dans Eureka **et** visibles dans le cache du Gateway avant de
lancer les tests ou d’ouvrir le portail. Voir [le guide Angular](ebank-angular/README.md).
