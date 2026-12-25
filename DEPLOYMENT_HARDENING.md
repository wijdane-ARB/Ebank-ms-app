# Déploiement : démonstration renforcée et conditions de production

Le lancement académique historique à dix services reste inchangé : aucune base,
aucun secret et aucun conteneur existant ne doivent être réinitialisés.
Les overlays sont des options de configuration, pas une certification.
Les quatre variantes Compose ont été validées avec valeurs fictives.
La régression majeure `302340b` a ensuite vérifié la pile renforcée
isolée à dix services, OIDC, routage, Telegram/MCP et persistance ;
voir [rapport de régression majeure](docs/MAJOR_LIVE_REGRESSION.md).
Elle a utilisé des images runtime issues de JAR/dist contrôlés, pas un
build multi-stage complet ni un déploiement de production.

**Limite académique :** aucun broker Kafka, producteur d'événements, service
Notifications ou affichage de notifications Angular n'est implémenté.
Le scénario de reprise/rejeu obligatoire reste non exécuté.

## Démarrage local renforcé (optionnel, dix services)

Docker Compose >= 2.24.4 est requis pour les balises de fusion
`!reset` et `!override`. Faire une copie locale de `.env.example` dans
`.env.hardened` et renseigner des identifiants de démonstration aléatoires,
**distincts de l'environnement actif**. Laisser Telegram désactivé : un seul
processus de long polling peut utiliser un token réel.

Pour ne rien modifier de la pile active, utiliser un autre nom de projet,
`ebank-hardened`, et des ports libres : par exemple
`EBANK_WEB_PORT=14200`, `EBANK_FRONTEND_ORIGIN=http://localhost:14200`,
`EBANK_KEYCLOAK_PORT=28089` et `EBANK_KEYCLOAK_URL=http://localhost:28089`.
La commande de validation ne lance rien.

```powershell
docker compose -p ebank-hardened --env-file .env.hardened -f docker-compose.yml -f compose.hardening.yml config --quiet
# Seulement après revue et approbation des ports/volumes :
docker compose -p ebank-hardened --env-file .env.hardened -f docker-compose.yml -f compose.hardening.yml up --build -d --wait
docker compose -p ebank-hardened --env-file .env.hardened -f docker-compose.yml -f compose.hardening.yml ps
```

Le profil retire les publications directes d'Eureka, du Gateway et de Swagger.
Seul le portail et l'identité restent disponibles sur 127.0.0.1 ; PostgreSQL
crédit et les interfaces MCP ne sont pas publiés. Les réseaux internes isolent
le SQL du réseau général, séparent MCP du navigateur et interdisent la sortie
Internet aux réseaux internes. Le bot dispose d'une interface de sortie
distincte pour le réseau Telegram ; l'interface edge permet les ports locaux.
Cette segmentation est un principe de moindre exposition, non une preuve
d'une isolation totale : la politique de sortie et les chemins applicatifs
internes restent à vérifier. Aucun privilège supplémentaire ne peut être
acquis via setuid (`no-new-privileges`).

