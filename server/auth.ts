import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';
import {
  isAdminIdentity,
  isValidSafeId,
  normalizeRole,
  type RoleName,
} from '../src/shared/apiContracts.ts';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
}

export interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  idToken: string;
  isAdmin: boolean;
  role: RoleName;
}

export interface AuthenticatedRequest extends Request {
  authUser?: VerifiedAuthUser;
  rawBody?: Buffer;
}

interface JwkKey {
  kid: string;
  kty: string;
  alg?: string;
  n: string;
  e: string;
}

const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedKeys: Map<string, crypto.KeyObject> = new Map();
let cachedKeysExpiryMs = 0;

export function loadFirebaseConfig(): FirebaseAppletConfig {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
    return {
      projectId: process.env.FIREBASE_PROJECT_ID || raw.projectId,
      firestoreDatabaseId: process.env.FIRESTORE_DATABASE_ID || raw.firestoreDatabaseId || '(default)',
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET || raw.storageBucket,
    };
  } catch {
    return {
      projectId: process.env.FIREBASE_PROJECT_ID || '',
      firestoreDatabaseId: process.env.FIRESTORE_DATABASE_ID || '(default)',
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET || '',
    };
  }
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
  return Buffer.from(padded, 'base64');
}

async function getGooglePublicKey(kid: string): Promise<crypto.KeyObject | null> {
  if (Date.now() < cachedKeysExpiryMs && cachedKeys.has(kid)) {
    return cachedKeys.get(kid) ?? null;
  }

  const res = await fetch(JWKS_URL);
  if (!res.ok) {
    throw new Error(`JWKS fetch failed (${res.status})`);
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(86400, Number(maxAgeMatch[1])) : 3600;

  const body = (await res.json()) as { keys?: JwkKey[] };
  const nextMap = new Map<string, crypto.KeyObject>();
  for (const jwk of body.keys || []) {
    if (!jwk.kid || !jwk.n || !jwk.e) continue;
    const keyObj = crypto.createPublicKey({
      key: { kty: 'RSA', n: jwk.n, e: jwk.e },
      format: 'jwk',
    });
    nextMap.set(jwk.kid, keyObj);
  }
  cachedKeys = nextMap;
  cachedKeysExpiryMs = Date.now() + maxAgeSec * 1000;
  return cachedKeys.get(kid) ?? null;
}

export interface JwtVerifyOptions {
  projectId: string;
  nowSec?: number;
  getKey?: (kid: string) => Promise<crypto.KeyObject | null>;
}

export async function verifyFirebaseIdToken(
  token: string,
  options: JwtVerifyOptions
): Promise<VerifiedAuthUser> {
  if (!token || typeof token !== 'string') {
    throw new Error('Jeton d’authentification manquant.');
  }
  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Format de jeton Firebase invalide.');
  }

  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
    role?: string;
  };
  try {
    header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8'));
    payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8'));
  } catch {
    throw new Error('Contenu du jeton invalide.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algorithme ou clé de signature non supporté.');
  }
  if (!options.projectId) {
    throw new Error('Project ID Firebase non configuré côté serveur.');
  }

  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Session expirée. Veuillez vous reconnecter.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Horodatage de jeton invalide.');
  }
  if (payload.aud !== options.projectId) {
    throw new Error('Audience de jeton invalide.');
  }
  if (payload.iss !== `https://securetoken.google.com/${options.projectId}`) {
    throw new Error('Émetteur de jeton invalide.');
  }
  if (!payload.sub || !isValidSafeId(payload.sub)) {
    throw new Error('Identifiant utilisateur invalide.');
  }

  const keyLookup = options.getKey ?? getGooglePublicKey;
  const publicKey = await keyLookup(header.kid);
  if (!publicKey) {
    throw new Error('Clé publique de signature introuvable.');
  }

  const signedContent = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
  const signature = decodeBase64Url(parts[2]);
  const valid = crypto.verify('RSA-SHA256', signedContent, publicKey, signature);
  if (!valid) {
    throw new Error('Signature de jeton invalide.');
  }

  const email = typeof payload.email === 'string' ? payload.email : '';
  const emailVerified = payload.email_verified === true;
  const isAdmin = isAdminIdentity(email, emailVerified, false);

  return {
    uid: payload.sub,
    email,
    emailVerified,
    name: typeof payload.name === 'string' ? payload.name : undefined,
    idToken: token.trim(),
    isAdmin,
    role: isAdmin ? 'admin' : normalizeRole(payload.role),
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export async function fetchFirestoreDocAsUser(
  collectionPath: string,
  docId: string,
  idToken: string
): Promise<Record<string, unknown> | null> {
  if (!isValidSafeId(docId)) return null;
  const cfg = loadFirebaseConfig();
  if (!cfg.projectId) return null;
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/${collectionPath}/${encodeURIComponent(
    docId
  )}`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) return null;

  const json = (await res.json()) as {
    fields?: Record<string, Record<string, unknown>>;
  };
  return decodeFirestoreFields(json.fields);
}

function decodeFirestoreFields(
  fields?: Record<string, Record<string, unknown>>
): Record<string, unknown> {
  if (!fields) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if ('stringValue' in v) out[k] = v.stringValue;
    else if ('integerValue' in v) out[k] = Number(v.integerValue);
    else if ('doubleValue' in v) out[k] = Number(v.doubleValue);
    else if ('booleanValue' in v) out[k] = Boolean(v.booleanValue);
    else if ('timestampValue' in v) out[k] = v.timestampValue;
    else if ('nullValue' in v) out[k] = null;
  }
  return out;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentification Firebase requise.' });
    return;
  }
  const cfg = loadFirebaseConfig();
  verifyFirebaseIdToken(token, { projectId: cfg.projectId })
    .then(async (user) => {
      // Enrich role/admin status safely from user's own readable Firestore docs
      try {
        const [adminDoc, userDoc] = await Promise.all([
          fetchFirestoreDocAsUser('admins', user.uid, token),
          fetchFirestoreDocAsUser('users', user.uid, token),
        ]);
        if (adminDoc && user.emailVerified) {
          user.isAdmin = true;
          user.role = 'admin';
        } else if (!user.isAdmin && userDoc && typeof userDoc.role === 'string') {
          user.role = normalizeRole(userDoc.role);
        }
      } catch {
        // Proceed with verified token baseline claims
      }
      req.authUser = user;
      next();
    })
    .catch((err) => {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Jeton Firebase invalide.',
      });
    });
}

export function optionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }
  const cfg = loadFirebaseConfig();
  verifyFirebaseIdToken(token, { projectId: cfg.projectId })
    .then(async (user) => {
      try {
        const userDoc = await fetchFirestoreDocAsUser('users', user.uid, token);
        if (!user.isAdmin && userDoc && typeof userDoc.role === 'string') {
          user.role = normalizeRole(userDoc.role);
        }
      } catch {
        // ignore
      }
      req.authUser = user;
      next();
    })
    .catch(() => {
      next();
    });
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  if (!req.authUser.isAdmin) {
    res.status(403).json({ error: 'Accès réservé aux administrateurs vérifiés.' });
    return;
  }
  next();
}
