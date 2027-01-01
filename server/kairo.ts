import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { SUGGESTED_DEFAULT_PLANS } from '../src/lib/plans.ts';
import type { NokaPharmaStore } from './store.ts';

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEPTH = 10;
const MAX_ARRAY_LENGTH = 200;
const MAX_SERIALIZED_BYTES = 256 * 1024;

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function isAuthorized(req: Request): boolean {
  const configuredKey = (process.env.KAIRO_SYNC_API_KEY || '').trim();
  const header = req.headers.authorization || '';
  if (!configuredKey || typeof header !== 'string') return false;
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : '';
  if (!token) return false;
  // Hash both sides to fixed 32-byte SHA-256 digests so timingSafeEqual never leaks length
  return crypto.timingSafeEqual(sha256Buffer(token), sha256Buffer(configuredKey));
}

function cleanData(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH || value === null || value === undefined) return value ?? null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value !== 'object') return null;

  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_LENGTH).map((v) => cleanData(v, depth + 1));
  }

  const out: Record<string, unknown> = Object.create(null);
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (!BLOCKED_KEYS.has(k) && v !== undefined) {
      out[k] = cleanData(v, depth + 1);
    }
  }
  return { ...out };
}

function buildDefaultKairoData(): Record<string, unknown> {
  return {
    tarifs: SUGGESTED_DEFAULT_PLANS.map((plan) => ({
      id: plan.id,
      nom: plan.name,
      prixMensuel: plan.monthlyPriceXof,
      prixAnnuel: plan.annualPriceXof,
      devise: plan.currency,
      actif: plan.active,
    })),
    promotions: [{ code: 'BIENVENUE', reductionPct: 10, active: false }],
    bandeau: { actif: false, texte: '' },
  };
}

/**
 * Registers GET/POST /api/kairo/data for Kairo data-only sync
 * (protected by constant-time Bearer KAIRO_SYNC_API_KEY verification).
 */
export function registerKairoRoutes(app: Express, store: NokaPharmaStore): void {
  app.get('/api/kairo/data', (req: Request, res: Response) => {
    if (!isAuthorized(req)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const stored = store.getKairoConfig();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      name: 'NokaPharma',
      data: stored ?? buildDefaultKairoData(),
    });
  });

  app.post('/api/kairo/data', (req: Request, res: Response) => {
    if (!isAuthorized(req)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const incoming = req.body?.data;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      res.status(400).json({ error: 'Objet JSON attendu dans data.' });
      return;
    }
    const cleaned = cleanData(incoming) as Record<string, unknown>;
    let serializedBytes = 0;
    try {
      serializedBytes = Buffer.byteLength(JSON.stringify(cleaned), 'utf8');
    } catch {
      res.status(400).json({ error: 'Données JSON invalides.' });
      return;
    }
    if (serializedBytes > MAX_SERIALIZED_BYTES) {
      res.status(413).json({ error: 'Charge utile trop volumineuse (max 256 Ko).' });
      return;
    }
    store.saveKairoConfig(cleaned);
    res.json({ ok: true, summary: 'Données mises à jour en direct.' });
  });
}
