# Guide de déploiement — NokaPharma 2.1

## 1. Architecture stabilisée
- **Frontend** : React 19 + TypeScript + Tailwind CSS v4 + Recharts + Firebase SDK (Auth Google, Firestore, Storage privé).
- **Contrats partagés (`src/shared/apiContracts.ts`)** : schémas unifiés entre le serveur Express et l’interface client pour l’initialisation, la consultation de statut, la confirmation sandbox, les webhooks, les remboursements, les reçus, les OTP, la santé des prestataires et les agrégats financiers.
- **Backend modulaire (`server/`)** :
  - `server/auth.ts` : vérification cryptographique RS256 des Firebase ID tokens (clés publiques Google JWKS), lecture Firestore REST avec le jeton de l’appelant, contrôle centralisé des rôles (`patient`, `pharmacist`, `courier`, `admin`).
  - `server/store.ts` : persistance serveur atomique sur disque (`write → fsync → rename`, rechargement multi-processus via `mtime`) pour transactions, clés d’idempotence, événements webhook, OTP et tentatives de validation.
  - `server/payments.ts` : adaptateurs API réels (FedaPay Transactions API v1 et Kkiapay via endpoint/webhooks configurés) sans génération de référence fictive. Validation HMAC-SHA256 directe, format FedaPay `t=...,s=...` et secret Kkiapay `x-kkiapay-secret`.
  - `server/rateLimit.ts` : limitation de fréquence par fenêtre glissante sur les routes `/api/*`.
  - `server/app.ts` : routes sécurisées `/api/health`, `/api/payments/*`, `/api/deliveries/*`, `/api/admin/payments`, `/api/assistant`.
- **Règles Firebase** : `firestore.rules` (isolation stricte patient/officine/livreur affecté/admin) et `storage.rules` (ordonnances privées, 5 Mo max, types JPG/PNG/WebP/PDF uniquement).

## 2. Variables d’environnement (serveur uniquement)
Copier `.env.example` vers `.env` ou renseigner les Secrets de votre hébergeur (ne jamais préfixer les secrets par `VITE_`) :
- `GEMINI_API_KEY` : clé API Gemini (obligatoire pour `/api/assistant`).
- `APP_URL` : URL publique HTTPS de l’application (redirections et callbacks).
- `FIREBASE_PROJECT_ID`, `FIRESTORE_DATABASE_ID`, `FIREBASE_STORAGE_BUCKET` : surchargent `firebase-applet-config.json` si nécessaire.
- `PERSISTENCE_FILE_PATH` : chemin absolu vers un volume persistant (ex. `/var/data/nokapharma-store.json`).
- **FedaPay** : `FEDAPAY_SECRET_KEY`, `FEDAPAY_WEBHOOK_SECRET`, `FEDAPAY_ENV` (`sandbox` ou `live`).
- **Kkiapay** : `KKIAPAY_PUBLIC_KEY`, `KKIAPAY_PRIVATE_KEY`, `KKIAPAY_SECRET`, `KKIAPAY_WEBHOOK_SECRET`, `KKIAPAY_API_URL`, `KKIAPAY_ENV` (`sandbox` ou `live`).
- `PAYMENT_WEBHOOK_SECRET` : secret webhook partagé optionnel (repli).
- `ENABLE_PAYMENT_SANDBOX=false` en production.

## 3. Commandes de vérification et déploiement
```bash
npm install
npm test
npm run lint
npm run build
npm start
```

## 4. Déploiement des règles Firestore et Storage
```bash
firebase deploy --only firestore:rules,storage
```
Pour accorder des droits administrateur en production, créez un document `/admins/{uid}` (lecture seule client, écriture serveur/console uniquement) pour chaque administrateur habilité.

## 5. Remarques de production multi-instances
- Le store atomique sur disque (`file_durable`) survit aux redémarrages et détecte les écritures externes sur un volume partagé (NFS/EFS/volume persistant unique).
- Pour un déploiement multi-régions ou horizontal sans volume partagé (ex. plusieurs conteneurs Cloud Run sans disque commun), connectez une base centralisée (ex. Firestore serveur via compte de service dédié ou PostgreSQL géré) en implémentant la même interface que `NokaPharmaStore`.
- En hébergement statique (`netlify.toml`), pointez `/api/*` vers le backend Node déployé séparément afin de garder toutes les clés privées côté serveur.

## 6. Points à valider avant ouverture publique
- Renseigner les clés marchandes officielles des agrégateurs Mobile Money activés et tester leurs webhooks sur URL HTTPS réelle.
- Déployer `storage.rules` dans le projet Firebase afin d’activer l’envoi privé d’ordonnances.
- Valider la conformité réglementaire locale de protection des données de santé (CDP Sénégal, ARTCI Côte d’Ivoire, etc.).
