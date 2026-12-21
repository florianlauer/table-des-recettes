# socle-et-vitrine

A minimal TanStack Start app with one route and plain CSS.

```bash
pnpm install
pnpm dev
```

Edit `src/routes/index.tsx` to get started. Add route files under
`src/routes`; TanStack Router updates `src/routeTree.gen.ts` for you.

Build the production app with:

```bash
pnpm build
```

## Déploiement

Un push sur `main` lance le déploiement de production sur Vercel. La commande de
[`vercel.json`](./vercel.json) utilise `CONVEX_SELF_HOSTED_URL` et
`CONVEX_SELF_HOSTED_ADMIN_KEY` pour déployer les fonctions sur le VPS. Elle transmet
`VITE_CONVEX_URL` au build du frontend, retire la clé admin du build puis lance les migrations.

Hors Vercel, `pnpm build` produit un serveur Node autonome. Lance-le avec
`node dist/server/index.mjs`.

### Tester une pull request

Ajoute le label `preview` à une PR du dépôt qui cible `main`. Le
[workflow de preview](./.github/workflows/preview.yml) publie le lien en commentaire.
Connecte-toi à Vercel pour ouvrir la preview. Les PR de forks sont exclues.

Chaque PR dispose de sa propre instance Convex. À la création, le workflow y importe
les recettes publiées et leurs images d'affichage via l'API publique. Il attribue de
nouveaux identifiants aux fichiers et utilise la date de l'import comme date de publication.
Les comptes, les scans et les brouillons restent en production. Les fonctions qui appellent
OpenRouter sont indisponibles, car le backend ne peut pas joindre Internet.

Un push met à jour les fonctions et le frontend en conservant les données de la preview.
Fermer la PR ou retirer le label supprime le backend et son volume. Toutes les quinze
minutes, le VPS supprime les instances qui ont atteint cinq jours. Le lien Vercel peut encore
exister après cette suppression.

Pour repartir de zéro après une expiration ou une création interrompue, retire le label.
Attends que la suppression se termine avant de remettre le label.
Le VPS accepte trois previews à la fois. Voir le
[guide d'installation](./ops/preview/README.md).
