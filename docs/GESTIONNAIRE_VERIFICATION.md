# E-Bank — révision gestionnaire et cohérence du déploiement

## Périmètre et état initial

- Révision locale de référence : d825e13. Comparaison GitHub effectuée le 26/12 : main contient le commit de fusion supplémentaire, sans différence de fichiers.
- Branche isolée : feature/gestionnaire-auth-improvements. Les deux déploiements existants sont conservés.
- La pile historique sur 4200 ne contient ni Kafka ni service Notifications ; la pile finale sur 14300 contient 13 services en exécution plus le conteneur d'initialisation Kafka terminé avec succès.
- Reproduction avant modification : ADMIN (gestionnaire) pouvait s'authentifier, mais l'accueil le redirigeait vers /acces-refuse. Le shell affichait Espace client pour tout rôle non CONSEILLER. Le lien de retour menait à /connexion sans fermer la session. Cette erreur d'interface n'était pas un contournement des permissions.
- Vérification préalable du service notifications final : Amal, HTTP 200 et 9 notifications visibles ; Samir, HTTP 200 et 0 notification. Ne pas confondre les deux bases.

## Corrections

| Lot | Fichiers | Résultat |
| --- | --- | --- |
| Navigation et authentification | auth.ts, shell.ts, main.ts | Routes distinctes, priorité ADMIN > CONSEILLER > CLIENT, refus neutre, garde d'accès à la connexion, invalidation du cache de navigation |
| Gestionnaire | admin.ts, admin.html, admin.css, admin-model.ts, api.ts | API réelles, indicateurs, répertoire, tri/recherche/pagination, fiche et comptes, création validée et confirmée |
| Tests et configuration | qa/role-routing.cjs, qa/gestionnaire-browser.cjs, qa/admin-model.test.mjs, qa/session-expiry.test.mjs, qa/browser.cjs, tests/kafka-recovery.cjs, tests/stack_integration.py | Tests de rôle et d'administration; origines locales explicites |

Les valeurs financières sont calculées à partir de données autorisées. La création bancaire ne crée pas d'identité Keycloak. Les schémas, propriétaires, inscriptions Telegram et protections serveur ne sont pas modifiés dans cette branche.

## Vérification de la révision

| Vérification | État |
| --- | --- |
| Tests Angular unité (modèles/notifications/session/date/idempotence) | PASS 27/27, 26/12 |
| TypeScript | PASS, 26/12 |
| Docker build Angular multi-stage | PASS, source compilée Node 22.24.0 ; image sha256:5608516db5bd3b67818624994ac6577182c57cd33f51a5b9aa5cd9d9c2e62f20 |
| Pile QA distincte | PASS : 13 services sains, init Kafka code 0, port web 15300, issuer 29090 |
| Parcours réel navigateur 4 comptes | PASS : 21 contrôles login PKCE, routes, rafraîchissement, accès refusés, retour, déconnexion/back, thème/mobile |
| Administration réelle | PASS : 5 scénarios, notamment création client et compte épargne, accès inter-rôle refusés et affichage mobile |
| Régression Angular client/conseiller | PASS : 4 scénarios (soumission double, récapitulatif, isolation, statistiques/filtres, décisions) |
| Persistance H2 gestionnaire | PASS du 26/12 après nouvelle vérification bloquante : 3 fiches, 5 comptes, SHA-256 canonique identique avant/après redémarrage des deux services : `6f4e71d8aa37679040acf58febe5bb47e6b2fda14894fba8db718073b6eec274`. Aucun incident transitoire. Script `ebank-angular/qa/admin-persistence.cjs`. Premier essai immédiat non concluant, corrigé par comparaison canonique et attente bornée de la registration Eureka. |
| Kafka, outbox et notification réelle | PASS : 7 scénarios (arrêts/reprises, replay exact, lag zéro, persistance après redémarrage) |
| Tests JVM et Python | PASS 34 Java (2 tests PostgreSQL opt-in ignorés explicitement), 9 Python en conteneur hors réseau |
| Telegram réel après consolidation | PASS : association sécurisée confirmée par la propriétaire, 1 vraie demande fictive 3 478,21 MAD/11 mois, 1 événement CREDIT_CREATED publié, visible client/conseiller, isolation 404 de Samir |
| Répétition migration | PASS sur copies isolées restaurées : 3 crédits anciens + 10 finaux = 13 projetés, 9 notifications conservées ; transaction annulée, cible encore 10 |
| Migration et bascule officielle sur 4200 | PASS après approbation : 13 crédits et 9 notifications retrouvés par API sécurisée après redémarrage complet, 13 services sains, issuer 28090 inchangé |

