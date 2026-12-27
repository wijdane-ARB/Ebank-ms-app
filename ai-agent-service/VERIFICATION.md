# Vérification isolée — E-Bank Assistant (27 décembre 2026)

## Compilation et tests du candidat

- Java local : 21.0.9 ; Maven 3.9.16 ; Spring Boot 4.1.4 / Cloud 2025.1.6 / Spring AI 2.0.1. Deux dépendances officielles manquantes ont été résolues depuis Maven Central; vérification finale hors ligne.
- Commande : `mvn -o -B -ntp clean verify` dans une copie de build isolée du module, sans modifier le déploiement officiel.
- Résultat final : **21 tests passés**, 0 échec, 0 erreur, 0 ignoré (16 tests conversation/outil fictifs + 5 tests HTTP MockMvc de sécurité et contrat).
- Contrôles : confidentialité de session, liste de rôles/outils, champs supplémentaires interdits, JWT fictifs, clé bot incorrecte ou absente, préparation sans insertion, confirmation séparée, annulation texte ou bouton, expiration, réexécution à l'identique, double confirmation concurrente, résultat incertain consommé sans retry, interdiction inter-utilisateur/inter-session et changement d'association Telegram, défaut du fournisseur et incohérence de récapitulatif. Les tests utilisent exclusivement des données inventées.
- JAR final généré (non commité) SHA-256 `F5FFFBBF6702D5E6DD4083E0557863069FE18813C2B7110AFC5821774B1A06E9`.
- L'API Spring AI 2.0.1 `toolCallbacks` est dépréciée dans cette version, mais disponible et compilée ; prévoir migration lors de la prochaine mise à niveau majeure.

## Inférence et transport MCP réels, banque simulée (fixture)

Le premier JWT de test a été refusé (401) car il n'avait aucun identifiant de session Keycloak (`sid`, `session_state` ou `jti`). Ce refus est intentionnel. Le deuxième JWT de fixture signé RSA contenait un identifiant de session stable. La fixture exposait la vraie implementation Python MCP HTTP Streamable, authentification par clé privée distincte et vérification du JWT issu d'une mini autorité de test; les APIs bancaires aval étaient **simulées**, pas le modèle, ni MCP.

- Service Java Spring Boot effectivement lancé en loopback `127.0.0.1:18865`; santé UP.
- Ollama local : modèle `qwen2.5:7b`, digest vérifié par la coordination `845dbda0ea48ed749caafd9e6037047aa19acfcfd82e704d7ca97d631a0b697e`.
- Appel REST authentifié de la vraie application Java `POST /api/ai/chat`, question fictive « Quel est mon solde total disponible ? Appelle my_balance. »
- **PASS réel** : statut `OK`, `totalBalance=100.01` MAD, `accountCount=1`, latence locale CPU **83,27 s**. Le compteur de la fixture confirme 2 lectures aval simulées, 0 soumission, 0 crédit créé.
- JAR utilisé pour cet essai : `495896500A91D2D0B069D9C36DE25DED33404C9C969827031D6AA39930BF3714`. Renforcement final après ce test : garde de cohérence du fournisseur configuré, suppression de diagnostics potentiellement contrôlés par l'utilisateur et annotation Swagger Bearer. Nouvelle compilation/tests 21/21 ci-dessus. La coordination exécute l'intégration suivante avec le JAR final.
- Le service de test et la fixture sont arrêtés après l'essai. Aucune donnée bancaire existante, aucun fournisseur externe, aucun push/merge, aucune pause/reprise Docker.

Ce résultat ne prétend pas valider la banque réelle, le serveur Keycloak officiel, le canal Telegram réseau réel, Docker ni des performances de production. Les tests de l'environnement bancaire isolé avec vraies APIs se rapportent séparément. OpenAI optionnel sans appel réseau d'inférence; sa disponibilité dépend du profil Maven opt-in et de la configuration privée et explicitement autorisée. L'agent ne prend aucune décision de crédit.

## Correctif du routage contextuel (même session)

Un premier essai réel sur APIs bancaires isolées avec le JAR précédent a correctement renvoyé le solde, mais une demande explicite de crédit arrivée dans la même conversation a obtenu un résultat de lecture (`OK`) au lieu d'un récapitulatif. Aucun crédit créé. Le correctif ajoute un parseur conservateur côté serveur : sépare la demande actuelle de l'historique, exige une intention explicite de nouvelle demande et des paramètres non ambigus, rejette montants/durées négatifs et demandes niées, borne les montants/durées, efface les anciennes valeurs partielles lors d'une nouvelle intention; seul `prepare_credit` est alors disponible, avec contrôle d'égalité exacte des paramètres du modèle. Dans toute autre conversation cet outil est absent. Le modèle garde l'obligation d'émettre lui-même l'appel MCP réel de préparation : pas de remplacement par un résultat inventé ou soumission automatique. Une suite explicitement chiffrée peut compléter une demande incomplète encore en cours.

