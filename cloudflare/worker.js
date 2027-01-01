const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((v) => v.trim()).filter(Boolean);
  const allowOrigin = allowed.includes(origin) ? origin : (allowed.length === 0 ? "*" : "null");
  return {
    "access-control-allow-origin": allowOrigin,
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "access-control-allow-headers": "Content-Type, Authorization, Idempotency-Key",
    "vary": "Origin",
  };
}

async function health(env) {
  try {
    const row = await env.DB.prepare("SELECT COUNT(*) AS table_count FROM sqlite_master WHERE type = 'table'").first();
    return json({
      ok: true,
      service: "noka-pharma-api",
      runtime: "cloudflare-workers",
      database: "connected",
      tables: Number(row?.table_count || 0),
      paymentProvider: "SasPay",
    });
  } catch {
    return json({ ok: false, service: "noka-pharma-api", database: "unavailable" }, 503);
  }
}

async function createSasPayCheckout(request, env) {
  if (!env.SASPAY_SECRET_KEY) {
    return json({ ok: false, error: "SasPay n'est pas encore configuré côté serveur." }, 503);
  }

  let input;
  try {
    input = await request.json();
  } catch {
    return json({ ok: false, error: "Corps JSON invalide." }, 400);
  }

  const amount = Number(input.amount);
  const email = String(input.customer_email || "").trim();
  const name = String(input.customer_name || "").trim();
  if (!Number.isFinite(amount) || amount < 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name) {
    return json({ ok: false, error: "Montant, adresse e-mail ou nom du client invalide." }, 400);
  }

  const idempotencyKey = request.headers.get("Idempotency-Key") || crypto.randomUUID();
  const origin = new URL(request.url).origin;
  const upstream = await fetch("https://api.saspay.me/api/v1/checkout-sessions/", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.SASPAY_SECRET_KEY}`,
      "content-type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({
      amount: amount.toFixed(2),
      currency: "XOF",
      description: String(input.description || "Paiement Noka Pharma").slice(0, 180),
      customer_email: email,
      customer_name: name,
      return_url: String(input.return_url || `${origin}/payment/return`),
    }),
  });

  const text = await upstream.text();
  let result;
  try { result = JSON.parse(text); } catch { result = { message: "Réponse SasPay illisible." }; }
  return json({ ok: upstream.ok, provider: "SasPay", data: result }, upstream.status);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === "/api/health" && request.method === "GET") {
      const response = await health(env);
      const headers = new Headers(response.headers);
      for (const [key, value] of Object.entries(cors)) headers.set(key, value);
      return new Response(response.body, { status: response.status, headers });
    }

    if (url.pathname === "/api/payments/saspay/checkout" && request.method === "POST") {
      const response = await createSasPayCheckout(request, env);
      const headers = new Headers(response.headers);
      for (const [key, value] of Object.entries(cors)) headers.set(key, value);
      return new Response(response.body, { status: response.status, headers });
    }

    if (url.pathname.startsWith("/api/")) {
      return json({ ok: false, error: "Route API non encore migrée vers Cloudflare." }, 501, cors);
    }

    if (env.ASSETS) return env.ASSETS.fetch(request);
    return json({ ok: false, error: "Frontend non déployé." }, 503, cors);
  },
};
