# Consolidation locale E-Bank — proposition, aucune bascule implicite

## Inventaire vérifié (26 décembre 2026)

Le dépôt GitHub principal est au commit de fusion 8623089. La branche locale de
revue part de d825e13, et les images du déploiement final sont celles du build
académique documenté dans ACADEMIC_RELEASE_REVIEW.md. Les identités d'images
Docker de ce déploiement ont été relevées : Angular commence par 591ccd2679d1,
crédit par 731983ebe74a et notifications par 7b8590a16fdc. Il ne faut pas
confondre l'identifiant d'image avec un SHA Git ni présumer un rebuild des modules
inchangés. Le nouveau frontend doit être testé séparément avant toute bascule.

| Déploiement | Web | Issuer Keycloak | Services | Crédit | Notifications |
|---|---:|---:|---:|---:|---:|
| ebank-lab | 4200 | 18089 | 10 | 3 (décisions finalisées) | absent |
| ebank-academic-final-qa2 | 14300 | 28090 | 13 + init Kafka terminé | 10 (1 en attente) | 9 |

Les trois anciens crédits ne correspondent à aucune des dix références du
déploiement final. Les deux jeux d'identifiants de propriétaire sont distincts.
Une association Telegram active existe uniquement dans l'ancien déploiement ;
le nouveau bot n'a aucun jeton de polling configuré. Les deux volumes de base
crédit et les volumes H2/Keycloak sont distincts. Ne jamais partager les volumes
avec un second projet Compose. Aucun changement H2/PostgreSQL n'est requis.

La limite de mémoire Docker est de 15,5 GiB ; les nombreux projets indépendants
occupent une part importante de cette capacité. Ne pas démarrer le troisième
ensemble de services avant le contrôle de capacité et l'arrêt temporaire
explicitement coordonné du seul ancien projet E-Bank.

## QA indépendante, sans données réelles

Les fichiers docker-compose.yml, compose.hardening.yml, compose.qa.yml et
compose.gestionnaire.qa.yml constituent le profil de revue jetable, avec le
projet **ebank-academic-gestionnaire-test**. Les images backend déjà validées
sont réemployées, l'image Angular de revue doit exister. Le profil compose
résolu a été validé : 14 services dont l'initialisation Kafka unique, 6 volumes
privés et seulement deux ports publiés en boucle locale. Réseaux réservés
10.90.60.0/24 à 10.90.67.0/24. Telegram n'a ni jeton ni réseau de sortie.
Ce profil ne constitue pas une nouvelle vérification Telegram réseau réelle.

Exemple PowerShell, secret local préalablement créé et protégé par ACL, jamais
dans Git. Ces commandes ne doivent pas être exécutées avant vérification de la
mémoire et de l'image candidate :

~~~powershell
Set-Location 'D:\E-Bank-Gestionnaire-Review-20261226'
$qa = 'D:\E-Bank-Gestionnaire-Test-Private-20261226'
$dc = @('--project-name','ebank-academic-gestionnaire-test','--env-file',"$qa\.env",'-f','docker-compose.yml','-f','compose.hardening.yml','-f','compose.qa.yml','-f','compose.gestionnaire.qa.yml')
# Démarrer dans un nouveau PowerShell sans variables EBANK_* / TELEGRAM_BOT_TOKEN
# héritées d'un autre projet. Ne jamais afficher docker compose config sans --quiet.
docker compose @dc config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Invalid disposable QA configuration' }
docker compose @dc up -d --no-build --pull never --wait --wait-timeout 420
if ($LASTEXITCODE -ne 0) { throw 'QA startup failed' }
docker compose @dc ps
# QA : http://localhost:15300 ; Keycloak : http://localhost:29090
# En fin de validation, arrêter sans supprimer les données de revue.
docker compose @dc stop
~~~

Le port 14300 et tous ses volumes restent intacts. Les tests mutatifs ne doivent
jamais être dirigés vers 14300 ni 4200 avant confirmation de la nouvelle cible.

## Sauvegarde et restauration avant décision

