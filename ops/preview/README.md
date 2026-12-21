# Installer les previews Recettes

Le VPS doit disposer de Docker Compose, de Python 3 et de systemd. Traefik doit écouter sur
`websecure` dans le réseau `dokploy-network`, avec le résolveur `letsencrypt`. Vérifie que
`*.recettes-pr.flauercase.dev` pointe sur le VPS.

1. Télécharge les deux images épinglées depuis ce dossier.

   ```sh
   INSTANCE=pr-1-000000000000 docker compose config --images | xargs -n1 docker pull
   ```

2. Génère une paire de clés SSH Ed25519 dédiée sur ta machine. Transfère uniquement la clé
   publique et ce dossier sur le VPS. Depuis ce dossier, lance sur le VPS
   `sudo bash install.sh /chemin/absolu/preview.pub`. Une nouvelle installation remplace
   la clé autorisée. Le script prépare le cache npm de `sharp` et active le nettoyage.
   Si tu changes de version de `sharp`, mets aussi à jour la version dans `install.sh`
   et relance le script avant de tester le nouveau déploiement.

3. Dans GitHub Actions, enregistre la clé privée dans le secret `RECETTES_PREVIEW_SSH_KEY`.
   Renseigne la variable `RECETTES_PREVIEW_KNOWN_HOSTS` avec la ligne OpenSSH de l'IP du VPS.
   Vérifie la clé hôte via une connexion de confiance. Conserve les secrets
   `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` et `VERCEL_TOKEN` pour la publication du frontend.
   Réserve les variables de production à l'environnement Production de Vercel.

4. Vérifie le timer avec `systemctl list-timers recettes-preview-gc.timer`. Pour tester
   la commande SSH sans afficher de clé, utilise `close` avec un numéro de PR inutilisé.
   Les commandes `create` et `refresh` renvoient la clé admin de la preview sur la sortie standard.

Le compte `recettes-preview` exécute uniquement le gestionnaire installé par le script.
Le gestionnaire refuse toute création sous 5 Gio de disque libre. Il suit les instances dans
`/var/lib/recettes-previews`. Le serveur expose l'API Convex et les WebSockets par HTTPS.
Seul le proxy rejoint le réseau de Dokploy. Utilise uniquement des données publiques ou fictives
dans la preview, car la protection de Vercel couvre le frontend et laisse l'API accessible.
