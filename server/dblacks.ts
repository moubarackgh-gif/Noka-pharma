import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import { ALLOWED_MEDICATION_CATEGORIES } from '../src/shared/apiContracts.ts';
import type { NokaPharmaStore } from './store.ts';

const safeIdRegex = /^[a-zA-Z0-9_-]{1,128}$/;

const dblackSEnvelopeSchema = z.object({
  source: z.string().trim().min(1).max(80).default('DblackS.AI'),
  appName: z.string().trim().min(1).max(80).optional(),
  task: z.string().trim().min(1).max(80),
  payload: z.record(z.string(), z.unknown()).optional().default({}),
  timestamp: z.union([z.string().trim().min(1).max(64), z.number().finite()]).optional(),
});

const addProductPayloadSchema = z.object({
  pharmacyId: z.string().trim().regex(safeIdRegex, 'pharmacyId invalide.'),
  name: z.string().trim().min(2).max(120),
  genericName: z.string().trim().max(120).optional().default(''),
  category: z.enum(ALLOWED_MEDICATION_CATEGORIES).optional().default('Antalgiques'),
  dosage: z.string().trim().max(60).optional().default('Standard'),
  form: z.string().trim().max(60).optional().default('Boîte'),
  priceXof: z.number().finite().min(0).max(50_000_000),
  stockQty: z.number().int().min(0).max(1_000_000),
  lowStockThreshold: z.number().int().min(0).max(100_000).optional().default(10),
  batchNumber: z.string().trim().max(64).optional().default(''),
  expiryDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format attendu : AAAA-MM-JJ.')
    .optional(),
  requiresPrescription: z.boolean().optional().default(false),
  barcode: z.string().trim().max(64).optional(),
});

const registerCustomerPayloadSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(6).max(40),
  email: z.string().trim().email('Adresse email invalide.').max(160).optional(),
  city: z.string().trim().min(2).max(60).optional(),
  address: z.string().trim().max(240).optional(),
  notes: z.string().trim().max(320).optional(),
});

const updateStockPayloadSchema = z
  .object({
    pharmacyId: z.string().trim().regex(safeIdRegex, 'pharmacyId invalide.'),
    medicationId: z.string().trim().regex(safeIdRegex, 'medicationId invalide.').optional(),
    barcode: z.string().trim().min(1).max(64).optional(),
    sku: z.string().trim().min(1).max(64).optional(),
    delta: z.number().int().min(-100_000).max(100_000).optional(),
    newStockQty: z.number().int().min(0).max(1_000_000).optional(),
    reason: z.string().trim().max(200).optional().default('Mise à jour via DblackS.AI'),
  })
  .refine((data) => Boolean(data.medicationId || data.barcode || data.sku), {
    message: 'Fournissez medicationId, barcode ou sku.',
  })
  .refine((data) => data.delta !== undefined || data.newStockQty !== undefined, {
    message: 'Fournissez delta ou newStockQty.',
  });

const SUPPORTED_TASKS = [
  'test_connection',
  'add_product',
  'register_customer',
  'update_stock',
] as const;

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function verifyBearerSecret(req: Request, expectedSecret: string): boolean {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return false;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const provided = match[1].trim();
  if (!provided) return false;

  // Hash both sides to fixed 32-byte SHA-256 digests so timingSafeEqual never leaks length
  const expectedDigest = sha256Buffer(expectedSecret);
  const providedDigest = sha256Buffer(provided);
  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}

function formatZodIssues(err: z.ZodError): Array<{ path: string; message: string }> {
  return err.issues.slice(0, 8).map((issue) => ({
    path: issue.path.join('.') || 'body',
    message: issue.message,
  }));
}

/**
 * Registers the secured POST /api/dblacks webhook endpoint for DblackS.AI automation.
 */