- **27/27 tests finaux réussis** (22 tests service + 5 tests HTTP). Tests ajoutés : après un solde, demande de 1 250 DH/6 mois ; 2 300 DH/12 mois ; 30 000 DH/deux ans ; montant en anglais avec deux ans ; suivi partiel ; interdiction de reprendre un montant ancien par une nouvelle demande ; rejet de paramètres inventés par le modèle ou ambiguës/négatives/niées.
- Nouveau JAR cible SHA-256 `252919B4D014BD4B1BE9794BD4EB1EE4AD83F2DEB9E518B07BA3C5B88A24D44E`. Commande `mvn -o -B -ntp clean verify`, sortie 0. Le JAR de l'essai MCP-fictif précédent reste identifié par son hash ci-dessus; la coordination réexécute le scénario réel avec ce correctif.
- Profil OpenAI optionnel : artefacts starter et modèle 2.0.1 récupérés depuis Maven Central; compilation complète du profil interrompue pendant résolution afin de donner priorité à l'intégration locale. Aucun appel externe OpenAI ni clé réellement utilisée.

## Correctifs de durée et réglage de latence (27 décembre)

- Conversion décimale exacte des années en mois entiers avec BigDecimal (1,5 ans / 1.5 years = 18 mois), refus des mois fractionnaires et des années sans nombre entier de mois, de zéro, négatif ou hors bornes. Une réponse numérique seule après un montant préserve le montant et complète uniquement la durée. Les valeurs ambiguës ou nouvelles intentions restent contrôlées; aucune soumission automatique.
- Historique limité à 3 questions de 240 caractères, prompt système compact, liste de lecture réduite uniquement pour les formulations simples non ambiguës et le rôle autorisé. Le véritable ChatClient doit choisir l'outil, MCP doit retourner les données réelles. Le modèle conserve les mêmes poids; aucun changement de fournisseur. Les propriétés Spring AI 2.0.1 vérifiées dans les métadonnées locales sont `spring.ai.ollama.chat.num-ctx=4096`, `num-predict=128`, `keep-alive=15m`. Aucune promesse d'amélioration de latence sans mesures comparables; pas de préchargement ni d'arrêt Ollama.
- `mvn -o -B -ntp clean verify` : **31 tests, 0 échec, 0 erreur** (26 conversation/outil + 5 HTTP); JAR SHA256 `407AB337D9C6F6CFE12C4C3AE18C9D36B554783BDBBD09D832B6A2A49F6900F7`. Les nouveaux tests couvrent les durées FR/EN, le rejet, l'enchaînement montant/durée sans perte et l'étanchéité des outils de lecture.
- Le script `qa/benchmark_local_fixture.py` a passé la vérification syntaxique et --help; il mesure le temps de réponse de bout en bout, observe la résidence avant appel et vérifie les compteurs d'écriture. Aucun appel d'inférence ni benchmark de latence exécuté à cette étape, en coordination avec les tests Docker.

### Mesures réelles en loopback après les correctifs

Le 27 décembre 2026, le JAR de `53964af` (SHA-256 ci-dessus) a été lancé sur 127.0.0.1:18865, avec la vraie fixture MCP Python sur 127.0.0.1:18862 et une autorité JWT RSA fictive. Ollama réellement exécuté sur le poste, Qwen2.5:7b digest `845dbda0ea48ed749caafd9e6037047aa19acfcfd82e704d7ca97d631a0b697e`, Q4_K_M. Après l'essai, le modèle était résident avec contexte observé 4096, mémoire allouée 5,069,917,388 octets, VRAM 0 (CPU), et expiration compatible avec 15 minutes de keep-alive. Les deux processus de QA seuls sont ensuite arrêtés; aucun modèle n'a été déchargé.

| Cas REST / données fictives | Résidence observée avant appel | Temps (s) | Résultat |
|---|---|---:|---|
| Solde fictif 100.01 | Froide (modèle absent dans /api/ps) | 69.136 | OK |
| Solde fictif 100.01 | Chaude | 7.693 | OK |
| Solde fictif 100.01 | Chaude | 7.580 | OK |
| 1250 DH sur 1,5 ans | Chaude | 46.668 | 1250.00 / 18 mois, confirmation nécessaire |
| Demande 2300 DH sans durée | Sans appel modèle | 0.044 | Clarification |
| Réponse seule : 18 | Chaude | 22.570 | 2300.00 / 18 mois, confirmation nécessaire |
| 1250 DH sur 1,5 mois | Sans appel modèle | 0.024 | Clarification, aucune préparation |

**7/7 cas réussis.** Médiane solde à chaud 7.6365 s (n=2), aucun appel de soumission et zéro crédit créé selon les compteurs de la fixture. La mesure inclut REST, JWT, Spring AI, Ollama et MCP avec APIs bancaires aval simulées. Préparation et lecture ont des coûts différents. Host Docker builds simultanés, échantillon minuscule, cache de prompt et état OS non contrôlés : ne pas revendiquer de gain causal ni de débit production. Le contrôle de résidence ne prétend pas garantir un cache OS froid. Les journaux privés contenant les tokens de fixture ne sont pas inclus.

Données agrégées originales : `qa/evidence/latency_balance_20261227.json` et `qa/evidence/latency_duration_20261227.json`. Script de reproduction des trois temps de lecture : `qa/benchmark_local_fixture.py`; pour les cas durée, répéter les messages du tableau avec un UUID neuf par scénario et le même UUID pour les deux tours de la demande 2300. Ne jamais appeler confirm dans cet essai.
