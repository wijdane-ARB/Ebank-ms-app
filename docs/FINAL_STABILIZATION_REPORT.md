
> **Actualisation 27/12/2026 19:59 UTC :** la recette Telegram externe et le scénario professeur exact ont réussi après la clôture initiale. Voir [le complément officiel de recette](FINAL_TELEGRAM_LIVE_ADDENDUM.md). Les mentions NON EXÉCUTÉ dans ce rapport décrivent uniquement l'état antérieur à cette nouvelle session.

# E-Bank — rapport de stabilisation finale

**Périmètre : candidat local `feature/spring-ai-banking-agent`, code applicatif figé à `92847ecf`, recette du 27 décembre 2026.** Le déploiement officiel reste distinct (13 services, Angular 4200, Keycloak 28090). Le projet temporaire de recette Spring AI emploie 14 services permanents, ports loopback 14500/28500 et volumes propres. Aucun push, fusion, remplacement officiel ni fournisseur externe. Ce rapport distingue les résultats effectivement exécutés du plan restant : ni une preuve de compilation, ni une simulation, ni un résultat d'une version antérieure ne valent recette Telegram externe ou validation intégrale des images actuelles.

## 1. Versions et provenance

| Élément | Identité / résultat |
|---|---|
| Code applicatif reproduit depuis checkout propre | `92847ecf` |
| Agent : image Docker fraîchement construite | `sha256:e6c4c559c7d9d9ddb158dd4a0fc4bfd75911d555d04a1910f77ee677d758e61e` |
| Agent : image reconstruite depuis l'archive source | `sha256:dd89c1603b9e1af343e6c4316b98dfc74f58fa4c0d7bcc4c888a1a5008c8caac` |
| Empreinte SHA-256 JAR Agent, identique dans ces deux images | `bb67d81164d1f240ee4986a58985d33a6ab5529600d9edd33a7e6b6d8d651a59` |
| Telegram Bot, image inchangée depuis le correctif d'association | `sha256:9634a694d6958971c8b9ff7d1caeca532e43a31bc41b5f359f7e03665b79b2b4` |
| MCP, image inchangée depuis le correctif d'association | `sha256:6d7c0543c2a9fe0df3dd51e07ec8c6766aa5b2c4cf388a233cb7e99b272ce2bc` |

Les identifiants d'image différents pour l'Agent ne constituent pas un échec de reproductibilité : le JAR vérifié a exactement la même empreinte. Aucun secret, identifiant de compte ou ligne bancaire privée n'est joint à ce rapport.

## 2. Tests exécutés sur le code figé

| Suite | Réussis |
|---|---:|
| Java Agent (Spring AI) | 44 |
| Java autres modules, dont deux tests PostgreSQL opt-in exécutés séparément | 52 |
| Angular | 48 |
| Python Telegram Bot | 26 |
| Python MCP | 16 |
| **Total** | **186** |

**PASS : 186 tests effectivement exécutés, réussis.** Les tests de contrat, sécurité et application sur fixtures ne sont pas présentés comme des conversations externes ou des mesures de production.

- Contrôles CI fictifs exécutés localement : PASS. Aucun état CI distant nouveau affirmé pour cette branche non poussée.
- Audit local des noms de fichiers et motifs de secrets : zéro fichier privé ou généré de build relevé dans l'archive source ; un motif explicitement fictif de jeton dans la CI, pas de credential réel identifié par ce contrôle. Un scan par motifs n'est pas une garantie exhaustive de confidentialité ni un scan CVE.
- Vérification des liens documentaires locaux : 54/54 PASS.
- Les 25 contrôles réels de routage/accès par rôle sont PASS après correction d'une navigation périmée du scénario de test. La première erreur concernait la fixture de navigation (pas une régression applicative). Les preuves présentent les deux observations, sans effacer le premier échec.

## 3. Contrôles intégrés sur le code applicatif figé

### Assistant Angular et parcours bancaire classique