Conserver les snapshots dans un répertoire D: privé, ACL sans héritage, réservé
au propriétaire, système et administrateurs. Aucune donnée personnelle,
identifiant, jeton ni secret ne doit être commité. Les sauvegardes PostgreSQL
format custom sont contrôlées par pg_restore --list et leur SHA-256. Une
restauration d'essai isolée est nécessaire pour vérifier la récupérabilité
effective. Les fichiers H2 de Customer-Service, comptes et Keycloak doivent être
archivés après arrêt propre (jamais directement depuis une base H2 active).
Le volume Kafka contient le journal et les offsets : conserver une archive
cohérente après arrêt complet du projet. Conserver les historiques de chaque
projet, les fichiers .env, le véritable compose déployé et les identités d'images
dans la sauvegarde privée. Ne pas exécuter docker compose down -v, prune ou toute
suppression de volume.

## Proposition de migration des crédits historiques (à approuver)

- Le hash stable d'une identité est SHA-256 de la chaîne UTF-8
  issuer + caractère NUL + subject. Les deux définitions de realm utilisent
  les mêmes subjects fixes des comptes de démonstration ; valider cette
  propriété à partir de vrais jetons des deux Keycloak ainsi que les ids de
  clients retournés par GET /api/customers/me. Ne jamais relier automatiquement
  des personnes sur la seule base du nom, email ou id numérique.
- Vérifier que les trois références anciennes sont absentes du final, et
  qu'aucun conflit de la contrainte (owner_key, channel, intent_key) n'apparaît
  après projection sur le propriétaire final. Vérifier que les colonnes et
  contraintes de source et cible sont compatibles.
- Préparer les insertions dans une transaction sur une copie restaurée, avec
  attribution de nouvelles clés PK par séquence si nécessaire, conservation
  des références, montant, canal, durée, état, dates, justification, et
  conseiller historique. Conserver la correspondance ancien/nouveau PK ainsi
  que la preuve de provenance dans le dossier privé. L'id du conseiller
  historique représente l'identité dans l'ancien issuer et ne doit pas être
  réécrit sans une convention d'audit explicite.
- Ne pas générer de faux événements historiques Kafka : les anciennes décisions
  précèdent Kafka. Elles apparaîtront dans l'historique des crédits migrés mais
  pas dans la liste des notifications Kafka. Un éventuel backfill distinct
  nécessiterait un protocole approuvé et une provenance explicite.
- Vérifier que les comptes/clients bancaires des propriétaires correspondent
  à leur identité effective et que les soldes/clients supplémentaires de
  l'ancien jeu ne sont pas perdus. Tout écart hors des crédits doit faire
  l'objet d'une décision de migration séparée.
- Ne pas importer les grants/jetons de liaison Telegram à usage unique.
  Préserver l'association historique dans la sauvegarde et réassocier
  explicitement le compte par le flux sécurisé dans le nouveau portail.
  Si le même bot est réutilisé, arrêter l'ancien polling avant de configurer
  le jeton privé du nouveau bot ; ne jamais exécuter deux pollers.
- Obtenir une approbation explicite avant toute insertion sur les volumes
  officiels. Le rollback privilégié est la restauration dans un nouveau
  projet isolé à partir des archives vérifiées, jamais l'écrasement des
  volumes existants.

## Bascule officielle proposée : 4200, issuer 28090 inchangé

1. Confirmer toutes les preuves, backups et choix de migration ; interrompre
   temporairement l'écriture de crédit/notifications pendant la migration.
2. Préparer un jeu de configuration privé du projet final à partir du véritable
   compose final, conserver tous ses secrets et ses volumes, changer seulement
   EBANK_WEB_PORT=4200 et EBANK_FRONTEND_ORIGIN=http://localhost:4200.
   EBANK_KEYCLOAK_PORT=28090 et EBANK_KEYCLOAK_URL=http://localhost:28090
   restent inchangés afin de préserver les owner_key et notifications Kafka.
3. Dans le Keycloak final, exporter et sauvegarder la configuration effective
   du client ebank-angular. L'import realm n'écrase pas un client persistant
   existant au redémarrage. Mettre à jour précisément redirectUris (racine
   port 4200 et silent-check-sso.html), webOrigins et post.logout.redirect.uris.
   Ne jamais élargir les URI à un joker. Vérifier la configuration effective
   avec kcadm, sans afficher de jetons ou mots de passe.
4. Arrêter uniquement l'ancien projet en conservant tous ses conteneurs et
   volumes (pas de down). Utiliser le même nom de projet Compose final et les
   mêmes volumes ; mettre à jour/régénérer les conteneurs dont l'origine
   publique change, et sélectionner l'image Angular candidate validée.
