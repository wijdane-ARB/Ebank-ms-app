# Sécurité et confidentialité

Ce dépôt est un laboratoire académique, pas une banque de production.

- Ne jamais pousser les fichiers .env*, secrets d'intégration (même de test
  s'ils sont réels), tokens Telegram, mots de passe, JWT, clés privées,
  bases de données, conversations ou données personnelles. Seuls les deux
  modèles .env.example et .env.production.example sont versionnables.
- Examiner précisément les fichiers préparés et l'historique avant toute
  publication. Un fichier ignoré peut déjà être suivi par Git.
- En cas de divulgation, révoquer/renouveler matériel et mots de passe ;
  rendre un dépôt privé ou supprimer le fichier ne suffit pas.
- Ne pas lancer les tests de création, de décision ou de migration sur des
  volumes existants ni sur des identités réelles.
- Les alertes de dépendance résiduelles et les limites de production sont
  documentées dans [DEPLOYMENT_HARDENING.md](DEPLOYMENT_HARDENING.md).
  Toute publication est soumise à la revue du propriétaire du projet.

Signaler une vulnérabilité au responsable du dépôt par un canal privé ;
ne pas déposer de secret, identifiant réel ou preuve non expurgée dans
un ticket public.