**Assistant navigateur : EXIT 0, trois rôles.** Solde réel par Spring AI/Qwen/MCP : 90,825 s à froid. Question « Comment fonctionne une demande de crédit ? » : 204 ms ; suivi « Et ensuite ? » : 154 ms, sans brouillon, écriture ni appel modèle. Préparation exacte en deux tours, annulation et rejeu après annulation, confirmation distincte et unique, contrôle de propriétaire, refus inter-rôles, déconnexion/effacement de session : PASS. Comptes, historique, référence précise et notifications ont été comparés aux APIs autorisées (lectures 22–61 s). Agrégats conseiller : 58,818 s ; gestionnaire : 49,485 s. Les temps CPU sont variables, pas une garantie de latence de production.

**Legacy navigateur : EXIT 0 au terme de la reprise.** Premier passage : PKCE, comptes, récapitulatifs sans envoi puis exactement deux demandes Angular réelles fictives (12 750,50 MAD/24 mois et 8 400 MAD/12 mois). Échec ensuite sur une attente du bouton de création de lien alors qu'Amal était déjà associée ; première reprise échouée sur l'apostrophe typographique d'un sélecteur. Ces deux erreurs de script ne sont pas des échecs applicatifs. Deuxième reprise PASS : historique propriétaire et association LINKED préservée, refus d'accès à conseiller pour CLIENT, logout, isolation Samir/mobile, statistiques/filtrage conseiller, acceptation et refus effectifs avec motifs. Aucune soumission des deux crédits répétée par les reprises ; la preuve de leur création demeure celle du premier passage.

### Telegram : contrôles internes, distincts du réseau externe

Un seul bot bancaire, deux modes (classique et IA), même association autoritative, même MCP/service Crédit, base, outbox et notifications. Bot dédié QA temporaire et distinct de l'officiel. Incident précédent corrigé dans `9fb92f8` ([preuves association](evidence/telegram-association-correction-20261227.md)). Les deux associations persistées, handlers privés et sécurité sont vérifiés ; mauvaise clé machine HTTP 401 et identité non liée HTTP 403. Aucune révocation/réassociation pour dépanner.

**Intégration Telegram interne fictive : EXIT 0.** Vrais services Spring AI/MCP/bancaires sollicités par des mises à jour Telegram synthétiques et identité de recette : préparation de 18 mois, saisie « oui » sans écriture, annulation, exactement une confirmation propriétaire canal TELEGRAM avec rejeu sans duplication, consultation du statut par les modes classique et IA, création d'un seul événement outbox publié. Ce test ne transmet ni ne reçoit de messages du réseau Telegram réel. Le préflight et l'association technique ne valent pas participation de l'utilisateur : la session réseau externe est toujours **en attente**.

### Onboarding sécurisé

**EXIT 0, recette complète sur images candidates.** Création de la fiche et de l'identité Keycloak, rôle CLIENT limité et changement obligatoire de mot de passe initial, compte propre, activation d'existant sans duplication, crédit et décision, notification propriétaire, isolation, refus et reprise idempotente. Panne réelle de l'IdP, récupération et persistance H2 après redémarrage vérifiées. Les identités existantes ont été préservées ; aucun secret trouvé dans les journaux QA examinés. Cela ne constitue pas un audit exhaustif de sécurité.

### Kafka, notifications et persistance PostgreSQL

Recette **AI → crédit ANGULAR** sur le code figé, avec conservation de la même référence et des données entre les reprises :

| Passage | Résultats observés |
|---|---|
| Exécution initiale | Véritable préparation/confirmation IA, rejeu de confirmation = un crédit. Broker arrêté : crédit commis et outbox durable en attente ; reprise broker : création publiée avec référence comme clé. Arrêt du script avant décision sur readiness du recorder (shell non encore authentifié après reload) ; consommateur restauré. |
| Reprise 1 | PASS : reprise de l'exact crédit PENDING ; consommateur arrêté, décision conseiller durable et zéro notification ; reprise, une notification propriétaire, Samir isolé. Échec transitoire HTTP 503 lors de la lecture de notification après rejeu. |
| Reprise 2 | PASS : preuve de l'événement de décision déjà rejoué, occurrences byte-identiques, lag 0, exactement une notification PostgreSQL/API/UI. Aucune seconde émission Kafka. Échec de lecture transitoire HTTP 500 après redémarrage de base. |
| Reprise 3 - **EXIT 0** | Récupération par lectures bornées : respectivement 9 et 15 réponses HTTP 500 transitoires après les redémarrages puis réussite. Empreintes canoniques notification/PostgreSQL et crédit/PostgreSQL inchangées, statut accepté et notification unique conservés. Aucun crédit ni rejeu supplémentaire. |