5. Vérifier health, issuer discovery, configuration runtime Angular, login
   OIDC et redirection/logout pour les quatre profils, isolation des routes
   et des notifications, crédits historiques, Kafka/notification, et
   réassociation réelle Telegram si autorisée. Le port 14300 ne sera plus
   l'entrée officielle. Aucun autre projet Docker n'est modifié.
6. Rollback si un contrôle échoue : arrêter le projet final sans suppression,
   restaurer la configuration précédente (14300/origine et client Keycloak)
   puis relancer les mêmes conteneurs/volumes ; redémarrer l'ancien projet
   seulement après vérification de la disponibilité 4200 et de l'unicité du
   polling Telegram. En cas de modification des données, utiliser les
   archives restaurées dans un projet distinct et revalider avant bascule.

**Statut :** plan de revue, pas une exécution de migration ni une bascule.
Aucune publication, destruction ou modification de main.
## Preuve de restauration et répétition contrôlée

Trois dumps PostgreSQL (ancien crédit, crédit final, notifications finales) ont
été restaurés réellement dans un conteneur de revue séparé, sans réseau ni port.
La restauration des notifications retourne neuf lignes. Le script
`scripts/review_legacy_credit_migration.py` vérifie le nom, label et réseau du
conteneur, les trois identités de démonstration effectivement authentifiées
dans chaque issuer, les hashes owner, les rôles et les clients retournés par
l'API. Les deux répertoires réels contiennent chacun deux clients identiques et
quatre comptes identiques sur les ids, propriétaire, type et solde ; les dates
de création des quatre comptes divergent entre les instances de seed. Conserver
les dates de la version finale et les anciennes dates dans l'archive privée.

La répétition transactionnelle a validé trois anciens crédits + dix finaux =
treize projetés, sans collision de référence ni de clé d'idempotence. Montants
convertis avec Decimal, champs historiques vérifiés exactement, conseiller
historique conservé et outbox inchangée. Le rollback a ramené la copie finale
à dix crédits ; aucune notification Kafka historique n'a été fabriquée.
L'association Telegram active de l'ancien jeu reste sauvegardée et exige un
nouveau lien sécurisé lors de la bascule. Aucun grant/jeton importé.

Le conteneur de revue de migration a été arrêté avec son volume dédié conservé.
Aucune transaction de migration n'a été appliquée sur un déploiement en cours.
Les preuves d'identités, références et correspondances de clés restent privées.
## Checklist d'application explicite (non exécutée)

Le SQL privé proposé par `scripts/export_legacy_migration_sql.py` est à
générer uniquement depuis les copies restaurées **fraîchement** après arrêt
des écrivains. L'exporteur utilise le même contrôle d'identité et la même
prévalidation que la répétition. Il produit une transaction avec empreintes
SHA-256 de toutes les lignes de crédit, outbox, liens et grants du final,
verrouillage des quatre tables, et assertions de correspondance de chaque
champ. Par défaut le SQL se termine par ROLLBACK ; l'option psql
approved_apply=true n'est autorisée qu'après approbation humaine du fichier
privé et de son SHA-256. Ne jamais utiliser cette option pendant la revue.
Même un rollback de séquence SQL peut consommer des ids ; répéter seulement
sur une base de copie jetable.

Avant la bascule :

1. Décider d'une fenêtre sans activité. Arrêter le portail, gateway et bot
   ancien ; arrêter également portail, gateway, bot et services écrivains de
   crédit/notifications du final (aucun autre projet). Garder les bases
   en marche pour des dumps logiques stables. Vérifier le polling unique.
2. Redumper les bases de crédit ancienne et finale et notifications finale
   avec pg_dump format custom ; vérifier les SHA-256, pg_restore --list et
   restaurer dans un projet de revue **nouveau** (réseau none, aucun port,
   nommé et marqué comme exigé par les scripts de revue). Recalculer les
   empreintes depuis ces snapshots ; si les nombres/empreintes diffèrent de
   la première répétition, interrompre et refaire la validation. Toute
   nouvelle identité non démontrée bloque. Vérifier l'égalité des répertoires
   des clients/comptes ; les dates des comptes de seed peuvent différer et
   restent archivées, pas réécrites.
3. Exécuter le script review_legacy_credit_migration.py sur ces copies, puis
   exporter la transaction privée et sa garde d'empreintes. Vérifier les trois
   références/identités/états existants ainsi que toutes éventuelles nouvelles
   lignes, le contrôle des collisions, et le rollback. Vérifier que l'ancienne
   base est toujours immuable, que tous les dumps et archives sont cohérents,
   et que personne n'a relancé un écrivain.
