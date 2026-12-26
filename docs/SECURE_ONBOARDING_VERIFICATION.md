# E-Bank — Rapport de vérification : activation numérique sécurisée

**Date :** 26 décembre 2026
**Décision : GO pour la revue du candidat local. NO-GO pour remplacer la pile officielle sans approbation distincte ni sauvegarde préalable.**

## Périmètre et sécurité du déploiement

- Dernier main contrôlé avant modifications : `e4b55a74e68ea236c82787325be70290bbf59a48`. La version officielle initiale contenait les mêmes fonctionnalités de consolidation (04d76c1 ; différence de documentation/captures uniquement).
- Branche locale : `feature/secure-customer-onboarding`, répertoire `D:\E-Bank-Secure-Onboarding-20261226`. Aucun push ni merge.
- Pile QA unique et jetable : `ebank-secure-onboarding-qa`, portail `http://localhost:14400`, issuer `http://localhost:28400/realms/ebank-realm`, six volumes dédiés et secrets fictifs distincts. Les 13 services de la recette ont démarré, 12 contrôles de santé sont passés, Kafka-init a terminé avec code 0. Le bot QA fonctionne sans token Telegram externe.
- À l'issue des tests, les 13 conteneurs officiels sont restés actifs (12 contrôles de santé configurés sains, bot Telegram actif), le portail **http://localhost:4200** répond HTTP 200, l'issuer **http://localhost:28090/realms/ebank-realm** est confirmé. La recette seule a été arrêtée et ses six volumes conservés. Aucun accès mutatif aux données, identités ou volumes officiels, aucune suppression de volume.

## Résultats automatisés sur le candidat

| Périmètre | Résultat | Preuve |
| --- | ---: | --- |
| Customer-Service | 16/16 | Maven clean verify hors ligne, configuration finale c36513f (tests Spring/H2, concurrence, validation, reprise, portée du token et client HTTP fictif) |
| Gateway | 3/3 | Maven clean verify hors ligne avec le routage dédié et délai borné |
| Angular | 32/32 | Suite de tests unitaires complète ; image de production Docker construite |
| UI de reprise | PASS | Vrai Angular + Keycloak QA ; deux POST 503 interceptés localement : génération masquée, affichage unique, récapitulatif sans secret, UUID/mot de passe identiques au retry, aucun stockage navigateur, abandon explicite. Aucun enregistrement serveur créé par ce test. |
| Bootstrap Keycloak 26.8.2 | PASS | Exécution réelle puis nouvelle exécution idempotente ; contrôle des rôles composites, marqueur admin-only, groupe CLIENT, audience Admin API, acteur/ressource/scopes/polarité FGAP |
| Dénis hors groupe | PASS | `tests/keycloak_onboarding_permissions.py` : lecture, modification, rattachement et suppression de l'identité fictive hors groupe tous refusés HTTP 403 ; identité intacte |
| Autres contrôles FGAP | PASS | Instance de preuve isolée : utilisateur non géré (Amal/gestionnaire) inaccessible/non modifiable, réinitialisation de mot de passe refusée ; attribution CLIENT/ADMIN/CONSEILLER directe refusée ; attribution realm-admin, modification du realm/groupe et création hors groupe refusées. Voir `keycloak/ONBOARDING_BOOTSTRAP.md`. |
| Recette intégrée réelle | 14/14 PASS | `tests/onboarding-e2e.cjs`, deuxième exécution, sortie 0 |

### Recette navigateur / API (vrai système, uniquement données fictives)

| Contrôle | Résultat |
| --- | --- |
| Préflight projet, ports, images et volumes | PASS |
| Token de service sans audience métier | PASS : API d'E-Bank refuse le token |
| Inscription complète depuis le vrai tableau de bord gestionnaire | PASS : HTTP 201, fiche et identité activée |
| Doublons/reprise, champs rôle injectés, identités existantes, requêtes non ADMIN | PASS : répétition idempotente, conflits 409, validation 400, accès 401/403 |
| Création réelle du compte bancaire depuis Angular | PASS |
| Première connexion Keycloak et changement obligatoire du mot de passe | PASS : interface UPDATE_PASSWORD réelle, nouveau JWT CLIENT, sans rôle ADMIN/CONSEILLER |
| Propriété du compte et isolation des autres clients | PASS : identité liée à la fiche exacte, accès croisés 404 |
| Crédit Angular du nouveau client, acceptation conseiller, notification Kafka | PASS : crédit fictif 1 830,50 MAD / 12 mois, accepté, notification du propriétaire visible dans Angular |
| Association Telegram sécurisée en deux étapes | PASS : identifiant Telegram fictif, vérification de l'échange interne réel avec le service crédit ; pas de connexion au réseau Telegram |
| Dépôt réel par MCP du nouveau client lié | PASS : crédit fictif Telegram via grant et serveur MCP réel, rejeu même référence, accès croisé refusé |
| Activation d'une fiche bancaire préexistante et non liée | PASS : HTTP 201, aucune seconde fiche bancaire |
| Panne Keycloak et reprise | PASS : arrêt réel du Keycloak QA, échec borné, redémarrage, même opération rejouée et activée sans doublon |
| Persistance | PASS : redémarrage de Keycloak, Customer-Service et Ebank-Service ; empreinte canonique des états d'activation inchangée ; reconnexion avec nouveau mot de passe, fiche/compte, deux crédits, notification et association Telegram retrouvés |
| Identités historiques et journaux | PASS : Amal/Samir QA restent associées à leurs fiches initiales ; aucune des valeurs de mots de passe temporaires/changé ou du secret du compte de service recherchées ne se trouve dans les journaux QA contrôlés |
| Design | PASS : mode clair/sombre, vue mobile 390 px sans débordement horizontal |

