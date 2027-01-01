import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createNokaPharmaApp } from '../server/app.ts';
import { NokaPharmaStore } from '../server/store.ts';

function createTempApp(existingStorePath?: string) {
  const dir = existingStorePath
    ? path.dirname(existingStorePath)
    : fs.mkdtempSync(path.join(os.tmpdir(), 'noka-kairo-'));
  const storePath = existingStorePath || path.join(dir, 'store.json');
  const store = new NokaPharmaStore(storePath);
  const { app } = createNokaPharmaApp({ store, isProd: false });
  const server = http.createServer(app);
  return { dir, storePath, store, server };
}

async function requestJson(
  server: http.Server,
  method: 'GET' | 'POST',
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; json: Record<string, unknown> }> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert(addr && typeof addr === 'object');
  const res = await fetch(`http://127.0.0.1:${addr.port}/api/kairo/data`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
  const json = (await res.json()) as Record<string, unknown>;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return { status: res.status, json };
}

describe('GET/POST /api/kairo/data connecteur sécurisé', () => {
  const prevKey = process.env.KAIRO_SYNC_API_KEY;

  afterEach(() => {
    if (prevKey === undefined) {
      delete process.env.KAIRO_SYNC_API_KEY;
    } else {
      process.env.KAIRO_SYNC_API_KEY = prevKey;
    }
  });

  it('retourne 401 si KAIRO_SYNC_API_KEY est absente ou si le jeton Bearer est invalide', async () => {
    delete process.env.KAIRO_SYNC_API_KEY;
    const { dir, server } = createTempApp();
    try {
      const noEnv = await requestJson(server, 'GET', undefined, {
        Authorization: 'Bearer n-importe-quoi',
      });
      assert.equal(noEnv.status, 401);

      process.env.KAIRO_SYNC_API_KEY = 'kairo-test-secret-xyz';

      const noHeader = await requestJson(server, 'GET');
      assert.equal(noHeader.status, 401);

      const wrongToken = await requestJson(server, 'POST', { data: { bandeau: { actif: true } } }, {
        Authorization: 'Bearer mauvais-secret',
      });
      assert.equal(wrongToken.status, 401);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('retourne les données par défaut NokaPharma sur GET et rejette les payloads invalides', async () => {
    process.env.KAIRO_SYNC_API_KEY = 'kairo-test-secret-xyz';
    const auth = { Authorization: 'Bearer kairo-test-secret-xyz' };
    const { dir, server } = createTempApp();
    try {
      const initial = await requestJson(server, 'GET', undefined, auth);
      assert.equal(initial.status, 200);
      assert.equal(initial.json.name, 'NokaPharma');
      const data = initial.json.data as Record<string, unknown>;
      assert(Array.isArray(data.tarifs) && data.tarifs.length > 0);
      assert(Array.isArray(data.promotions));

      const badArray = await requestJson(server, 'POST', { data: [1, 2, 3] }, auth);
      assert.equal(badArray.status, 400);

      const badMissing = await requestJson(server, 'POST', {}, auth);
      assert.equal(badMissing.status, 400);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('nettoie les clés dangereuses et persiste les données entre redémarrages', async () => {
    process.env.KAIRO_SYNC_API_KEY = 'kairo-test-secret-xyz';
    const auth = { Authorization: 'Bearer kairo-test-secret-xyz' };
    const first = createTempApp();
    try {
      const rawBody =
        '{"data":{"tarifs":[{"id":"pro","nom":"Pro","prixMensuel":25000,"devise":"XOF"}],"bandeau":{"actif":true,"texte":"Promo lancement"},"__proto__":{"polluted":true},"constructor":{"bad":1},"prototype":{"bad":2}}}';
      const saveRes = await requestJson(first.server, 'POST', rawBody, auth);
      assert.equal(saveRes.status, 200);
      assert.deepEqual(saveRes.json, {
        ok: true,
        summary: 'Données mises à jour en direct.',
      });

      // Simulate restart with a brand new store & server reading the same file
      const second = createTempApp(first.storePath);
      const readRes = await requestJson(second.server, 'GET', undefined, auth);
      assert.equal(readRes.status, 200);
      assert.equal(readRes.json.name, 'NokaPharma');
      const loaded = readRes.json.data as Record<string, unknown>;
      assert.deepEqual(loaded.bandeau, { actif: true, texte: 'Promo lancement' });
      assert.equal(Object.prototype.hasOwnProperty.call(loaded, '__proto__'), false);
      assert.equal(Object.prototype.hasOwnProperty.call(loaded, 'constructor'), false);
      assert.equal(Object.prototype.hasOwnProperty.call(loaded, 'prototype'), false);
      assert.equal(({} as Record<string, unknown>).polluted, undefined);
    } finally {
      fs.rmSync(first.dir, { recursive: true, force: true });
    }
  });
});