4. Soumettre le hash SHA-256 du SQL exact et les agrégats pour approbation.
   Après approbation uniquement, le DBA exécute ce SQL dans le conteneur
   PostgreSQL du projet final **vérifié par label et nom**, avec psql
   -v ON_ERROR_STOP=1 -v approved_apply=true ; stdin provenant du fichier
   privé, stdout/stderr vers fichiers privés (les références/ids ne doivent
   jamais être imprimés dans un terminal partagé). Arrêter à la moindre
   divergence des empreintes. Consigner la table old_id/new_id/reference
   produite dans le dossier privé. Les séquences attribuent les nouveaux PK.
   Aucune modification d'outbox, notification ou grant.
5. Préserver le volume Keycloak. L'export effectif du client persisté avant
   migration a confirmé exactement redirectUris :
   http://localhost:14300/ et http://localhost:14300/silent-check-sso.html ;
   webOrigins : http://localhost:14300 ; post.logout.redirect.uris :
   http://localhost:14300/. L'export doit être actualisé avant bascule et
   conservé confidentiellement. Le clientId public doit rester ebank-angular.
   Remplacer uniquement ces trois paramètres via l'API d'administration
   Keycloak (GET -> vérification client exact -> PUT -> GET), par les mêmes
   URI en port 4200. Ne changer ni le realm ni les rôles, ni l'issuer 28090.
   En rollback, remettre exactement les valeurs exportées.
6. Configurer EBANK_WEB_PORT=4200 et EBANK_FRONTEND_ORIGIN=http://localhost:4200
   dans une copie privée de la configuration finale, maintenir l'image Angular
   revue validée et EBANK_KEYCLOAK_PORT=28090. Keycloak, gateway et crédit
   utilisent la nouvelle origine. Vérifier docker compose config --quiet.
   Ne pas utiliser un nouveau nom de projet : les six volumes finaux doivent
   rester les mêmes. Après confirmation, démarrer le final ; aucun conteneur de
   l'ancien projet n'est redémarré. Tester l'issuer, tous les profils,
   historique 13 crédits, 9 notifications, et le nouveau lien Telegram.
7. Pour le bot, seul le jeton historique autorisé peut être transféré de façon
   privée une fois l'ancien poller arrêté. Les clés internes de la version
   finale restent ses clés ; refaire l'association avec l'utilisateur par le
   lien/code existant et vérifier annulation/confirmation. Le compte Telegram
   ne doit pas être relié sur une supposition. Ne pas réutiliser grants
   expirés ni anciennes liaisons copiées.
8. Rollback : ne jamais effacer ni écraser une base. Restaurer les archives
   dans un **nouveau** projet de récupération si des données ont été importées.
   Avant migration, config et client Keycloak exacts suffisent pour remettre
   14300 ; vérifier libération du port 4200 et arrêter le bot final avant
   redémarrage de l'ancien poller. Aucun volume supprimé.

État des sauvegardes : les quatre volumes anciens et les six volumes finaux,
ainsi que les deux montages anonymes Kafka de la version finale, ont été
sauvegardés après arrêt cohérent. Douze TARs ont été relus fichier par fichier
et vérifiés par SHA-256 ; 24 fichiers du manifeste initial sont également
conformes. Les trois dumps PostgreSQL ont été réellement restaurés et la
répétition a réussi. Les fichiers H2 et Kafka ont été contrôlés par inventaire
et hash, pas restaurés dans un second ensemble complet. Les deux projets ont
été redémarrés avec exactement leurs 10 et 13 conteneurs précédemment en cours.
## Contrôles complémentaires

La comparaison GitHub de d825e13 à main (8623089) retourne un commit de fusion
supplémentaire et zéro fichier différent. Les neuf identifiants d'images
applicatives actuellement utilisés par QA2 correspondent exactement au
manifeste de build source antérieur (9/9 sorties 0). Chaque arbre du module
du commit de construction correspond à d825e13. Aucun nouveau build backend
n'est donc requis pour une modification limitée au frontend.

Le script `scripts/prepare_keycloak_port_cutover.py` a généré une
représentation cliente candidate hors ligne à partir de l'export effectif,
avec modification contrôlée des trois seuls champs autorisés. Le client
actuel n'a pas été modifié. Six tests unitaires fictifs de
`scripts/test_review_legacy_credit_migration.py` réussis : précision monétaire,
conservation de l'historique, refus des collisions d'idempotence/référence,
refus d'identité inconnue ou incorrecte, et transition précise des URI.
### Vérification du SQL exporté

