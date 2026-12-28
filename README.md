# SK Barber — V1 (locale)

Application de réservation : React + Vite + TypeScript + Tailwind + Lucide (frontend), Node/Express + SQLite local à la place de Vercel/Neon pour cette première version. Nécessite Node.js 22.5 ou plus récent (module `node:sqlite`).

## Démarrage
```
npm install
npm run admin:setup -- votre@courriel    # crée le compte admin (mot de passe demandé, 10 car. min.)
npm run dev                              # site : http://localhost:5173  — API : :3001
```
Mode « production » locale : `npm run build` puis `npm start` → http://localhost:3001 (accessible aussi sur le réseau local via l'IP du poste).

- Administration : `/admin` · Mot de passe oublié : relancer `npm run admin:setup -- votre@courriel`.
- Tests d'acceptation API : `npm test` (base temporaire, vos données ne sont pas touchées).

## Données et sauvegarde
- Emplacement : `%LOCALAPPDATA%\SKBarber\data\skbarber.db` (hors OneDrive : une synchronisation pendant une écriture peut corrompre SQLite). Autre emplacement : variable `SKB_DATA_DIR`.
- L'ancien dossier `Code/data` a été copié automatiquement au premier démarrage ; il peut être supprimé après vérification.
- Sauvegarde à chaud (serveur en marche) :
  `node -e "new (require('node:sqlite').DatabaseSync)(process.env.LOCALAPPDATA+'/SKBarber/data/skbarber.db').exec(\"VACUUM INTO 'sauvegarde.db'\")"`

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
- L'ordinateur doit avoir accès à Internet ; en cas d'échec, la réservation n'est jamais bloquée (erreur journalisée).
- À la mise en ligne, on pourra passer aux notifications push de la PWA admin.

## Architecture
- `server/` : `db.js` (schéma et migrations : clients, services, appointments, business_hours, blocked_slots, admin_users, client_sessions, appointments_logs…), `booking.js` (règles métier, espace client, transactions `BEGIN IMMEDIATE` + index unique partiel anti double réservation), `index.js` (routes publiques `/api/public/*`, espace client `/api/public/client/*` avec jeton Bearer, admin `/api/admin/*` protégées par session cookie HttpOnly/SameSite=Strict).
- `src/` : `pages/` (accueil, réservation, « Mes RDV », `admin/*`), `components/`, `lib/`.
- Blocage d'un client : refuse réservations et modifications en ligne pour son **numéro** ; l'admin peut toujours lui ajouter un RDV.
- Suppression d'un client = **archivage** : il disparaît de la liste (onglet « Archives » dans Clients), son historique reste consultable ; il redevient actif s'il réserve de nouveau. Refusée tant qu'il a des RDV à venir.
- Durées de prestation : les départs restent sur la grille horaire du salon, mais la disponibilité est calculée avec la durée réelle de la prestation (une prestation de 90 min ne peut pas déborder sur le RDV suivant ni dépasser minuit). Un déclencheur SQLite interdit tout chevauchement de RDV actifs, même hors de l'application.
- Notifications admin : flux SSE + notifications navigateur (onglet admin ouvert) ; aucune notification client automatique (SMS/WhatsApp ajoutables plus tard côté `server/`).