Les anomalies de readiness ont été exposées, non effacées ; le correctif `0d4bd93` est **test uniquement** (bornage et compteurs des transitoires 5xx en lecture seule), pas une modification des services. Les deux outbox et la notification réelle ont été vérifiées. **Cette recette prouve l'arrêt/reprise et le rejeu pour le crédit ANGULAR. Elle ne prouve pas encore l'exigence exacte de décision d'un crédit TELEGRAM pendant l'arrêt du consommateur.**

### Pannes IA/MCP

**Suite finale des dépendances : EXIT 0 (All) après retest.** Première tentative de panne MCP interrompue sur un HTTP 503 bancaire avant le test, après redémarrage de Credit Service : aucun PASS revendiqué pour cette tentative. Correctif de readiness authentifiée et bornée, uniquement dans le harness `3c2697f`, puis exécution complète :

- MCP réellement indisponible en QA : `UNAVAILABLE`, 28,103 s, aucune donnée/brouillon inventé ; opérations bancaires ordinaires disponibles.
- Endpoint Ollama rendu inaccessible uniquement pour l'agent QA : `OFFLINE`, 2,872 s ; opérations bancaires ordinaires disponibles. Le modèle hôte partagé n'a pas été arrêté.
- Secours classique Telegram **interne fictif** sous fournisseur inaccessible : `/status`, `/cancel`, ancien callback sans écriture ; consentement classique explicite, confirmation/rejeu = un seul crédit propriétaire TELEGRAM, une seule création outbox publiée. Vrais backend/MCP, transport externe Telegram **non exercé**.
- Dépendances QA affectées rétablies, aucune modification de l'Ollama partagé. Retest contextualisé final notification-focused : EXIT 0, session fraîche non vide 27,026 s, référence explicite exacte 42,755 s, lecture des notifications après cette référence 8,078 s, données persistées propriétaires exactes et aucune écriture. L'état final des deux environnements est consigné ci-dessous.

La précédente recette sur une autre image est documentée séparément dans [SPRING_AI_VERIFICATION.md](SPRING_AI_VERIFICATION.md).

### Provenance des harnesses (aucun changement du code bancaire)

| Commit test/documentation | Objet |
|---|---|
| `9d14b4a`, `aa3440d`, `65a55e3`, `5c3e723` | CI/surcouches QA, bot unifié, captures académiques, navigation trois rôles |
| `3224642`, `2eb9656`, `83f56d7` | Vérification Telegram externe préparée, secours classique, tests Telegram internes |
| `f2ea287`, `a3cc481` | Reprise legacy avec association existante, sélecteur localisé |
| `212c729` | Reprise Kafka et readiness du recorder |
| `fb71ef8` | Procédure gardée : exact crédit TELEGRAM pendant arrêt consommateur + rejeu ; reprise sûre preuve Kafka existante. **Scénario TELEGRAM externe non exécuté.** |
| `0d4bd93` | Readiness 5xx bornée et mesurée, test uniquement |
| `3c2697f` | Readiness bancaire authentifiée avant panne de dépendance, test uniquement ; retest All EXIT 0 |

## 4. Matrice des exigences académiques

