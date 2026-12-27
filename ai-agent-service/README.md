# Service E-Bank Assistant (Spring AI)

**Candidat académique, isolé.** Spring Boot 4.1.4, Spring Cloud 2025.1.6, Java 21, Spring AI 2.0.1 (branche 2.0 compatible Boot 4.1). Le client MCP HTTP Streamable est instancié à chaque appel autorisé. Ne pas partager de session MCP entre utilisateurs. L'agent utilise réellement Spring AI ChatClient et l'appel d'outils Ollama; aucune donnée métier de retour n'est fournie au LLM. Le LLM choisit uniquement une opération autorisée. Le serveur restitue les champs MCP vérifiés et les montants formatés.

## Paramètres

- `EBANK_AI_ENABLED=false` : désactivé par défaut, sans blocage bancaire.
- `EBANK_AI_PROVIDER=ollama`, `EBANK_AI_MODEL=qwen2.5:7b`, `EBANK_OLLAMA_URL=http://localhost:11434` : Ollama local; Docker peut utiliser `http://host.docker.internal:11434`. L'agent n'accepte pas une URL Ollama externe.
- `EBANK_AI_NUM_CTX=4096`, `EBANK_AI_NUM_PREDICT=128`, `EBANK_AI_KEEP_ALIVE=15m` : contexte, plafond de génération et durée de résidence du modèle local. La résidence reste finie; aucun préchargement automatique ni téléchargement au démarrage. Ajuster selon la RAM disponible.
- `EBANK_AI_MCP_URL=http://mcp-server:8062/ai-mcp`, `MCP_AI_SECRET`, `MCP_AI_CONFIRM_SECRET`, `EBANK_AI_BOT_KEY` : trois secrets privés distincts, au moins 32 caractères. La confirmation machine est exclusivement transmise par le serveur, jamais au modèle.
- `EBANK_ISSUER`, `EBANK_JWKS`, `EUREKA_URL` : URLs internes dédiées, comme les autres services.
- `EBANK_AI_TIMEOUT_SECONDS=90`, `EBANK_AI_MCP_TIMEOUT_SECONDS=8`, `EBANK_AI_SESSION_TTL_SECONDS=600`, `EBANK_AI_CONFIRM_TTL_SECONDS=180`.
- OpenAI est une option explicitement construite avec `mvn -Popenai-provider verify` (Docker build ARG `MAVEN_PROFILE=openai-provider`), puis activable avec `EBANK_AI_PROVIDER=openai`, `EBANK_AI_EXTERNAL_AUTHORIZED=true`, `EBANK_OPENAI_KEY`, `EBANK_OPENAI_MODEL`. Aucun appel fournisseur externe n'est lancé sans le second indicateur et une configuration opérateur valide. Ne pas activer avec des données bancaires réelles sans autorisation explicite. Aucun test externe OpenAI n'est effectué.

## Contrat REST

Authentification Bearer Keycloak avec audience ebank-api, issuer et typ Bearer vérifiés; une seule des trois autorités métier. Le client crée un UUID aléatoire propre à la session affichée. La mémoire serveur est en RAM (aucun historique permanent), bornée (256 sessions globales, 8 par acteur, 3 questions récentes, 240 caractères chacune) et liée au sujet, issuer, session Keycloak et rôle. Toute opération préparée expire après 180s par défaut. Confirmer uniquement via le bouton dédié et le couple sessionId/operationId ; les champs supplémentaires (montant, durée, rôle, identité) sont rejetés. Aucun texte du chat, même « confirme », ne soumet. Répétition après succès renvoie la réponse enregistrée; après erreur de transport le résultat est déclaré incertain et l'opération est consommée sans retry automatique. Un redémarrage annule toute préparation en RAM — l'historique bancaire et les notifications restent dans leurs services.

```
POST /api/ai/chat {"sessionId":"<UUID>","message":"Quel est mon solde total ?"}
POST /api/ai/confirm {"sessionId":"<UUID>","operationId":"<UUID>"}
POST /api/ai/cancel {"sessionId":"<UUID>","operationId":"<UUID>"}
DELETE /api/ai/session?sessionId=<UUID>
```

Réponses JSON : sessionId, reply, pending (operationId, amount, durationMonths, expiresAt) ou null, data (données métier vérifiées) ou null, status (OK, NEEDS_CONFIRMATION, CLARIFY, OFFLINE, UNAVAILABLE, INVALID, CANCELLED, CONFIRMED, EXPIRED, UNCERTAIN).
En mode Telegram, seuls historique, statut, préparation et soumission confirmée par le bot sont autorisés. La clé bot interne est différente et le numéro Telegram doit provenir du vrai message privé reçu par le bot. BindingId est vérifié par MCP à chaque action et inclus dans le propriétaire de la session (une nouvelle association ne peut reprendre une ancienne proposition). Aucun identifiant Telegram ou JWT n'est accessible au LLM. Ne pas exposer /internal/ai/telegram via Gateway.

La durée accepte les années décimales uniquement lorsque la conversion en mois donne un entier exact (1,5 ans ou 1.5 years → 18 mois). Les mois fractionnaires sont refusés. Après la question de durée, une réponse numérique seule est interprétée en mois si le montant est déjà connu; elle ne remplace jamais le montant. Une demande explicite nouvelle efface les valeurs partielles. La confirmation est toujours séparée.

## Documentation

Swagger direct (isolé uniquement) : /swagger-ui.html ; OpenAPI /v3/api-docs. Collection Postman dans `postman/Ebank-AI.postman_collection.json`. Configurez `baseUrl` et fournissez un jeton de test via variable privée de l'outil client (jamais de jeton dans la collection). Les exemples utilisent des montants fictifs.

## Mesure de latence en QA fictive

`python qa/benchmark_local_fixture.py --fixture <fichier-prive-fixture.json> --out <rapport.json>` mesure de vrais appels REST/ChatClient/MCP en loopback avec les APIs aval fictives dédiées (agent :18865, fixture :18862). Avant chaque appel, la résidence est observée via Ollama local; un modèle déjà chargé ne peut pas être présenté comme un démarrage à froid. Le script ne décharge jamais un modèle et ne soumet aucun crédit. Le délai froid précédent n’est pas une comparaison contrôlée; seuls les nouveaux essais réellement mesurés pourront établir un gain.

## Vérification

`mvn -B -ntp clean verify` (Java 21). Les tests unitaires et HTTP sont des scénarios fictifs; ils ne prétendent pas valider un vrai modèle, Keycloak ou les microservices. Les essais de l'intégration réelle sont à documenter séparément. L'agent ne décide jamais, ne provisionne jamais d'identité, ne modifie jamais un compte. Les outils de lecture rôles conseiller/gestionnaire n'exposent que des agrégats, pas les fiches personnelles. Le texte libre du modèle n'est pas restitué comme vérité bancaire; une sortie sans appel outil se traduit par une aide/clarification déterministe. Les identifiants d'outils et champs sont contrôlés côté serveur et les retours réels ne sont pas injectés dans le modèle.

Références : https://docs.spring.io/spring-ai/reference/2.0/getting-started.html ; https://docs.spring.io/spring-ai/reference/mcp/client/index.html.
