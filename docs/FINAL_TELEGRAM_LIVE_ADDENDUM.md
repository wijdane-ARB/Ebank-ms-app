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
