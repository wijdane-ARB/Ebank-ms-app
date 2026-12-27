# E-Bank — rapport final de migration officielle Spring AI

**27 décembre 2026 — GO pour le déploiement académique local.** Migration approuvée, achevée et vérifiée. Application officielle http://localhost:4200 ; Keycloak http://localhost:28090/realms/ebank-realm. Source applicative gelée `92847ecfef7d52f8a40c0e04b061bd1a2b38d139`, documentation de validation préalable `f33c52214165336bf148301e887f78498c674a1c`. Les 14 images officielles sont celles validées en QA. Agent : `sha256:e6c4c559c7d9d9ddb158dd4a0fc4bfd75911d555d04a1910f77ee677d758e61e`.

## 1. Sauvegarde et reprise vérifiées AVANT bascule

- Arrêt contrôlé des accès et écritures officiels ; outbox sans publication en attente, lag Kafka consommateur 0. Deux dumps PostgreSQL frais avec catalogue pg_restore valide avant arrêt des bases.
- Onze volumes officiels sauvegardés (six métier durables, cinq auxiliaires Kafka), intégrité SHA-256 et restauration indépendante dans onze nouveaux volumes vérifiées par inventaire, contenus, propriétaires UID/GID, modes et liens. Aucun montage des volumes QA. Les onze volumes originaux sont toujours présents et distincts des onze volumes restaurés. Configuration originale, import Keycloak, images et ancien lanceur avec secrets conservés dans espace privé protégé.
- Les deux PostgreSQL restaurés ont effectivement démarré en réseau isolé, puis leurs dumps ont été comparés aux dumps officiels : toutes empreintes et quantités de lignes identiques. Deux fichiers H2 vérifiés en lecture sur copies froides ; Keycloak restauré réellement démarré en réseau isolé, realm/issuer identique, sans port publié. Images d'origine et procédure de retour disponibles.

| Élément | Avant | Après bascule / lecture |
|---|---:|---:|
| Clients H2 | 5 | 5, empreintes API exactes |
| Comptes H2 | 8 | 8, empreintes API exactes |
| Crédits PostgreSQL | 25 | 25, toutes lignes identiques |
| Notifications PostgreSQL | 13 | 13, toutes lignes identiques |
| Associations Telegram | 2 | 2, table et statuts exacts |
| Événements outbox | 35 | 35, aucune publication en attente |
| Grants Telegram | 8 | 8, toutes lignes identiques |
| Volumes originaux et clones | 11 + 11 | tous présents, archives vérifiées |

## 2. Validation de la version officielle

| Contrôle | Verdict |
|---|---|
| 14 services officiels et Kafka-init | PASS, 13 sondes healthy + bot actif sans sonde équivalente ; Kafka-init exit 0, aucun OOM ou redémarrage observé, images exactes |
| Authentification | PASS, quatre connexions réelles PKCE Amal/Samir/conseiller/gestionnaire avec anciens identifiants, mêmes sujets et rôles |
| Données et isolation | PASS, empreintes API exactes avant/après (clients, comptes, crédits, décisions, notifications, statuts des liaisons), refus accès croisé, notifications disjointes |
| IA locale | PASS, vraie lecture de solde via Ollama/MCP, valeur exacte comparée aux comptes ; question informative sans brouillon/écriture ; aucun OpenAI ni Discord |
| Bot Telegram original unifié | PASS, identité d’origine vérifiée getMe, un seul poller avec token officiel, liaison existante et vraie lecture classique MCP du statut ; vraie lecture IA naturelle du même statut sans création. Lectures internes sur pile officielle, aucune conversation réseau externe officielle inventée. Dépôt et annulation externes validés sur QA auparavant. |
| Kafka / persistance | PASS, démarrage broker restauré, init 0, lag 0, toutes données PostgreSQL exactes avant activation du bot ; après nettoyage : 25 crédits, 13 notifications, 35 outbox publiés, 2 liaisons. Reprise/rejeu exact validés précédemment en QA sur mêmes images. |
| QA temporaire et autres piles | PASS, token QA remis à vide, pile QA arrêtée (0 conteneur actif), 6 volumes QA retenus ; 20 conteneurs autorisés restaurés sur identifiants exacts ; 3 Airflow auparavant pausés restent pausés. Officiel HTTP 200 après restauration. |
| Lanceur canonique | PASS, configuration, volumes et images verrouillés et vérifiés ; commande de démarrage/arrêt officielle actualisée, ancienne version sauvegardée. |

## 3. Conclusion et limites

Aucun rollback nécessaire : contrôles critiques passés. Le retour à l’ancien service reste possible grâce aux images, volumes originaux, configurations et archives conservés. Après réouverture, ne pas revenir à un instantané sans vérifier/réconcilier les nouvelles écritures. Aucun push, merge ou dépôt GitHub. Ce GO est académique **local**, pas une certification de production bancaire publique. Pas de traitement de données réelles ni cloud. Les limites de charge, Kafka mono-broker et sécurité industrielle restent documentées.