export function registerDblackSRoutes(app: Express, store: NokaPharmaStore): void {
  app.post('/api/dblacks', (req: Request, res: Response) => {
    const configuredSecret = process.env.DBLACKS_WEBHOOK_SECRET?.trim() || '';
    if (!configuredSecret) {
      res.status(503).json({
        ok: false,
        message: 'DBLACKS_WEBHOOK_SECRET non configurée sur le serveur.',
      });
      return;
    }

    if (!verifyBearerSecret(req, configuredSecret)) {
      res.status(401).json({
        ok: false,
        message: 'Non autorisé : en-tête Authorization Bearer absent ou invalide.',
      });
      return;
    }

    const parsedEnvelope = dblackSEnvelopeSchema.safeParse(req.body ?? {});
    if (!parsedEnvelope.success) {
      res.status(400).json({
        ok: false,
        message: 'Format JSON invalide pour /api/dblacks.',
        errors: formatZodIssues(parsedEnvelope.error),
      });
      return;
    }

    const { source, appName, task, payload, timestamp } = parsedEnvelope.data;

    if (task === 'test_connection') {
      res.status(200).json({
        ok: true,
        message: 'NokaPharma connecté !',
      });
      return;
    }

    const receivedAt = new Date().toISOString();
    const eventId = `dbl-${crypto.randomBytes(6).toString('hex')}`;

    if (task === 'add_product') {
      const parsed = addProductPayloadSchema.safeParse(payload);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          task,
          message: 'Données produit invalides.',
          errors: formatZodIssues(parsed.error),
        });
        return;
      }
      store.recordDblackSTask({
        eventId,
        source,
        ...(appName ? { appName } : {}),
        task,
        payload: parsed.data,
        ...(timestamp !== undefined ? { clientTimestamp: timestamp } : {}),
        receivedAt,
        status: 'queued_for_sync',
      });
      res.status(200).json({
        ok: true,
        task,
        message: `Produit « ${parsed.data.name} » validé et enregistré dans la file serveur NokaPharma.`,
        data: {
          eventId,
          status: 'queued_for_sync',
          product: parsed.data,
          receivedAt,
        },
      });
      return;
    }

    if (task === 'register_customer') {
      const parsed = registerCustomerPayloadSchema.safeParse(payload);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          task,
          message: 'Données client invalides.',
          errors: formatZodIssues(parsed.error),
        });
        return;
      }
      store.recordDblackSTask({
        eventId,
        source,
        ...(appName ? { appName } : {}),
        task,
        payload: parsed.data,
        ...(timestamp !== undefined ? { clientTimestamp: timestamp } : {}),
        receivedAt,
        status: 'queued_for_sync',
      });
      res.status(200).json({
        ok: true,
        task,
        message: `Client « ${parsed.data.fullName} » validé et enregistré dans la file serveur NokaPharma.`,
        data: {
          eventId,
          status: 'queued_for_sync',
          customer: parsed.data,
          receivedAt,
        },
      });
      return;
    }

    if (task === 'update_stock') {
      const parsed = updateStockPayloadSchema.safeParse(payload);
      if (!parsed.success) {
        res.status(400).json({
          ok: false,
          task,
          message: 'Données de mise à jour de stock invalides.',
          errors: formatZodIssues(parsed.error),
        });
        return;
      }
      store.recordDblackSTask({
        eventId,
        source,
        ...(appName ? { appName } : {}),
        task,
        payload: parsed.data,
        ...(timestamp !== undefined ? { clientTimestamp: timestamp } : {}),
        receivedAt,
        status: 'queued_for_sync',
      });
      res.status(200).json({
        ok: true,
        task,
        message: 'Mise à jour de stock validée et enregistrée dans la file serveur NokaPharma.',
        data: {
          eventId,
          status: 'queued_for_sync',
          stockUpdate: parsed.data,
          receivedAt,
        },
      });
      return;
    }

    res.status(400).json({
      ok: false,
      task,
      message: `Tâche « ${task} » non prise en charge.`,
      supportedTasks: SUPPORTED_TASKS,
    });
  });
}