Le portail Nginx fournit un CSP partiel (interdiction des objets, restrictions
de base et d'ancêtres), anti-framing SAMEORIGIN compatible avec le callback
OIDC local, nosniff, referrer same-origin, Permissions-Policy, et no-store
pour tous les contenus. Limite locale approximative de 20 requêtes API/s
par IP, burst 40, statut 429, requête <= 64 Kio. Cette limite ne couvre pas
les accès directs du mode de démonstration. Derrière un proxy TLS, le vrai
client ne doit être accepté qu'après configuration vérifiée des proxys de
confiance. Tester avant d'ajouter un CSP script/style strict : Angular
optimise le CSS et Keycloak utilise des iframes. Pas de HSTS en HTTP local.

Arrêt du projet jetable sans détruire les volumes :

```powershell
docker compose -p ebank-hardened --env-file .env.hardened -f docker-compose.yml -f compose.hardening.yml down
```

Ne pas utiliser `down -v`, ne pas partager les volumes existants, ne pas
remplacer une base active ou son realm.

## Candidat de production : revue uniquement, pas de démarrage

`compose.production-candidate.yml` complète l'overlay précédent : Keycloak
démarre en mode production (`start`, sans import de realm de démonstration)
et utilise un PostgreSQL dédié, sur réseau interne. Le crédit active son profil
`prod`. Les données d'exemple Customer/Account sont désactivées. Utiliser un
nouveau projet et une copie locale de `.env.production.example`, jamais .env
du laboratoire. Les anciennes variables de mots de passe de démonstration
restent requises par l'interpolation du fichier de base avant fusion ;
elles ne sont pas injectées dans le Keycloak final.

```powershell
# Validation de configuration uniquement, après remplissage du fichier privé :
docker compose -p ebank-production-candidate --env-file .env.production -f docker-compose.yml -f compose.hardening.yml -f compose.production-candidate.yml config --quiet
```

**Bloquants avant tout traitement de données réelles :**

1. TLS : configurer un reverse proxy de confiance avec certificats entretenus,
   noms DNS HTTPS distincts pour portail et Keycloak, et renouvellement ;
   fixer les origines/émetteurs, supprimer tous les accès HTTP directs externes.
   Les ports loopback ne sont que les upstreams du proxy local. Écraser les
   en-têtes `Forwarded` / `X-Forwarded-*` apportés par le client, limiter
   explicitement les adresses de proxy approuvées dans Keycloak,
   vérifier redirections OIDC/PKCE et HSTS (uniquement sous HTTPS).
2. Identité : provisionner explicitement un realm neuf `ebank-realm`,
   client public `ebank-angular` avec Authorization Code + PKCE S256,
   audience `ebank-api`, URI exactes, rôles CLIENT/CONSEILLER/ADMIN et
   association `(iss, sub)` des clients vérifiés via procédure d'administration ;
   jamais importer le realm de cours avec comptes fictifs ni un mot de passe de
   bootstrap dans Git. Remplacer/supprimer le compte administratif temporaire
   et protéger l'interface d'administration par réseau/VPN et MFA.
3. Secrets : l'option locale repose encore sur des variables d'environnement ;
   utiliser un gestionnaire de secrets en exploitation, rotation, permissions
   minimales, clés distinctes, sans afficher `docker compose config` complet.
4. Données : le crédit utilise Flyway V1 (création contrôlée sur base neuve),
   V2 (index de rétention) et Hibernate validation en profil `prod`.
   Pas de baseline automatique. Une base PostgreSQL existante exige une
   sauvegarde cohérente, restauration de test, comparaison du schéma avec V1
   et baseline manuelle uniquement après validation explicite ; vérifier V2
   sur la restauration ainsi que les contraintes et le retour arrière avant
   migration réelle. Ne jamais pointer le profil production vers le volume
   H2/PostgreSQL du laboratoire. Les services Customer et Account utilisent
   encore H2 et ddl-auto=update : migrations versionnées, stockage durable,
   restauration et tests de concurrence restent nécessaires.
5. Exploitation : contrôler le trafic sortant, rétablissement, protections
   DoS/API, quotas identité et IP au proxy, journalisation sans données
   sensibles, audit des accès, délais/annulations, rétention et sauvegardes
   chiffrées, plan de réponse aux incidents et révision régulière des dépendances.
   Faire vérifier la compatibilité des images, tags/digests approuvés,
   scans d'images et régression OIDC/HTTP sur environnement réaliste.
6. Telegram : les messages sortent au fournisseur Telegram ; maintenir le bot
   désactivé tant que la politique de confidentialité, consentement,
   minimisation et fournisseur n'ont pas reçu d'accord. La démonstration ne
   prouve ni la conformité bancaire ni la confidentialité de Telegram.

Le passage du mode de cours au mode production constitue un changement
d'architecture et de données : pas de déploiement présumé, et pas de migration
sans revue/autorisation explicite.


**Mise à jour dépendances majeures :** Spring Boot 4.1.4 / Cloud 2025.1.6,
229 coordonnées Maven résolues sans correspondance OSV lors du contrôle,
npm complet et production sans alerte ; les 29 dépendances Python contraintes
plus pip avaient précédemment zéro correspondance OSV. Les avis
Spring 3.5/Angular 20 qui subsistent dans ce document concernent la branche
fallback précédente. Ces audits ponctuels ne couvrent ni les images, ni
l'OS, ni tous les composants Keycloak, et ne prouvent pas une absence de
vulnérabilités.

## Politique des dépendances et restauration

La CI vérifie automatiquement le niveau high/critical des dépendances npm
d'exécution et conserve séparément le rapport complet des outils de
développement même en présence d'alertes. Les arbres Maven de runtime et
l'inventaire Python résolu sont également exportés pour revue. Une erreur de
scan, une alerte résiduelle ou une dépendance non évaluée n'est jamais un
résultat « zéro vulnérabilité ». Les inventaires Maven/Python doivent faire
l'objet d'un contrôle d'avis actualisé et de scans d'images avant livraison
réelle. La compatibilité Spring 3.5/Spring Cloud 2025.0 ne justifie pas
d'ignorer les avis résiduels corrigés uniquement dans une autre ligne de
versions ou une offre de support. Le passage en production reste bloqué
tant que les alertes de runtime pertinentes ne sont pas corrigées, ou
explicitement évaluées et acceptées par le responsable de sécurité.

Les contrôles applicatifs limitent l'exposition : l'actuator n'expose pas
les endpoints d'administration modifiables/env, les validations JWT
requièrent émetteur/audience/type, et aucun serveur de développement Angular
n'est exposé par le conteneur final. Ces contrôles sont des mitigations de
surface, non des correctifs de toutes les vulnérabilités des bibliothèques.

La revue a lieu dans un autre dossier ; les conteneurs actifs et leurs
volumes ne sont pas modifiés. Pour revenir à la configuration d'origine,
arrêter uniquement un éventuel projet jetable (commande ci-dessus) et
reprendre le dossier d'origine. Vérifier sans changement :

```powershell
Set-Location 'D:\E-Bank-Integration'
docker compose ps
```

Si un redémarrage de la pile d'origine est réellement nécessaire et autorisé,
conserver son `.env`, ses volumes et ses images en place, puis
`docker compose up -d --wait --no-build` dans ce dossier, uniquement si les
images historiques sont encore présentes. Ne pas reconstruire la pile
historique ni utiliser `down -v`, ni réutiliser le nom de projet
`ebank-lab` avec les overlays de revue.


### Avis résiduels historiques de la branche Spring 3.5 (pas ceux du candidat majeur)

Le scan ponctuel OSV de la branche de durcissement antérieure (pas une certification continue)
a relevé notamment les avis ci-dessous, sans correctif compatible identifié
dans la ligne concernée : Eureka legacy / commons-configuration
[GHSA-pvp8-3xj6-8c6x](https://github.com/advisories/GHSA-pvp8-3xj6-8c6x)
et commons-lang
[GHSA-j288-q9x7-2f5v](https://github.com/advisories/GHSA-j288-q9x7-2f5v) ;
Boot/Actuator [GHSA-qrf8-rpgm-gx6r](https://github.com/advisories/GHSA-qrf8-rpgm-gx6r) ;
Spring Security [GHSA-vj7f-9q44-g5xv](https://github.com/advisories/GHSA-vj7f-9q44-g5xv),
[GHSA-jvvm-h938-83p5](https://github.com/advisories/GHSA-jvvm-h938-83p5) ;
Framework [GHSA-53cv-4frm-9p27](https://github.com/advisories/GHSA-53cv-4frm-9p27)
et [GHSA-549f-4rpc-3rw9](https://github.com/advisories/GHSA-549f-4rpc-3rw9) ;
Cloud [GHSA-9w5v-hq8q-c6h7](https://github.com/advisories/GHSA-9w5v-hq8q-c6h7).
La revue du code ne relève pas d'usage direct de Jetty, ELRequestMatcher,
EscapedErrors ou de l'actuator/env modifiable ; l'applicabilité doit être
confirmée au niveau de toutes les dépendances et de l'environnement réel.
La migration PostgreSQL est testable indépendamment dans la CI avec une base
jetable dédiée, uniquement à 127.0.0.1 et sans aucune donnée réelle.
Aucune exécution distante du workflow local n'est encore observée.


### Routage du profil renforcé

Le serveur de découverte et Swagger ne sont pas publiés. Le Gateway reste
accessible depuis le portail (proxy /api) et doit résoudre le service crédit
sur le réseau commun `services`. L'override utilise explicitement le nom DNS
`credit-service` pour son enregistrement Eureka afin de ne pas publier
une adresse choisie depuis `credit-db` ou `mcp-plane`. Le bot et MCP
atteignent le crédit sur `mcp-plane`, sans accès SQL. Le test de routage
sur une pile jetable reste nécessaire. Les logs d'accès Nginx ne contiennent
ni URI, ni requête avec query string, ni adresse IP ; seulement méthode,
statut, volume et durée. Les logs d'erreur et les journaux applicatifs/du
proxy de production requièrent encore une politique de redaction et rétention.


## Pile QA distincte : procédure proposée (non lancée)

L'overlay optionnel `compose.qa.yml` ajoute des limites de RAM
indicatives (plafonds cumulés environ 5,5 Gio, hors Docker/WSL, stockage
et compilation) et force le token Telegram à vide.
Il est volontairement déconseillé de lancer en parallèle une deuxième
pile Java/Keycloak si la RAM ou l'espace disque disponible sont insuffisants.
Le nouveau projet utilise ses propres images construites et volumes nommés.

Créer localement `.env.qa` depuis le modèle de démonstration avec des
valeurs fictives distinctes, `EBANK_WEB_PORT=14200`,
`EBANK_FRONTEND_ORIGIN=http://localhost:14200`,
`EBANK_KEYCLOAK_PORT=28089`, `EBANK_KEYCLOAK_URL=http://localhost:28089`
et token Telegram vide. Vérifier que ces ports sont libres ; ne reprendre
aucun identifiant ni volume de la pile active.

```powershell
docker compose -p ebank-remediation-qa --env-file .env.qa -f docker-compose.yml -f compose.hardening.yml -f compose.qa.yml config --quiet
# Après autorisation et vérification des ressources seulement :
docker compose -p ebank-remediation-qa --env-file .env.qa -f docker-compose.yml -f compose.hardening.yml -f compose.qa.yml up --build -d --wait
docker compose -p ebank-remediation-qa --env-file .env.qa -f docker-compose.yml -f compose.hardening.yml -f compose.qa.yml ps
docker compose -p ebank-remediation-qa --env-file .env.qa -f docker-compose.yml -f compose.hardening.yml -f compose.qa.yml down
```

Le navigateur QA peut cibler `EBANK_QA_BASE=http://localhost:14200`
avec `EBANK_QA_DEMO=true`, les trois mots de passe fictifs de ce projet
uniquement et sans `EBANK_QA_INFRA=true` (ports directs volontairement
retirés). Le script historique Python `tests/stack_integration.py` ne doit
pas être lancé contre cette pile : ses URL de préparation sont codées en dur
pour les ports historiques et pourraient cibler la pile active. Adapter
les URLs/contrôles d'origine dans une étape revue avant tout test alternatif.
