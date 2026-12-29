# SK Barber

Application de réservation : React + Vite + TypeScript + Tailwind + Lucide (frontend), Node/Express + PostgreSQL (backend).
Hébergement : **Vercel** (site + API serverless) et **Neon** (base PostgreSQL). Nécessite Node.js 22 ou plus récent.

## Démarrage en local
```
npm install
npm run admin:setup -- votre@courriel    # crée le compte admin (mot de passe demandé, 10 car. min.)
npm run dev                              # site : http://localhost:5173  — API : :3001
```
- Sans fichier `.env`, la base est un PostgreSQL **embarqué** (PGlite) stocké dans `%LOCALAPPDATA%\SKBarber\pgdata` : aucun compte Neon nécessaire pour développer.
- Avec un fichier `.env` contenant `DATABASE_URL=…` (voir `.env.example`), toutes les commandes `npm` utilisent cette base (Neon). ⚠️ C'est alors la base de **production** si vous y mettez son adresse : utilisez plutôt une branche Neon de développement.
- Mode « production » locale : `npm run build` puis `npm start` → http://localhost:3001.
- Administration : `/admin` · Mot de passe oublié : relancer `npm run admin:setup -- votre@courriel`.
- Tests d'acceptation API : `npm test` (base PGlite temporaire, vos données ne sont pas touchées). Sur un vrai serveur PostgreSQL **vide** : `SKB_TEST_DATABASE_URL=postgresql://… npm test`.

## Mise en ligne (Vercel + Neon)
1. **Vercel** → Add New → Project → importer le dépôt GitHub. Les réglages sont lus dans `vercel.json` (Vite, `npm run build`, dossier `dist`). Si le `package.json` est dans un sous-dossier du dépôt, renseigner ce dossier dans « Root Directory ».
2. **Base Neon** : dans le projet Vercel → onglet **Storage** → Create Database → **Neon** → la connecter au projet. La variable `DATABASE_URL` est ajoutée automatiquement (Production, Preview, Development). Choisir la région la plus proche des fonctions Vercel (par défaut : Washington D.C., `iad1` → Neon *AWS US East 1*).
   - Variante sans intégration : créer le projet sur neon.tech, copier la chaîne de connexion **pooled** et l'ajouter dans Vercel → Settings → Environment Variables sous le nom `DATABASE_URL`.
3. **Redéployer** (Deployments → ⋯ → Redeploy) pour que la variable soit prise en compte. Les tables sont créées automatiquement au premier appel de l'API.
4. **Compte admin en production** : copier `DATABASE_URL` de Neon dans un fichier `.env` local, puis `npm run admin:setup -- votre@courriel`.
5. **Reprendre les données de la version locale (SQLite)**, une seule fois, sur une base Neon vide : `npm run db:import-sqlite` (lit `%LOCALAPPDATA%\SKBarber\data\skbarber.db`, ou un autre chemin : `npm run db:import-sqlite -- chemin\vers\skbarber.db`). Le compte admin, les clients, RDV, horaires, prestations et paramètres sont repris ; dans ce cas, l'étape 4 est inutile.
6. Ensuite, chaque `git push` sur la branche principale redéploie le site automatiquement.

