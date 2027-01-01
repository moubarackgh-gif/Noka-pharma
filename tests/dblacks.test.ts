import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createNokaPharmaApp } from '../server/app.ts';
import { NokaPharmaStore } from '../server/store.ts';

function createTempApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noka-dblacks-'));
  const storePath = path.join(dir, 'store.json');
  const store = new NokaPharmaStore(storePath);
  const { app } = createNokaPharmaApp({ store, isProd: false });
  const server = http.createServer(app);
  return { dir, store, server };
}

async function postJson(
  server: http.Server,
  body: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; json: Record<string, unknown> }> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert(addr && typeof addr === 'object');
  const res = await fetch(`http://127.0.0.1:${addr.port}/api/dblacks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as Record<string, unknown>;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return { status: res.status, json };
}

describe('POST /api/dblacks webhook sécurisé', () => {
  const prevSecret = process.env.DBLACKS_WEBHOOK_SECRET;

  afterEach(() => {
    if (prevSecret === undefined) {
      delete process.env.DBLACKS_WEBHOOK_SECRET;
    } else {
      process.env.DBLACKS_WEBHOOK_SECRET = prevSecret;
    }
  });

  it('retourne 503 si DBLACKS_WEBHOOK_SECRET n’est pas configurée', async () => {
    delete process.env.DBLACKS_WEBHOOK_SECRET;
    const { dir, server } = createTempApp();
    try {
      const res = await postJson(server, {
        source: 'DblackS.AI',
        appName: 'NokaPharma',
        task: 'test_connection',
        payload: {},
      });
      assert.equal(res.status, 503);
      assert.equal(res.json.ok, false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('retourne 401 si le header Authorization Bearer est absent ou invalide', async () => {
    process.env.DBLACKS_WEBHOOK_SECRET = 'super-secret-test-token-12345';
    const { dir, server } = createTempApp();
    try {
      const missing = await postJson(server, {
        source: 'DblackS.AI',
        task: 'test_connection',
        payload: {},
      });
      assert.equal(missing.status, 401);
      assert.equal(missing.json.ok, false);

      const wrong = await postJson(
        server,
        { source: 'DblackS.AI', task: 'test_connection', payload: {} },
        { Authorization: 'Bearer mauvais-jeton' }
      );
      assert.equal(wrong.status, 401);
      assert.equal(wrong.json.ok, false);

      const wrongScheme = await postJson(
        server,
        { source: 'DblackS.AI', task: 'test_connection', payload: {} },
        { Authorization: 'Basic super-secret-test-token-12345' }
      );
      assert.equal(wrongScheme.status, 401);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('répond { ok: true, message: "NokaPharma connecté !" } pour task=test_connection', async () => {
    process.env.DBLACKS_WEBHOOK_SECRET = 'super-secret-test-token-12345';
    const { dir, server } = createTempApp();
    try {
      const res = await postJson(
        server,
        {
          source: 'DblackS.AI',
          appName: 'NokaPharma',
          task: 'test_connection',
          payload: {},
          timestamp: new Date().toISOString(),
        },
        { Authorization: 'Bearer super-secret-test-token-12345' }
      );
      assert.equal(res.status, 200);
      assert.deepEqual(res.json, { ok: true, message: 'NokaPharma connecté !' });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('valide les payloads avec zod et enregistre add_product, register_customer et update_stock', async () => {
    process.env.DBLACKS_WEBHOOK_SECRET = 'super-secret-test-token-12345';
    const authHeaders = { Authorization: 'Bearer super-secret-test-token-12345' };
    const { dir, store, server } = createTempApp();
    try {
      // Invalid product (negative price)
      const badProd = await postJson(
        server,
        {
          source: 'DblackS.AI',
          appName: 'NokaPharma',
          task: 'add_product',
          payload: { pharmacyId: 'ph-1', name: 'Paracétamol', priceXof: -100, stockQty: 10 },
        },
        authHeaders
      );
      assert.equal(badProd.status, 400);
      assert.equal(badProd.json.ok, false);

      // Valid add_product
      const prod = await postJson(
        server,
        {
          source: 'DblackS.AI',
          appName: 'NokaPharma',
          task: 'add_product',
          payload: {
            pharmacyId: 'ph-cotonou-1',
            name: 'Paracétamol 500 mg',
            priceXof: 500,
            stockQty: 40,
            expiryDate: '2028-06-30',
          },
          timestamp: '2026-12-23T10:30:00Z',
        },
        authHeaders
      );
      assert.equal(prod.status, 200);
      assert.equal(prod.json.ok, true);

      // Valid register_customer
      const cust = await postJson(
        server,
        {
          source: 'DblackS.AI',
          appName: 'NokaPharma',
          task: 'register_customer',
          payload: {
            fullName: 'Aïcha Mensah',
            phone: '+22997001122',
            city: 'Cotonou',
          },
        },
        authHeaders
      );
      assert.equal(cust.status, 200);
      assert.equal(cust.json.ok, true);

      // Invalid update_stock (no delta or newStockQty)
      const badStock = await postJson(
        server,
        {
          source: 'DblackS.AI',
          appName: 'NokaPharma',
          task: 'update_stock',
          payload: { pharmacyId: 'ph-cotonou-1', medicationId: 'med-1' },
        },
        authHeaders
      );
      assert.equal(badStock.status, 400);

      // Valid update_stock
      const stock = await postJson(
        server,
        {
          source: 'DblackS.AI',
          appName: 'NokaPharma',
          task: 'update_stock',
          payload: {
            pharmacyId: 'ph-cotonou-1',
            medicationId: 'med-1',
            delta: 12,
            reason: 'Réassort fournisseur',
          },
        },
        authHeaders
      );
      assert.equal(stock.status, 200);
      assert.equal(stock.json.ok, true);

      // Unknown task
      const unknown = await postJson(
        server,
        {
          source: 'DblackS.AI',
          task: 'delete_everything',
          payload: {},
        },
        authHeaders
      );
      assert.equal(unknown.status, 400);
      assert.equal(unknown.json.ok, false);

      // Confirm 3 valid tasks persisted atomically
      const saved = store.listDblackSTasks();
      assert.equal(saved.length, 3);
      assert.equal(saved[0].task, 'update_stock');
      assert.equal(saved[1].task, 'register_customer');
      assert.equal(saved[2].task, 'add_product');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
