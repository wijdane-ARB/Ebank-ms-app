# Vérification du travail complémentaire E-Bank

Ce fichier distingue les tests exécutés des étapes qui nécessitent encore un
environnement ou des identifiants. Les données sont fictives.

**Statut actuel :** régression intégrée majeure `302340b` PASS pour les
fonctionnalités existantes, dont Docker et Telegram réel/MCP ;
[rapport majeur](docs/MAJOR_LIVE_REGRESSION.md).
La première table et les sections initiales ci-dessous sont **historiques**,
pas le bilan des versions actuelles.

**ÉTAT DE LIVRAISON ACADÉMIQUE : INCOMPLET (NO-GO).** Le
[PDF officiel, Projet E-Bank – Suite et Version Finale](https://classroom.google.com/c/ODg2Mjg0NzYwODI4/a/OTAyODI4NjIyMjU1/details)
du Pr. Mohamed YOUSSFI (échéance affichée : **27 décembre 2026, 23 h 59**)
impose Kafka et un service de notifications en plus du parcours Angular /
Telegram via MCP. La pile gelée ne contient ni Kafka, ni producteur
d'événements de crédit, ni consommateur Notifications, ni affichage des
notifications dans Angular. Le test obligatoire de reprise/rejeu est absent.
Aucun résultat Kafka n'est revendiqué. Le parcours crédit seul a passé la
régression intégrée, mais le travail ne satisfait pas encore l'énoncé complet.
Le rendu final n'est pas effectué.

## Vérifications historiques (versions d'origine)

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

## Commandes de vérification (dépendances gelées)

```sh
for module in dicovery-sevice Customer-Service ebank-service gateway-service credit-service; do
  bash mvnw -f "$module/pom.xml" verify || exit 1
done
# Node.js 22.24.0 ; Java 21.
npm --prefix ebank-angular ci
npm --prefix ebank-angular run typecheck
npm --prefix ebank-angular run build
python -m venv .venv
. .venv/bin/activate
# Python 3.12.
python -m pip install --upgrade pip==26.3.1
python -m pip install -c mcp-server/constraints-linux-py312.txt -r mcp-server/requirements.txt -r telegram-bot/requirements.txt
python -m pip check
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

## Contrôles complémentaires sous Docker — 25 décembre 2026

- Les dix services du projet `ebank-lab` étaient en cours d'exécution ; neuf disposaient d'un état healthy et le bot Telegram était démarré.
- Connexion réelle des comptes fictifs via Keycloak (Authorization Code + PKCE), passage par le Gateway et lecture de l'historique d'Amal : deux dossiers traités, motif et date de décision présents.
- Contrôle d'isolation : Samir ne pouvait consulter aucune des deux références d'Amal (HTTP 404) ; accès d'Amal à l'API conseiller refusé (HTTP 403).
- Le gestionnaire de commandes du bot exécuté dans le conteneur a appelé le véritable serveur MCP et le service Crédit : lecture des références par /status, annulation avant confirmation, puis contrôle d'un ancien bouton de confirmation. Aucun dossier additionnel n'a été créé. La sortie Telegram a été capturée en mémoire, sans envoyer de message ni effectuer de nouveau long polling. Ce contrôle ne constitue pas une nouvelle conversation sur le réseau Telegram.
- Redémarrage ciblé de PostgreSQL et du service Crédit, sans suppression de volume. Après redémarrage, les deux services étaient healthy. Les deux demandes existantes, leurs décisions, motifs et dates étaient toujours présents dans l'API et PostgreSQL ; le lien Telegram et les contrôles d'isolation étaient conservés. Les indicateurs du conseiller restaient identiques.

| Canal | Montant fictif (MAD) | Durée (mois) | Décision |
| --- | ---: | ---: | --- |
| Angular | 15 000 | 12 | ACCEPTED |
| Telegram | 25 000 | 24 | REJECTED |

Indicateurs : 0 en attente, 1 acceptée, 1 refusée, délai moyen 214,1265 s (environ 3 min 34 s). Aucune modification des comptes, aucune nouvelle demande créée, et aucune publication GitHub lors de ces contrôles. Les observations antérieures de l'utilisateur lors de sa démonstration Telegram réelle sont distinctes du contrôle de la logique du bot avec sortie locale ci-dessus.
### Test Telegram réel — 25 décembre 2026, 13 h 29–13 h 30 UTC

Dans Telegram Web authentifié, la commande `/status` a retourné les deux dossiers existants (15 000 MAD accepté, 25 000 MAD refusé). Une nouvelle conversation `/credit` a recueilli 1 234 MAD et 6 mois, puis a affiché le récapitulatif. Le bouton **Annuler** a été utilisé avant confirmation ; le bot réel a répondu « Conversation annulée. Aucune nouvelle demande n’a été envoyée. » Une nouvelle commande `/status` a retourné exactement les deux mêmes références et décisions. Vérification directe PostgreSQL : deux dossiers au total, un accepté, un refusé, zéro en attente. Aucun dossier ajouté. Ce contrôle a utilisé le réseau Telegram réel, le bot en cours d'exécution et son backend MCP ; il ne s'agit pas du test à sortie capturée ci-dessus. Aucune identité Telegram ni clé de service n'est publiée.

### Fiabilité Telegram — correctif et non-régression (25 décembre 2026)

- Le bot avançait auparavant l'offset `getUpdates` avant de traiter l'événement. Le traitement est maintenant ordonné par identifiant, avec trois tentatives au maximum (attentes 1 s et 2 s), puis abandon explicite journalisé sans contenu sensible pour éviter de bloquer tous les événements suivants. L'offset avance après traitement réussi ou abandon explicite.
- Un échec d'envoi de la réponse après une transition restaure le dialogue précédent encore valide ; une confirmation dont le crédit a déjà été enregistré réutilise la même intention et la même autorisation idempotente. Aucun nouveau crédit n'a été créé lors du test de réessai. Cela ne garantit pas une livraison exactement une fois : les réponses peuvent être répétées après une panne, un événement peut être abandonné après trois échecs, et les dialogues sont en mémoire. En cas de doute, le client consulte /status avant de refaire une demande.
- La course d'association entre deux clients était déjà protégée par verrou de ligne, contrainte d'unicité et gestion de DataIntegrityViolationException (HTTP 409). Un nouveau test en concurrence réelle sur deux threads et H2 en mode PostgreSQL a déclenché une violation d'unicité et vérifié un HTTP 200, un HTTP 409, un seul propriétaire de l'identifiant Telegram et zéro demande de crédit. La contrainte UNIQUE (telegram_user_id) a également été vérifiée en lecture seule dans le PostgreSQL du laboratoire. Aucun changement du schéma ou du service Java de production n'a été nécessaire. Le scénario concurrent n'a pas été exécuté sur les données du laboratoire.
- Résultats : 9/9 tests Python (6 historiques + 3 nouveaux) dans un conteneur jetable sans accès réseau externe ; 7/7 tests Java de Crédit (6 historiques + 1 nouveau), Java 21, H2. Tous réussis. Le correctif reste dans le code local ; le bot du laboratoire n'a pas été reconstruit/redémarré pour ces tests et aucune publication GitHub n'a été effectuée.

## Final major-upgrade integrated regression (25 December 2026)

Tested commit 302340b in separate ebank-major-qa. All ten services running, nine configured healthy; baseline and extended real browser tests passed; real Telegram/MCP submission, repeat-confirm rejection, advisor refusal and Telegram status verified; five QA credit rows unchanged after PostgreSQL/credit restart. Original runtime restored: exact original credit-row fingerprint unchanged and real original Telegram status operational. See docs/MAJOR_LIVE_REGRESSION.md for comparison, logs, screenshots and limits. No GitHub push, merge or deployment over original.

Ce PASS ne couvre pas Kafka/Notifications ni leur scénario de reprise/rejeu obligatoire.

## Revue académique finale

Le PDF officiel complet ajoute un socle Kafka/Notifications obligatoire absent de la révision gelée. Revue **NO-GO**, détaillée dans [docs/ACADEMIC_RELEASE_REVIEW.md](docs/ACADEMIC_RELEASE_REVIEW.md). Build source propre partiel : Eureka + MCP + Telegram PASS, 5 autres images non exécutées pour préserver l'espace disque. Les résultats fonctionnels 302340b restent valides pour le périmètre crédit Angular/Telegram.