Les tests unitaires de session sont des tests avec adaptateur Keycloak simulé : les résultats ne constituent pas à eux seuls une preuve de session réelle. Les tests Python bot utilisent des données fictives et un bot API simulé, non un envoi Telegram externe. Les tests live doivent être exécutés séparément avec un environnement QA jetable et une configuration privée.

## Consolidation

L'audit a identifié 3 crédits historiques distincts et une association Telegram active dans l'ancienne pile. La pile finale contient 10 crédits (dont 9 décidés) et 9 notifications au moment de l'inspection. Les propriétaires cryptographiques sont différents car les émetteurs Keycloak diffèrent. Le contrôle des jetons réels a vérifié que les sujets Keycloak et les IDs des clients coïncident pour les identités fictives ; le plan doit conserver cette preuve et l'émetteur final, les références, les décisions et les historiques. La sélection de la préparation du plan de migration n'autorise pas à l'appliquer. Aucun volume ne doit être effacé ni réinitialisé. Voir la documentation de consolidation séparée.

## Limites

Pagination du répertoire côté client (API de liste existante). Aucun provisionnement d'identités, aucune opération de suppression de dossiers/comptes. Démonstration académique uniquement ; ne pas exposer les secrets, les sauvegardes ou les données de test réelles au dépôt public. Les résultats du 25/12 restent archivés, et ne sont pas réattribués à cette révision. Le GO académique historique et NO-GO production restent distincts du verdict de la nouvelle branche.

## Preuves de conservation

La pile de test temporaire a été arrêtée sans supprimer les six volumes ou les conteneurs. Captures réelles du nouveau tableau de bord en mode clair/sombre/mobile, des parcours clients et conseillers et du test Kafka conservées dans le dossier privé D:\E-Bank-Gestionnaire-Test-Private-20261226. Les images contiennent uniquement des profils fictifs. Les sauvegardes privées des deux piles existantes ont été contrôlées par SHA-256 et inventaire d'archives. Restauration des dumps PostgreSQL testée sur une instance hors réseau. Les archives de volumes H2/Keycloak/Kafka ont été vérifiées par inventaire et hash, sans prétendre qu'une restauration exhaustive de chaque volume a été testée.

La preuve vidéo et les tests Telegram réels du 25 décembre restent historiques. Le nouveau test utilise le même backend et un bot désactivé dans la pile jetable ; le vrai parcours externe Telegram a ensuite été vérifié lors de la réassociation sécurisée et de la soumission fictive sur le portail officiel.

Après approbation du 26 décembre : consolidation effectuée, ancien projet arrêté et sauvegardé ; 21 contrôles rôle rejoués sur le portail officiel 4200 avec succès. Les APIs d'Amal ont retourné 13 crédits et 9 notifications, celles de Samir 0/0. La propriétaire a confirmé l'association par code à usage unique. Le vrai bot a enregistré une seule demande fictive de 3 478,21 MAD sur 11 mois (PENDING), vérifiée en base, outbox publiée et historique client/conseiller. Le total final est 14 crédits, dont les 13 antérieurs préservés, et 9 notifications inchangées. Aucune décision supplémentaire.

**Verdict du 26/12 après bascule : GO académique local et revue propriétaire ; NO-GO production.** Les conditions techniques de consolidation sont satisfaites. Le dépôt public reste inchangé jusqu'à décision de la propriétaire.
