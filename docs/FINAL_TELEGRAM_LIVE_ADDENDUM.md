# E-Bank — Complément de recette Telegram réelle, 27 décembre 2026

Ce complément actualise les statuts historiques du rapport de stabilisation établi avant la session utilisateur du soir. Aucun code applicatif ni image n'a changé. Source applicative `92847ecfef7d52f8a40c0e04b061bd1a2b38d139`, revue exécutée `c58ed5ee372bf9c7cee15d0b17436a6f24269513`, image agent `sha256:e6c4c559c7d9d9ddb158dd4a0fc4bfd75911d555d04a1910f77ee677d758e61e`.

## Preuves réseau externes et concordance

- Captures originales fournies par l'utilisatrice à 19:56 UTC : conversation privée du bot QA montrant le mode classique (50 000 MAD / 3 mois), puis la phrase « Je souhaite demander un crédit de 2678,53 MAD sur deux ans et demi. », récapitulatif 30 mois, confirmation et référence. La seconde capture Angular montre la même référence, le canal Telegram et le statut en attente, ainsi que la demande Angular de 19 000 MAD / 3 mois. Les captures d'origine restent dans le chat ; elles ne sont pas incorporées à ce dossier faute de transfert local disponible. Elles ne représentent pas une vidéo.
- Requêtes PostgreSQL de contrôle, agrégées : TELEGRAM 600/1 PENDING unique ; TELEGRAM 50 000/3 PENDING unique ; ANGULAR 19 000/3 PENDING unique ; TELEGRAM IA 2678,53/30 ACCEPTED unique. Le couple Angular/Telegram IA appartient au même propriétaire fictif (1 propriétaire distinct), sans divulgation d'identité.
- Exécution réelle du lanceur `tests/kafka-recovery.cjs --ai-telegram-events 2678.53 30 ACCEPTED`, confirmation externe attestée par les captures et par l'historique. Aucun crédit créé par le lanceur. Code de sortie 0.

| Scénario | Résultat |
|---|---|
| Modes classique et naturel dans le même bot QA connecté | PASS — demandes externes confirmées par l'utilisatrice et persistées |
| Interprétation deux ans et demi | PASS — 30 mois, montant exact |
| Historique client Angular et PostgreSQL, même client | PASS — unicité et isolation de Samir |
| Arrêt du consommateur avant décision du conseiller | PASS — statut accepté et indicateurs actualisés, zéro notification avant reprise |
| Kafka, reprise du consommateur et notification | PASS — événement durable clé/référence, deux événements outbox distincts publiés, une notification après reprise |
| Rejeu strictement identique | PASS — lag 0, toujours exactement une notification dans PostgreSQL/API/interface |
| Vérification externe `/status` après décision et annulation IA dans le chat réel | NON ENCORE CONFIRMÉE à la rédaction ; déjà testées sur parcours interne réel sans Telegram réseau. |

Vérification finale en lecture seule : 1 demande TELEGRAM ACCEPTED, 1 CREDIT_CREATED PENDING publié, 1 CREDIT_DECIDED ACCEPTED publié, 1 notification TELEGRAM ACCEPTED. 14 services QA et 13 officiels actifs, HTTP 200 sur 14500 et 4200, image agent identique ; consommateur QA redémarré. L'application QA reste volontairement active à la demande de l'utilisatrice ; les 20 autres conteneurs sont temporairement arrêtés avec inventaire sauvegardé. Aucun push, merge ou migration officielle. La vidéo silencieuse historique reste inchangée (captures réelles navigateur, pas une vidéo de la conversation Telegram externe). Deux captures de l'état final/rejeu masquées sont jointes. Le scénario central de l'énoncé (même client et demande Telegram, décision pendant arrêt, reprise et rejeu) est désormais **PASS** sur les images finales. Pas de GO production bancaire publique.

## Recontrôle des notifications après signalement utilisateur (20:17 UTC)

Le message « Impossible de charger vos notifications. » a été reproduit **à l'identique** dans une session réelle Samir en arrêtant uniquement le conteneur Notification Service de QA : HTTP 500. Après redémarrage, les deux sessions Angular ont reçu HTTP 200, les listes précédentes ont été retrouvées sans modification et le message a disparu après Actualiser. Empreinte de la table notifications identique avant/après ; officiel HTTP 200 ; aucun changement d'image ou de données. Le statut HTTP historique exact de la capture utilisateur n'a pas été journalisé : la panne contrôlée reproduit le symptôme, sans prouver la causalité exacte de cette capture.

- Samir : 1 notification réellement persistée, 1 crédit correspondant, 2 crédits dans la base propriétaire. Il ne s'agit pas d'une liste vide. Amal : 5 notifications, toutes rattachées à ses propres crédits, 10 crédits au total. Requête réelle de lecture et actualisation HTTP 200 pour les deux, référence Telegram acceptée présente une fois chez Amal et absente chez Samir. Paramètre `ownerKey` imitant l'autre utilisateur ignoré par l'API, listes inchangées ; accès anonyme 401. La clé propriétaire est issue du JWT et non des paramètres du client.
- Cas de propriétaire sans notification : `NotificationIntegrationTest.apiIsOwnerScopedBoundedAndNewestFirst`, tests indépendants fictifs H2/MockMvc, HTTP 200 et JSON `[]` même avec `ownerKey` d'un autre propriétaire. Test frontend `authenticated refresh maps only documented notification fields and keeps order` : liste vide sans erreur. 4 Java/4 et 7 Angular/7 rejoués hors ligne avec code de sortie 0. Aucun effacement de notification de Samir et aucune simulation de son état réel.
- Relecture à 20:19 UTC : demande TELEGRAM acceptée toujours unique, notification unique, 0 demande pour le montant inédit 1 586,41 MAD. La confirmation visuelle externe de `/status` et de l'annulation reste attendue ; l'absence d'écriture ne prouve pas à elle seule que l'utilisateur a réellement annulé.
- **Vidéo mise à jour** : `Ebank_Final_Demo_Real_Telegram_500edea_Silent.mp4`, 3 min 23,73 s, H.264 1440x950, 15 fps, 3 056 images décodées, aucun son/sous-titre. Démonstration précédente complétée par 5 séquences réelles issues de la recette de la demande Telegram externe : historique, décision conseiller, statut client, notification et rejeu. SHA-256 `6317e2c2c61df34e4089a688c1daf29640198fcf5999dbd1c76a626445237b6f`. Les images de conversation externe originales ont été transmises par l'utilisatrice dans le chat ; la vidéo ne prétend pas montrer un enregistrement de ce chat. Le manifeste de provenance décrit les fenêtres, sources et contrôles.

## Clôture fonctionnelle — 20:22 UTC

L'utilisatrice confirme avoir achevé les deux essais Telegram externes de suivi et d'annulation. Lecture PostgreSQL indépendante après sa confirmation : zéro demande pour 1586,41 MAD (tout canal et Telegram 18 mois) ; crédit accepté et notification précédents uniques ; deux événements outbox publiés. Captures finales non jointes au message, preuve visuelle à recevoir sans répéter les essais. Voir [verdict académique final](FINAL_ACADEMIC_COMPLIANCE_VERDICT.md).