Référence : [énoncé officiel trois pages du Pr. Mohamed Youssfi](https://classroom.google.com/c/ODg2Mjg0NzYwODI4/a/OTAyODI4NjIyMjU1/details) et extension Spring AI convenue. Les observations historiques ne se substituent pas aux preuves du candidat.

| Exigence | Résultat sur le code figé |
|---|---|
| Microservices, Eureka, Gateway, OpenFeign, Keycloak PKCE, trois rôles | PASS tests et contrôles intégrés réels ; projet QA isolé |
| Angular crédit, récapitulatif, confirmation explicite, suivi et isolation | PASS deux crédits legacy + assistant ; annulation et rejeu unique vérifiés |
| Conseiller : accepter/refuser, motif, indicateurs, période | PASS décisions réelles et statistiques/filtre, propriétaire informé |
| Gestionnaire : onboarding Keycloak, compte, mot de passe temporaire, isolation | PASS recette complète avec panne IdP et H2 persistant |
| Spring AI/Ollama/MCP, lecture, préparation, confirmation explicite | PASS navigateur trois rôles, lecture réelle et processus informatif sans brouillon |
| REST/OpenAPI, documentation et collection Postman | Contrats et routes contrôlés, collection QA sans secrets ; aucun endpoint privé exposé publiquement |
| Kafka outbox et notification idempotente, arrêt/reprise/rejeu | PASS **crédit ANGULAR confirmé par IA** avec preuve durable et une seule notification ; deux PostgreSQL persistants |
| Telegram : association, modes classique et IA, même propriétaire | PASS backend/interne fictif ; réseau du bot réel encore non constaté dans cette recette |
| Scénario exact professeur : même client fictif Angular **et Telegram/MCP**, décision de la demande TELEGRAM pendant arrêt du consommateur, indicateurs/statut actualisés, reprise et rejeu exact sans duplication | **BLOQUÉ par l'absence de confirmation externe utilisateur.** Harness `fb71ef8` préparé, non exécuté pour ce scénario. N'utiliser que la demande Telegram QA externe déjà confirmée et PENDING, 2 678,53 MAD/30 mois (ACCEPTED) ou 3 791,62 MAD/6 mois (REJECTED). Aucune fabrication de demande ou message, aucune décision terminale rejouée comme preuve d'arrêt. |
| Résilience finale IA/MCP et secours bancaire | PASS All EXIT 0 après readiness ; 28,103 s MCP / 2,872 s Ollama ; secours classique interne confirmé/rejoué une fois, aucun réseau Telegram externe |
| Construction Docker source/archive et livrables de démonstration | JAR reproduit à l'identique, tests et captures réels ; démonstration écran QA silencieuse et ZIP de revue, explicitement sans conversation Telegram externe |

### Livrables et source des exigences

L'énoncé PDF final demande le dépôt du projet (code source/GitHub, configuration de lancement, README et architecture explicite) et les démonstrations fonctionnelles décrites. Les supports de cours de septembre mentionnent aussi Spring AI ; son périmètre a été intégré à la recette convenue, il ne doit pas être présenté comme universellement facultatif. La vidéo réelle silencieuse et le ZIP de preuves/sources sont des livrables supplémentaires demandés par Wijdane, distincts du dépôt PDF. Aucun URL public cloud n'a été obtenu ni déployé ; le candidat reste local (14500/28500) et l'officiel intact (4200/28090).

**Discord et OpenAI externe désactivés.** Aucun résultat externe de ces fournisseurs n'est revendiqué. Les temps CPU réels demeurent une limite d'usage et de débit.

### Actions manuelles restantes (bot QA déjà associé)

Ne pas relier de nouveau l'utilisateur. En conversation privée avec le bot QA dédié :

1. `/status`, puis « Comment fonctionne une demande de crédit ? » et « Et ensuite ? » ; aucun brouillon ni ajout métier.
2. Préparer 1 586,41 MAD / 18 mois, saisir « oui » (aucune écriture), puis **Annuler** ; compte de demandes inchangé.
3. Préparer 2 678,53 MAD / 30 mois ; compléter la durée si demandée, vérifier le récapitulatif, confirmer explicitement une fois, tester le rejeu du même bouton s'il reste disponible et consulter `/status`. Une seule demande TELEGRAM PENDING.
4. En mode classique, `/credit`, 3 791,62 MAD puis 6 mois ; vérifier le récapitulatif et confirmer explicitement une fois. Ne pas répéter si le résultat est incertain : consulter d'abord l'historique.
5. Pour chacune des demandes réellement confirmées et encore PENDING, le lanceur gardé `--ai-telegram-events` traite 2 678,53/30 ACCEPTED et 3 791,62/6 REJECTED : consommateur QA arrêté avant décision réelle conseiller, indicateurs et statut client mis à jour, événement durable, reprise, rejeu exact, une seule notification. Procédure et garde explicite dans [TELEGRAM_AI_LIVE_QA.md](TELEGRAM_AI_LIVE_QA.md). **Aucun de ces gestes réseau utilisateur n'est déclaré effectué dans cette recette.**

## 5. Décision et limites

- **GO pour revue locale des fonctions web/bancaires réellement validées.** Source, tests, assistant Angular, legacy, onboarding, Kafka ANGULAR/reprise/rejeu, persistance et pannes IA/MCP/ secours classique interne passent avec les transitoires consignés.
- **NO-GO pour déclarer la recette académique intégrale achevée ou la vidéo Telegram externe complète.** Attendre l'action réelle de l'utilisateur dans le bot QA privé puis exécuter le scénario professeur exact sur la demande TELEGRAM PENDING (pas un substitut de fixture). Le retest contextuel et la restauration finale sont PASS. Ne répéter ni confirmation de crédit, ni rejeu Kafka déjà prouvé.
- Association existante préservée, un poller par token ; aucune révocation/recréation pour dépanner. Aucune migration/push/fusion/remplacement de l'officiel sans autorisation et sauvegardes/restauration vérifiées.
- **NO-GO production bancaire publique**, données fictives seulement : TLS, gouvernance des secrets, charge/latence CPU, Kafka mono-broker et conformité industrielle restent des limites. Les lectures après redémarrage peuvent renvoyer des 5xx transitoires ; ne pas en déduire le succès financier d'une opération incertaine. Vérifier les historiques avant tout nouvel envoi.

Documents complémentaires : [recette Spring AI](SPRING_AI_VERIFICATION.md), [architecture](SPRING_AI_ARCHITECTURE_AUDIT.md), [guide QA](SPRING_AI_QA_GUIDE.md), [Telegram externe](TELEGRAM_AI_LIVE_QA.md), [revue académique](ACADEMIC_RELEASE_REVIEW.md), [preuve de correction association](evidence/telegram-association-correction-20261227.md).


## 6. Clôture et preuve d'intégrité

À 18:33:37 UTC le 27 décembre, avant arrêt de la pile QA : inventaire exact de 14 services permanents, sondes configurées saines, Kafka-init exit 0, image Agent finale e6c4c559…; les deux liaisons QA préexistantes sont inchangées malgré les nouvelles fixtures d'onboarding. Après arrêt ciblé de QA : 0 service QA actif, 6/6 volumes conservés, 20/20 conteneurs tiers remis en état running, les 3 Airflow pausés restent pausés. L'officiel comporte 13 services, HTTP 200 sur localhost:4200; empreintes privées agrégées de ses associations, crédits et notifications inchangées. Aucun secret ou identifiant réel n'est publié. Aucun push, merge ou remplacement officiel.

Preuves agrégées : [séquence finale de régression](evidence/final-stabilization-92847ec.txt), [inventaire et restauration](evidence/final-runtime-92847ec.json). La preuve historique réseau Telegram classique du 25 décembre demeure dans [la revue académique](ACADEMIC_RELEASE_REVIEW.md), séparée du candidat 92847ecf. Le protocole final du professeur sur une demande Telegram externe confirmée par l'utilisateur n'a pas été exécuté. Le montage écran de revue est réel, sans voix/sous-titres, mais ne contient pas de conversation externe Telegram.

## 7. Archive de revue et démonstration

La vidéo de revue **Ebank_Stabilization_QA_Demo_Silent.mp4** contient 29 séquences réellement capturées sur l'interface QA (3 min 04,4 s, H.264 1440x950, 15 images/s, 2 766 images décodées intégralement, aucun son ni sous-titre). Les attentes longues sont raccourcies uniquement sur les fenêtres inspectées; aucune image synthétique ni scène du bot Telegram externe. SHA-256 vidéo : e96e3685021808021c7b5556682a56db5bd826ea16eecdbb0b67ebe1e0991c3f. Le ZIP associe la vidéo, son manifeste de provenance, 41 captures contrôlées, le code source, la configuration, le README, l'architecture, les tests et leurs preuves agrégées. Les résultats d'intégration interne Telegram figurent dans les preuves, pas sous forme de fausse conversation vidéo. La remise académique n'a pas été faite et la migration officielle n'est pas autorisée.