## Données et sauvegarde
- Production : Neon conserve un historique (restauration à un instant donné, selon l'offre) ; export ponctuel possible avec `pg_dump "$DATABASE_URL" > sauvegarde.sql`.
- Export CSV des réservations : Admin → Statistiques / Rendez-vous.
- Ancienne base SQLite locale : `%LOCALAPPDATA%\SKBarber\data\skbarber.db` (plus utilisée après l'import, à conserver comme archive).

## Parcours client
- Accueil → « Prendre RDV » (date, créneau, prestation, prénom + téléphone, récapitulatif) → confirmation avec la **référence** (`SKB-XXXXXX`). L'écran de confirmation vaut connexion à « Mes RDV » : le bouton « Annuler » ouvre une fenêtre pour annuler, ou modifier à la place, sans s'identifier.
- Accueil → « Mes RDV » : identification par prénom + téléphone. Le client y voit, modifie ou annule ses RDV à venir.
- Session « Mes RDV » : jeton gardé en mémoire uniquement → déconnexion en revenant à l'accueil, en fermant l'onglet, ou après 10 min d'inactivité (vérifié aussi côté serveur).
- Un client = (prénom, téléphone) : plusieurs personnes peuvent partager un numéro (parent et enfant) avec chacune son espace.
- L'admin envoie lui-même un SMS récapitulatif (bouton « Message » dans Rendez-vous) avec la référence et l'adresse de « Mes RDV ».

## Notifications sur le téléphone (ntfy)
Chaque nouveau RDV en ligne, modification ou annulation par un client est envoyé à l'application **ntfy** (gratuite, App Store / Google Play) en plus de la cloche de l'admin.
- Dans ntfy : « + » → s'abonner au sujet configuré dans **Admin → Paramètres** (bouton « Envoyer un test »).
- Le sujet n'est stocké que dans la base (pas dans le code) : gardez-le secret, quiconque le connaît peut lire les notifications.
- En cas d'échec d'envoi, la réservation n'est jamais bloquée (erreur journalisée). Sur Vercel, l'envoi se termine après la réponse (`waitUntil`).

## Architecture
- `api/index.js` : point d'entrée Vercel ; `vercel.json` redirige `/api/*` vers lui et le reste vers le site (SPA).
- `server/` : `db.js` (connexion PostgreSQL — Neon via `pg`, ou PGlite en local —, schéma créé automatiquement, transactions sérialisées par verrou consultatif), `booking.js` (règles métier, espace client ; disponibilités calculées en mémoire après un chargement groupé par jour ou par mois), `app.js` (routes publiques `/api/public/*`, espace client `/api/public/client/*` avec jeton Bearer, admin `/api/admin/*` protégées par session cookie HttpOnly/SameSite=Strict/Secure), `index.js` (serveur local).
- `scripts/` : `setup-admin.js`, `import-sqlite.js` (reprise des données SQLite), `test-api.mjs`.
- `src/` : `pages/` (accueil, réservation, « Mes RDV », `admin/*`), `components/`, `lib/`.
- Anti double réservation : index unique partiel + déclencheur PostgreSQL `SLOT_OVERLAP` (aucun chevauchement de RDV actifs, même hors de l'application) + transactions sérialisées.
- Blocage d'un client : refuse réservations et modifications en ligne pour son **numéro** ; l'admin peut toujours lui ajouter un RDV.
- Suppression d'un client = **archivage** : il disparaît de la liste (onglet « Archives » dans Clients), son historique reste consultable ; il redevient actif s'il réserve de nouveau. Refusée tant qu'il a des RDV à venir.
- Durées de prestation : les départs restent sur la grille horaire du salon, mais la disponibilité est calculée avec la durée réelle de la prestation (une prestation de 90 min ne peut pas déborder sur le RDV suivant ni dépasser minuit).
- Notifications admin : la cloche est actualisée toutes les 15 s (onglet visible) + notifications navigateur ; aucune notification client automatique.
- Limitation des tentatives (connexion, réservation) : en mémoire, par instance de fonction — protection de base, non partagée entre instances Vercel.

## Photos de la page d'accueil
Le bandeau sous « Mes RDV » fait défiler les photos du dossier `Photos` (à côté du dossier `Code`), dans l'ordre de leur numéro (`1.jpg`, `2.jpg`, … `10.jpg`).
- Glisser le doigt sur le bandeau le fait défiler dans le sens et à la vitesse du doigt ; il garde l'élan au relâchement puis revient en douceur à sa vitesse normale. La photo du milieu de l'écran est légèrement agrandie.
- Toucher une photo l'affiche en grand (flèches ← →, glisser, touches du clavier) ; toucher à côté pour fermer.

Pour ajouter, retirer ou réordonner des photos : modifier le dossier `Photos`, puis `npm run photos` (crée une vignette et un grand format par photo, les convertit en WebP et **supprime leurs métadonnées, dont la position GPS**), puis `git add src/assets/photos`, commit et push.

## Tarification
Le bouton ☰ « Tarification » (en haut à droite de l'en-tête de chaque page ; sur l'accueil, après le clic sur le logo — « SK Barber » à gauche ramène à l'accueil) ouvre un panneau avec les prestations actives et leurs prix, lus dans la base : toute modification dans **Admin → Prestations** y apparaît aussitôt.