Le premier essai réel du candidat v1 a renvoyé HTTP 503 après création d'une identité **désactivée** ; aucun accès bancaire numérique non lié n'a été activé. L'identité de cet essai et la réservation en échec restent dans le laboratoire, comme l'illustre la capture du répertoire. La cause probable était le budget cumulé de quatre secondes sous charge locale (la v1 ne journalisait pas l'étape d'échec précise). Correction : deux phases IdP bornées à 15 s, routage POST dédié avec délai Gateway 45 s (global 10 s inchangé), diagnostics sans données sensibles. La deuxième exécution complète a passé tous les contrôles, y compris une panne Keycloak provoquée et la reprise de la même opération avec le secret initial. Voir la sortie agrégée `screenshots/secure-onboarding-qa-20261226/QA_RUN2_RESULTS.txt`.

## Provenance des images utilisées en QA

| Composant | Image exacte |
| --- | --- |
| Customer-Service v2 | `ebank-customer-onboarding-review:20261226-v2` ; ID sha256:0cc31b484cf225976e3dcd8f69a3012eef0f8da3bf8fd8f6e6216fe91c93ffca |
| JAR Customer-Service | SHA-256 `72fd4aeca9f868df5045a350a84f24d158e94a6636e0a20350baadace2834985` ; source c36513f54e726533c11a3862ea47b67669aa6f99 ; contenu vérifié dans l'image |
| Gateway | `ebank-gateway-onboarding-review:20261226` ; ID sha256:56604a533d0e4a2241109388fc02212b2b17e9c4311e8a8fd167e645896c647e |
| JAR Gateway | SHA-256 `639387219f48f88557f92bff9ade359c3ab3b1bcdb1fd500be3d4f75d29d46a8` ; YAML embarqué conforme à la source ; contenu vérifié dans l'image |
| Angular | `ebank-angular:secure-onboarding-review-20261226` ; ID sha256:24eeaf54c0cad06157aca9b909f5092caf169013401dc21c2b4bb499aed530c0 ; build Docker de production passé |
| Autres services | Images source-built de la version académique déjà validée, réutilisées sans modifications |

Les nouveaux composants Java ont été compilés, testés et empaquetés depuis leurs sources exactes avec JDK 21.0.9 et Maven 3.9.16 hors ligne. Les images de recette ont été assemblées depuis ces JAR vérifiés, sur le JRE épinglé du Dockerfile (`sha256:c49679030e6d840bd2ec87f6f0fe4bef44f788db4b80128c2b09f71563aa1a7f`), UID/GID 10001, point d'entrée existant et build runtime sans réseau. Les tentatives de build multi-stage propre Customer-Service ont été interrompues pendant le téléchargement lent des bases : **ne pas les déclarer réussies**. Les Dockerfiles complets n'ont pas été modifiés.

## Fichiers et preuves

- Customer-Service : contrôleur ADMIN, état durable de provisionnement, client Keycloak dédié, validation, verrouillage et tests.
- Frontend : formulaire gestionnaire et états, validation/securité du secret, reprise, tests.
- Gateway : deux POST avec budget spécifique, aucun changement du timeout général.
- Keycloak : bootstrap opérateur et test négatif isolé ; paramètres privés via modèles d'environnement.
- `compose.onboarding.qa.yml`, `tests/onboarding-e2e.cjs`, `ebank-angular/qa/onboarding-ui.cjs`.
- [Guide sécurisé](SECURE_CUSTOMER_ONBOARDING.md), [bootstrap](../keycloak/ONBOARDING_BOOTSTRAP.md).
- [Captures réelles QA](../screenshots/secure-onboarding-qa-20261226/SHA256SUMS.txt) : neuf captures vérifiées visuellement, exclusivement données fictives. Les captures transitoires de chargement sont exclues.

## Décisions restantes

Le candidat est prêt pour votre revue. L'application officielle et son historique n'ont pas été modifiés. Aucun push, merge, changement de port ni déploiement définitif. Pour un cutover officiel séparément approuvé : rafraîchir/vérifier les sauvegardes, tester l'ajout de table sur une copie des données existantes, préparer le client de service dans le realm officiel via le bootstrap contrôlé, conserver l'issuer 28090, construire/valider les images de publication si nécessaire, prévoir le retour arrière. Le test QA ne prétend pas avoir déjà migré la base officielle ni fait un nouveau dépôt via le réseau Telegram réel. La production bancaire publique reste NO-GO (TLS, délivrance sécurisée des secrets, politiques/rotation, supervision, haute disponibilité et revue complète des images à traiter).