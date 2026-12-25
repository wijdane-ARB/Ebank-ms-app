# Service de crédit

Le service écoute sur le port interne 8058, s’enregistre dans Eureka sous
`credit-service` et utilise une base PostgreSQL dédiée. Les secrets et le jeton
Telegram ne sont pas stockés dans ce dépôt. En local, l’UI OpenAPI de ce service
est `/swagger-ui/index.html`, si le port est disponible uniquement en boucle
locale. La documentation OpenAPI ne contient pas les API machine.

- `GET /api/credits` et `GET /api/credits/{reference}` : demandes du client courant.
- `POST /api/credits` : `{amount, durationMonths}` et en-tête
  `Idempotency-Key` (8 à 128 caractères). Conserver la même clé pour relancer
  une même tentative ; une clé déjà utilisée avec d’autres données renvoie 409.
- `GET /api/advisor/credits` et `GET /api/advisor/stats` : rôle CONSEILLER
  uniquement. Les dates ISO `startDate` / `endDate` sont facultatives et la
  période est inclusive en UTC, sur la date de soumission. La durée moyenne est
  calculée en secondes sur les seules décisions et vaut `null` sans décision.
- `POST /api/advisor/credits/{id}/decision` : `{status, reason}`, avec
  `ACCEPTED` ou `REJECTED`, et un motif non vide.
- `GET/POST/DELETE /api/telegram/link`, puis
  `POST /api/telegram/link/confirm` avec `{code}` : le code de huit chiffres
  fourni par le bot est à confirmer dans la session Angular du client.

Les deux canaux utilisent le même workflow transactionnel. Le service
identifie le client navigateur via le sujet et l’émetteur signés du JWT
puis interroge le service Clients avec ce même jeton ; il n’accepte pas de
`customerId` provenant de la requête. Une contrainte en base évite les
doublons ; les décisions et la consommation de confirmations prennent
un verrou sur leur ligne. Révoquer une association invalide les
confirmations de crédit non consommées de cette association.

Les interfaces machine sont accessibles uniquement sur le réseau interne.
Le bot et MCP utilisent des clés indépendantes d’au moins 32 caractères via
`X-Ebank-Service-Key` (`EBANK_BOT_KEY` et `EBANK_MCP_KEY`). MCP ne peut pas
créer d’autorisation de soumission. Une fois la confirmation explicite
enregistrée, MCP transmet une autorisation opaque à usage unique. Aucun
échange Telegram n’ouvre de droit à décider un crédit.

Tests : depuis la racine, `bash mvnw -f credit-service/pom.xml verify`
avec Java 21. La suite Spring utilise H2 pour tester les règles et la
concurrence ; un essai PostgreSQL séparé est nécessaire pour démontrer la
persistance après redémarrage. Pour un vrai hébergement, prévoir des
migrations SQL versionnées, une politique de purge des autorisations
expirées et des transports chiffrés entre services ; la configuration est
réservée à la démonstration locale.
