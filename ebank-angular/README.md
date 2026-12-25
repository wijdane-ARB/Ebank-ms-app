# Interface E-Bank

Portail de démonstration en français. L’interface Angular utilise le client
public `ebank-angular` du realm Keycloak `ebank-realm` avec Authorization Code
et PKCE S256. Aucun secret ni jeton durable n’est enregistré dans le navigateur.
L’intercepteur transmet seulement le jeton aux chemins relatifs `/api/` sur
la même origine, et la passerelle conserve la responsabilité du contrôle API.

**Candidat académique gelé et incomplet :** Angular 22.3.4, CLI/build
22.3.2, TypeScript 6.0.3 ; utiliser Node.js 22.24.0 (version vérifiée et CI).
Le parcours crédit est vérifié ; aucun écran de notifications issues
de Kafka n'est implémenté. Voir le [README principal](../README.md).

## Lancer

Une fois la passerelle disponible sur `localhost:9999` et Keycloak sur
`localhost:18089` :

```sh
npm ci
npm start
# ouvrir http://localhost:4200/
npm run typecheck
npm run build
```

Docker construit une version de production. Nginx sert le SPA sur le port 80
interne et relaie les routes API vers `EBANK_GATEWAY_URL` (par défaut
`http://gateway:9999`). `EBANK_KEYCLOAK_URL` fixe l’URL de Keycloak visible
par le navigateur ; son fichier runtime ne contient aucun secret.

## Parcours navigateur de démonstration

Le scénario QA crée deux demandes de crédit et les décide ; n’exécuter que
contre une base de démonstration jetable. Il vérifie les échanges PKCE réels,
le cloisonnement des dossiers, le récapitulatif avant envoi, les filtres, les
décisions et la page d’association Telegram. Cette page seule ne vérifie pas
les messages du bot Telegram.

```sh
npx playwright-core install chromium
# Exporter EBANK_AMAL_PASSWORD, EBANK_SAMIR_PASSWORD et
# EBANK_CONSEILLER_PASSWORD depuis les réglages locaux de la démo.
EBANK_QA_DEMO=true npm run qa:browser
```

`EBANK_CHROMIUM` peut pointer vers un Chromium déjà installé ; les captures
restent dans `.qa-screenshots/` si `EBANK_SCREENSHOTS` n’est pas défini.

Pour une pile alternative jetable, préciser `EBANK_QA_BASE` avec l'origine
loopback réelle et exclusivement les comptes fictifs de cette pile. Garder
les nouvelles captures dans le dossier ignoré, sélectionner les preuves
expurgées.