Le conteneur PostgreSQL de revue déjà restauré a été redémarré seul après
l'arrêt de la QA fonctionnelle. L'export SQL privé a été produit, puis exécuté
sans la variable approved_apply : ROLLBACK réel observé. Les quatre empreintes
de tables cibles et l'empreinte de la source sont restées exactement
inchangées. Le plan couvre trois crédits et conserve dix lignes finales
après rollback. Le SHA-256 du fichier SQL privé et les logs sont retenus avec
la preuve ; aucun contenu privé n'est dans Git. Un redump et une comparaison
d'empreintes fraîches restent impératifs avant toute application réelle.
Le conteneur de répétition est de nouveau arrêté.
Empreinte SHA-256 de la proposition privée vérifiée avec ROLLBACK :
`7c7f736545f6554f6e1fe1871ea08ec6aec6701059fc30264be2e601bd952a57`.
Cette empreinte identifie la proposition examinée ; elle n'autorise aucune
exécution réelle et doit être comparée à une nouvelle preuve de fraîcheur
avant toute décision d'application.


## Exécution autorisée le 26 décembre 2026 — mise à jour

Après validation explicite de la propriétaire, le contrôle bloquant H2 a passé :
3 clients et 5 comptes fictifs dans la pile QA, empreinte canonique SHA-256
identique avant/après redémarrage des deux services. Les sauvegardes fraîches
des deux installations ont été contrôlées par SHA-256 et inventaires d'archives.
Les trois nouveaux dumps PostgreSQL ont réellement été restaurés dans la pile
de revue hors réseau et correspondaient aux empreintes approuvées. Le SQL
privé approuvé (SHA-256 `7c7f736545f6554f6e1fe1871ea08ec6aec6701059fc30264be2e601bd952a57`)
a été appliqué en transaction à la seule base finale, après vérification des
empreintes. Résultat avant nouveau test Telegram : 13 demandes, 9 notifications
inchangées, aucun événement historique artificiellement créé.

La bascule vers http://localhost:4200 est effective. Keycloak conserve son
issuer http://localhost:28090/realms/ebank-realm. Les seuls champs client modifiés
sont les redirectUris, webOrigins et post.logout.redirect.uris nécessaires au
nouveau portail. Les 13 services, les six volumes finaux, et le conteneur
d'initialisation Kafka (code 0) ont été vérifiés après arrêt/démarrage complet
de la pile E-Bank, sans redémarrer le moteur Docker Desktop des autres projets.
Les empreintes des 13 crédits, 9 notifications, outbox, associations et grants
étaient inchangées après le redémarrage. Les 21 contrôles navigateur réels des
quatre comptes ont été rejoués sur 4200 avec succès.

La configuration privée officielle et les lanceurs protégés sont disponibles
localement dans `D:\E-Bank-Cutover-Private-20261226\official-config`.
Démarrage/arrêt conservant tous les volumes :

~~~powershell
& 'D:\E-Bank-Cutover-Private-20261226\official-config\Start-Ebank.ps1'
& 'D:\E-Bank-Cutover-Private-20261226\official-config\Stop-Ebank.ps1'
~~~

L'ancien projet est arrêté et conservé en sauvegarde récupérable. La pile QA
jetable est arrêtée sans suppression de volumes. Le vrai bot est configuré
uniquement dans la pile officielle. Amal a confirmé personnellement le code de
liaison à usage unique dans le portail officiel ; le statut Compte associé
a été observé. Une nouvelle demande de démonstration de 3 478,21 MAD sur 11 mois
a été confirmée via le vrai bot Telegram et le MCP, puis vérifiée dans PostgreSQL
(une seule ligne TELEGRAM/PENDING), avec un événement CREDIT_CREATED publié
via l'outbox. Le même dossier est visible par Amal et le conseiller et inaccessible
à Samir (HTTP 404). Le total final est 14 crédits (13 historiques préservés +
1 nouvelle demande fictive), 9 notifications inchangées. La nouvelle demande
reste en attente, sans décision ni notification artificielle. Aucun secret, sauvegarde privée ni SQL nominatif ne figure
dans ce dépôt. Aucun push ni merge n'a été effectué.
