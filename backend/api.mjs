import {validPhoto,readCloudBody} from "./photos.mjs";
import siteConfig from "../lib/site-config.json" with { type: "json" };
// The site's own backend (backend contract: WORKER_REQUIRED). The free try-on
// runs entirely in the visitor's browser and makes no network call; these
// routes serve the paid cloud lane (one FASHN tryon v1.6 run per use, metered
// per tier), the site's own Google sign-in, the payment endpoints and the
// contact form's storage. Every key is read from the environment: a key the
// owner has not connected answers its contract state (503 …_not_connected /
// 409 google_auth_not_configured), never a placeholder.

const SESSION_COOKIE = "shipsite_session";
const SESSION_HINT_COOKIE = "shipsite_session_hint";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SUBSCRIPTION_TIERS = new Set(["plus", "plus-annual", "pro", "pro-annual"]);
const PACK_TIER = "pack-20";
const CHECKOUT_PLANS = new Set(["plus", "plus-annual", "pro", "pro-annual", "pack-20"]);
// Same seed as migrations/0001_init.sql; used only when DB has no rows yet.
const FALLBACK_ALLOWANCES = { free: 0, plus: 40, "plus-annual": 40, pro: 100, "pro-annual": 100, "pack-20": 20 };
const FALLBACK_PRICES = { free: 0, plus: 9, "plus-annual": 90, pro: 19, "pro-annual": 200, "pack-20": 6 };

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" } });
const wantsHtml = (request) => (request.headers.get("Accept") ?? "").includes("text/html");

function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0) {
      try { out[part.slice(0, at).trim()] = decodeURIComponent(part.slice(at + 1).trim()); } catch { out[part.slice(0, at).trim()] = part.slice(at + 1).trim(); }
    }
  }
  return out;
}

async function readJson(request) {
  try { const body = await request.text(); return body ? JSON.parse(body) : {}; } catch { return null; }
}

const currentPeriod = (now = new Date()) => now.toISOString().slice(0, 7);
function nextResetIso(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}
const normalizedTier = (raw) => (raw === "plus-annual" ? "plus" : raw === "pro-annual" ? "pro" : raw);

async function currentSession(env, request) {
  const id = parseCookies(request.headers.get("Cookie"))[SESSION_COOKIE];
  if (!id || !env.DB) return null;
  const row = await env.DB.prepare("SELECT id, google_sub, email, created_at, expires_at FROM sessions WHERE id = ?").bind(id).first();
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
    return null;
  }
  return row;
}

async function tierForEmail(env, email) {
  if (!env.DB) return "free";
  const row = await env.DB.prepare("SELECT tier FROM orders WHERE buyer_email = ? AND status = 'paid' ORDER BY created_at DESC LIMIT 1").bind(email).first();
  return row?.tier ?? "free";
}

async function allowanceFor(env, tier) {
  if (env.DB) {
    const row = await env.DB.prepare("SELECT metered_units_per_month FROM plans_allowances WHERE tier = ?").bind(tier).first();
    if (row) return row.metered_units_per_month;
  }
  return FALLBACK_ALLOWANCES[tier] ?? 0;
}

async function priceFor(env, tier) {
  if (env.DB) {
    const row = await env.DB.prepare("SELECT price_usd FROM plans_allowances WHERE tier = ?").bind(tier).first();
    if (row) return row.price_usd;
  }
  return FALLBACK_PRICES[tier] ?? 0;
}

async function remainingFor(env, email) {
  const month = currentPeriod();
  const rows = (await env.DB.prepare(`SELECT tier, count(*) AS n FROM orders
    WHERE buyer_email=? AND status='paid' GROUP BY tier ORDER BY max(rowid) DESC`).bind(email).all()).results;
  const sub = rows.find(r => SUBSCRIPTION_TIERS.has(r.tier))?.tier;
  const packs = rows.find(r => r.tier === PACK_TIER)?.n ?? 0;
  async function used(period) {
    const row = await env.DB.prepare(`SELECT (SELECT count(*) FROM cloud_jobs
      WHERE email=?1 AND period=?2 AND state='completed') + COALESCE((SELECT cloud_tryons_used
      FROM usage_counters WHERE account_email=?1 AND period_month=?2),0) AS n`).bind(email,period).first();
    return row.n;
  }
  const monthly = sub ? Math.max(0, await allowanceFor(env,sub) - await used(month)) : 0;
  const bank = packs ? Math.max(0, packs * await allowanceFor(env,PACK_TIER) - await used('pack')) : 0;
  const rawTier = sub || (packs ? PACK_TIER : 'free');
  return {tier:normalizedTier(rawTier),rawTier,credits:monthly+bank,period:monthly ? month : 'pack',resetsOn:sub ? nextResetIso() : null};
}

function paymentSecretKey(env) {
  return String(env.SHIPSITE_ENVIRONMENT) === "preview" ? env.PAYMENT_TEST_SECRET_KEY : env.PAYMENT_SECRET_KEY;
}

async function stripeRequest(key, path, body) {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key}`, ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: body ? new URLSearchParams(body).toString() : undefined,
  });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, data };
}

async function fashnRequest(env, path, body) {
  const response = await fetch(`https://api.fashn.ai/v1/${path}`, {
    redirect: "manual", signal: AbortSignal.timeout(30000),
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${env.FASHN_API_KEY.trim()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status >= 300 && response.status < 400) throw new Error("Unexpected FASHN redirect");
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, data };
}

async function hmacKey(env) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(String(env.GOOGLE_CLIENT_SECRET ?? "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function signState(env, data) {
  const payload = b64url(new TextEncoder().encode(JSON.stringify(data)));
  const sig = b64url(new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(env), new TextEncoder().encode(payload))));
  return `${payload}.${sig}`;
}

async function readState(env, state) {
  if (typeof state !== "string" || !state.includes(".")) return null;
  const [payload, sig] = state.split(".");
  const expected = b64url(new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(env), new TextEncoder().encode(payload))));
  if (expected !== sig) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
    if (!data || typeof data.exp !== "number" || data.exp < Date.now()) return null;
    return data;
  } catch { return null; }
}

function decodeJwtPayload(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part + "===".slice(0, (4 - (part.length % 4)) % 4)));
  } catch { return null; }
}

function sanitizeReturnTo(value) {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : "";
}

// ── auth ────────────────────────────────────────────────────────────────

async function handleGoogleStart(request, env) {
  const configured = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const origin = new URL(request.url).origin;
  if (!configured) {
    if (wantsHtml(request)) return new Response(null, { status: 302, headers: { Location: `${origin}/?sign_in=google_auth_not_configured` } });
    return json({ error: "google_auth_not_configured", detail: "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set; connect them in Studio" }, 409);
  }
  const returnTo = sanitizeReturnTo(new URL(request.url).searchParams.get("return_to"));
  const state = await signState(env, { exp: Date.now() + 10 * 60 * 1000, returnTo });
  const redirect = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  redirect.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  redirect.searchParams.set("redirect_uri", `${origin}/api/auth/google/callback`);
  redirect.searchParams.set("response_type", "code");
  redirect.searchParams.set("scope", "openid email profile");
  redirect.searchParams.set("state", state);
  return new Response(null, { status: 302, headers: { Location: redirect.toString() } });
}

async function handleGoogleCallback(request, env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.DB) {
    return json({ error: "google_auth_not_configured", detail: "Google sign-in is not configured for this site" }, 409);
  }
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const stateData = await readState(env, url.searchParams.get("state"));
  if (!code) return json({ error: "invalid_request", detail: "the callback carries no code parameter" }, 400);
  if (!stateData) return json({ error: "invalid_state", detail: "the sign-in state did not verify" }, 400);
  const token = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${url.origin}/api/auth/google/callback`,
      grant_type: "authorization_code",
    }),
  });
  if (!token.ok) return json({ error: "google_exchange_failed", detail: `the token endpoint answered ${token.status}` }, 502);
  const tokenData = await token.json().catch(() => ({}));
  const payload = typeof tokenData.id_token === "string" ? decodeJwtPayload(tokenData.id_token) : null;
  if (!payload?.email || !payload?.sub) return json({ error: "google_exchange_failed", detail: "the id token carried no verified email" }, 502);
  const now = Date.now();
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO sessions (id, google_sub, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").bind(id, payload.sub, payload.email, now, now + SESSION_TTL_MS).run();
  const headers = new Headers();
  headers.append("Set-Cookie", `${SESSION_COOKIE}=${id}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`);
  headers.append("Set-Cookie", `${SESSION_HINT_COOKIE}=1; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`);
  headers.set("Location", stateData.returnTo ? `${url.origin}${stateData.returnTo}` : `${url.origin}/`);
  return new Response(null, { status: 303, headers });
}

async function handleMe(request, env) {
  const session = await currentSession(env, request);
  if (!session) return json({ error: "unauthorized" }, 401);
  const rawTier = await tierForEmail(env, session.email);
  const tier = normalizedTier(rawTier);
  return json({
    signed_in: true,
    signedIn: true,
    email: session.email,
    tier,
    plan: tier,
    user: { email: session.email, name: null, picture: null },
    subscription: SUBSCRIPTION_TIERS.has(rawTier),
  });
}

async function handleLogout(request, env) {
  const id = parseCookies(request.headers.get("Cookie"))[SESSION_COOKIE];
  if (env.DB && id) await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
  const headers = new Headers();
  headers.append("Set-Cookie", `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`);
  headers.append("Set-Cookie", `${SESSION_HINT_COOKIE}=; SameSite=Lax; Path=/; Max-Age=0`);
  if (wantsHtml(request) && (request.headers.get("x-requested-with") ?? "").toLowerCase() !== "fetch") {
    headers.set("Location", `${new URL(request.url).origin}/`);
    return new Response(null, { status: 303, headers });
  }
  return json({ signed_in: false, signedIn: false }, { headers: new Headers() });
}

// ── restore purchase ────────────────────────────────────────────────────
// A guest who bought on one device gets the same entitlement back on
// another: this route sends them through Google sign-in — the only identity
// the site verifies — and then matches the session's email against paid
// orders server-side. Nothing is granted here or from any return URL;
// entitlements stay granted by the payment webhook alone. This route only
// reads and redirects to a page whose header already shows the tier.
async function handleRestore(request, env) {
  const origin = new URL(request.url).origin;
  const session = await currentSession(env, request);
  if (!session) {
    return Response.redirect(`${origin}/api/auth/google/start?return_to=${encodeURIComponent("/?restored=check")}`, 302);
  }
  const rawTier = await tierForEmail(env, session.email);
  const tier = normalizedTier(rawTier);
  return Response.redirect(`${origin}${tier !== "free" ? `/?restored=${encodeURIComponent(tier)}` : "/?restored=none"}`, 302);
}

// ── tryon cloud lane ────────────────────────────────────────────────────

async function handleTryonCloud(request, env) {
  const session = await currentSession(env, request);
  if (!session) return json({error:'unauthorized'},401);
  if (!env.FASHN_API_KEY?.trim()) return json({error:'api_key_missing'},503);
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json({error:'forbidden'},403);
  const body = await readCloudBody(request);
  const token = body?.job_id;
  if (typeof token !== 'string' || !/^[a-f0-9-]{36}$/.test(token)) return json({error:'invalid_request'},400);
  const {email} = session;
  const db = env.DB;
  const query = (sql,...args) => db.prepare(sql).bind(...args,email,token);
  const key = ' WHERE email=? AND token=?';
  const active = key + " AND state='pending'";
  const lookup = () => query('SELECT state,prediction FROM cloud_jobs'+key).first();
  const waiting = () => json({status:'processing',job_id:token},202);
  const failed = async () => {
    await query("UPDATE cloud_jobs SET state='failed'"+active).run();
    return json({status:'failed',error:'cloud_failed'},502);
  };
  await db.prepare("UPDATE cloud_jobs SET state='failed' WHERE email=? AND state='pending' AND started<?").bind(email,Date.now()-600000).run();
  let job = await lookup();
  if (!job) {
    const {model_image,garment_image} = body;
    if (!model_image && !garment_image) return json({error:'not_found'},404);
    if (!validPhoto(model_image) || !validPhoto(garment_image)) return json({error:'invalid_photo'},400);
    // A single pending slot serializes quota decisions across tabs and retries.
    const claim = await db.prepare(`INSERT OR IGNORE INTO cloud_jobs(email,token,period,state,started)
      VALUES(?,?,'','pending',?)`).bind(email,token,Date.now()).run();
    if (!claim.meta.changes) return await lookup() ? waiting() : json({error:'busy'},409);
    const balance = await remainingFor(env,email);
    if (!balance.credits) {
      await query('DELETE FROM cloud_jobs'+active).run();
      return json({error:'no_credits'},402);
    }
    try {
      const run = await fashnRequest(env,'run',{model_name:'tryon-v1.6',inputs:{model_image,garment_image,return_base64:true,output_format:'jpeg'}});
      const id = run.data?.id;
      if (!run.ok || typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(id)) return failed();
      await query('UPDATE cloud_jobs SET prediction=?,period=?'+active,id,balance.period).run();
      return waiting();
    } catch { return failed(); }
  }
  if (job.state==='failed') return json({status:'failed'},502);
  if (!job.prediction) return waiting();
  let poll;
  try { poll = await fashnRequest(env,'status/'+job.prediction); }
  catch { return waiting(); }
  if (poll.status===429 || poll.status>=500) return waiting();
  if (!poll.ok || ['failed','canceled','cancelled'].includes(poll.data?.status)) return failed();
  if (poll.data?.status!=='completed') return waiting();
  const image = poll.data.output?.[0];
  if (!validPhoto(image)) return failed();
  await query("UPDATE cloud_jobs SET state='completed'"+active).run();
  job = await lookup();
  if (job.state!=='completed') return failed();
  return json({job_id:token,status:'completed',image,credits_remaining:(await remainingFor(env,email)).credits});
}

async function handleRemaining(request, env) {
  const session = await currentSession(env, request);
  if (!session) return json({ error: "unauthorized" }, 401);
  const credits = await remainingFor(env, session.email);
  return json({ available: !!env.FASHN_API_KEY?.trim(), tier: credits.tier, credits_remaining: credits.credits, resets_on: credits.resetsOn });
}

// ── payments ────────────────────────────────────────────────────────────

async function handleCheckout(request, env, url) {
  if (!env.SHIPSITE_PROJECT_ID) return json({ error: "payment_not_connected" }, 503);
  if (!siteConfig.publicSalesAllowed) return json({ error: "sales_paused" }, 403);
  const key = paymentSecretKey(env);
  if (!key) return json({ error: "payment_not_connected", detail: "no payment key is connected for this environment" }, 503);
  const plan = url.searchParams.get("plan") ?? "";
  if (!CHECKOUT_PLANS.has(plan)) return json({ error: "invalid_plan", detail: "plan must be one of plus, plus-annual, pro, pro-annual, pack-20" }, 400);
  const interval = plan === PACK_TIER ? "none" : plan.endsWith("-annual") ? "year" : "month";
  if ([...url.searchParams.getAll("interval"), ...url.searchParams.getAll("period")].some(value => value !== interval)) return json({ error: "invalid_interval" }, 400);
  const priceId = env[`PAYMENT_PRICE_${plan.toUpperCase().replace(/-/g, "_")}`];
  if (!priceId) return json({ error: "payment_not_connected", detail: `no price is configured for ${plan}; sales are paused` }, 503);
  const origin = url.origin;
  const body = {
    mode: plan === PACK_TIER ? "payment" : "subscription",
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": 1,
    success_url: `${origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/pricing/?checkout=canceled&plan=${plan}`,
    "metadata[shipsite_project_id]": env.SHIPSITE_PROJECT_ID,
    "metadata[shipsite_tier_id]": plan,
  };
  if (plan !== PACK_TIER) body["subscription_data[metadata][shipsite_tier_id]"] = plan;
  const result = await stripeRequest(key, "checkout/sessions", body);
  if (!result.ok || !result.data?.url) return json({ error: "payment_not_connected", detail: `the payment provider refused the session: ${result.data?.error?.message ?? result.status}` }, 503);
  if (wantsHtml(request)) return Response.redirect(result.data.url, 303);
  return json({ checkout_url: result.data.url });
}

async function handlePayReturn(request, env, url) {
  const sessionId = url.searchParams.get("session_id") ?? "";
  let status = "unknown";
  let plan = null;
  if (env.DB && sessionId) {
    const row = await env.DB.prepare("SELECT tier, status FROM orders WHERE stripe_session_id = ?").bind(sessionId).first();
    if (row) { status = row.status; plan = row.tier; }
  }
  if (wantsHtml(request)) {
    const target = new URL("/", url.origin);
    target.searchParams.set("payment", status);
    if (plan) target.searchParams.set("plan", plan);
    return new Response(null, { status: 303, headers: { Location: target.toString() } });
  }
  if (!env.DB || !sessionId) return json({ status, plan });
  if (status === "unknown") return json({ error: "session_not_found", detail: "no order carries this checkout session id" }, 404);
  return json({ status, plan });
}

async function applyPaymentEvent(env, event) {
  if (!env.DB || !event?.type) return;
  const object = event.data?.object ?? {};
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const tier = object.metadata?.shipsite_tier_id ?? object.client_reference_id ?? null;
    const email = object.customer_details?.email ?? object.customer_email ?? null;
    if (!tier || !email) return;
    const billing = object.mode === "payment" ? "one-time" : String(tier).endsWith("-annual") ? "year" : "month";
    await env.DB.prepare(
      "INSERT INTO orders (id, stripe_session_id, buyer_email, tier, billing_period, status, created_at) VALUES (?, ?, ?, ?, ?, 'paid', ?) ON CONFLICT(stripe_session_id) DO NOTHING"
    ).bind(crypto.randomUUID(), object.id, email, tier, billing, Date.now()).run();
  } else if (event.type === "charge.refunded") {
    const sessionId = object.checkout_session?.id ?? null;
    if (sessionId) await env.DB.prepare("UPDATE orders SET status = 'refunded' WHERE stripe_session_id = ?").bind(sessionId).run();
  }
}

async function handleWebhook(request, env) {
  const signature = request.headers.get("stripe-signature") ?? "";
  const payload = await request.text();
  if (!signature) return json({ error: "invalid_signature", detail: "the call carries no stripe-signature header" }, 400);
  const key = paymentSecretKey(env);
  let event = null;
  if (env.PAYMENT_WEBHOOK_SECRET) {
    const parts = Object.fromEntries(signature.split(",").map((part) => part.split("=")));
    if (!parts.t || !parts.v1) return json({ error: "invalid_signature" }, 400);
    const keyMaterial = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.PAYMENT_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const mac = await crypto.subtle.sign("HMAC", keyMaterial, new TextEncoder().encode(`${parts.t}.${payload}`));
    const expected = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (expected !== parts.v1) return json({ error: "invalid_signature", detail: "the signature does not match the payload" }, 400);
    try { event = JSON.parse(payload); } catch { return json({ error: "invalid_payload" }, 400); }
  } else if (key) {
    // No signing secret on the Worker: authenticate by re-reading the event
    // from the provider itself, so an unsigned body can never write orders.
    let id = null;
    try { id = JSON.parse(payload)?.id ?? null; } catch { /* fall through */ }
    if (!id) return json({ error: "invalid_payload" }, 400);
    const result = await stripeRequest(key, `events/${encodeURIComponent(String(id))}`);
    if (!result.ok) return json({ error: "invalid_signature", detail: "the provider has no such event" }, 400);
    event = result.data;
  } else {
    return json({ error: "payment_not_connected", detail: "no payment key is connected for this environment" }, 503);
  }
  await applyPaymentEvent(env, event);
  return json({ received: true });
}

async function handlePortal(request, env) {
  const origin = new URL(request.url).origin;
  // A plain link opens this route in the browser: answer with a redirect, not JSON.
  const browser = wantsHtml(request) && (request.headers.get("x-requested-with") ?? "").toLowerCase() !== "fetch";
  const session = await currentSession(env, request);
  if (!session) {
    if (browser) return Response.redirect(`${origin}/api/auth/google/start?return_to=${encodeURIComponent("/pricing/")}`, 302);
    return json({ error: "unauthorized" }, 401);
  }
  const key = paymentSecretKey(env);
  if (!key) {
    if (browser) return Response.redirect(`${origin}/pricing/?billing=portal_unavailable`, 303);
    return json({ error: "payment_not_connected", detail: "no payment key is connected for this environment" }, 503);
  }
  const lookedUp = await stripeRequest(key, `customers?email=${encodeURIComponent(session.email)}&limit=1`);
  const customer = lookedUp.data?.data?.[0]?.id;
  if (!customer) {
    if (browser) return Response.redirect(`${origin}/pricing/?billing=no_customer`, 303);
    return json({ error: "payment_not_connected", detail: "no billing customer exists for this account yet" }, 503);
  }
  const portal = await stripeRequest(key, "billing_portal/sessions", { customer, return_url: `${origin}/` });
  if (!portal.ok || !portal.data?.url) {
    if (browser) return Response.redirect(`${origin}/pricing/?billing=portal_unavailable`, 303);
    return json({ error: "payment_not_connected", detail: `the provider refused the portal session: ${portal.data?.error?.message ?? portal.status}` }, 503);
  }
  if (browser) return Response.redirect(portal.data.url, 303);
  return json({ portal_url: portal.data.url });
}

async function handlePayPlan(request, env) {
  const session = env.DB ? await currentSession(env, request) : null;
  const mine = session ? await remainingFor(env, session.email) : null;
  const tier = mine?.tier ?? "free";
  let plans = [];
  if (env.DB) {
    const rows = await env.DB.prepare("SELECT tier, metered_units_per_month, price_usd FROM plans_allowances").all();
    plans = (rows.results ?? []).map((row) => ({ tier: row.tier, metered_units_per_month: row.metered_units_per_month, price_usd: row.price_usd }));
    const order = ["free", "plus", "plus-annual", "pro", "pro-annual", "pack-20"];
    plans.sort((a, b) => order.indexOf(a.tier) - order.indexOf(b.tier));
  }
  if (!plans.length) {
    plans = Object.keys(FALLBACK_ALLOWANCES).map((name) => ({ tier: name, metered_units_per_month: FALLBACK_ALLOWANCES[name], price_usd: FALLBACK_PRICES[name] }));
  }
  plans = plans.map(plan => ({ ...plan, limits: {
    metered_units_per_month: plan.metered_units_per_month,
    unlimited_local_tryons: true,
  } }));
  const limits = plans.find(plan => plan.tier === tier)?.limits ?? {
    metered_units_per_month: FALLBACK_ALLOWANCES[tier] ?? 0, unlimited_local_tryons: true,
  };
  return json({
    tier,
    plan: tier,
    paid: tier !== "free",
    limits,
    ...(mine ? { credits_remaining: mine.credits } : {}),
    metered_units_per_month: limits.metered_units_per_month,
    plans,
  });
}

// GET /api/pay/status: one JSON answer about the payment setup, as
// owner-accounts.md defines it — whether the key this environment's checkout
// charges with is bound, its mode read from the key itself, this project's id
// and the product ids tagged shipsite_project_id for this site. No key means
// keysBound:false, mode "test" and no products: nothing can be charged.
async function handlePayStatus(request, env) {
  const key = paymentSecretKey(env);
  const boundKey = typeof key === "string" ? key : "";
  const keysBound = boundKey.length > 0;
  const mode = /^(?:sk|rk)_live_/.test(boundKey) ? "live" : "test";
  const project = env.SHIPSITE_PROJECT_ID;
  const products = {};
  if (keysBound) {
    const listed = await stripeRequest(boundKey, "products?active=true&limit=100");
    for (const product of listed.data?.data ?? []) {
      const tier = product?.metadata?.shipsite_tier_id ?? "";
      if (product?.metadata?.shipsite_project_id === project && tier) products[tier] = product.id;
    }
  }
  return json({ keysBound, mode, project, products });
}

// ── contact ─────────────────────────────────────────────────────────────

async function handleContact(request, env) {
  const body = await readJson(request);
  if (!body) return json({ error: "invalid_request", detail: "the body must be JSON" }, 400);
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!message || message.length > 10000) return json({ error: "invalid_request", detail: "write a message first" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "invalid_request", detail: "add a valid email so we can reply" }, 400);
  const now = Date.now();
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM shipsite_contact_messages WHERE email = ? AND (CASE WHEN typeof(created_at) = 'text' THEN unixepoch(created_at)*1000 ELSE created_at END) > ?").bind(email, now - 10 * 60 * 1000).first();
  if ((recent?.n ?? 0) >= 3) return json({ error: "rate_limited", detail: "too many messages from this address just now; try again later" }, 429);
  const id = "msg_" + crypto.randomUUID().replaceAll("-", "").slice(-16);
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 160) : "";
  await env.DB.prepare("INSERT INTO shipsite_contact_messages (id, path, payload, email, message, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, "/contact/", JSON.stringify({ name, email, message }), email, message, new Date(now).toISOString()).run();
  return json({ ok: true, stored: true });
}

// ── the site's own event collector ──────────────────────────────────────
// The measurement kit posts page_view / tool steps here (fetch or
// sendBeacon); the Worker keeps them in the D1 bound as DB, table
// shipsite_events (owner-accounts.md: id "evt_" + 16 hex, name, path, props,
// occurred_at, sid) — the conversion check counts visits and results from
// them, so a row thrown away is a step the owner never sees. A visitor who
// opens the address gets a page, not raw JSON.

const EVENT_ID = /^evt_[0-9a-f]{16}$/;
const EVENT_NAME = /^[a-z][a-z0-9_]{1,39}$/;
// The four the Worker writes itself, with the "evs_" id prefix. A browser
// post that answers one is refused: the revenue record stays the Worker's.
const WORKER_ONLY_EVENTS = new Set(["purchase", "refund", "checkout_started", "checkout_completed"]);

async function handleEventsPost(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    try { await request.text(); } catch { /* sendBeacon bodies can be odd */ }
    return json({ ok: true });
  }
  const name = typeof body?.name === "string" ? body.name : "";
  if (!EVENT_NAME.test(name) || WORKER_ONLY_EVENTS.has(name)) {
    return json({ error: "invalid_event", detail: "the event name is not one this collector accepts" }, 400);
  }
  const props = body.props && typeof body.props === "object" && !Array.isArray(body.props) ? body.props : {};
  const row = {
    id: EVENT_ID.test(body?.id) ? body.id : `evt_${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("")}`,
    name,
    path: typeof body?.path === "string" ? body.path.slice(0, 512) : "",
    props: JSON.stringify(props).slice(0, 4096),
    occurred_at: typeof body?.occurred_at === "string" && !Number.isNaN(Date.parse(body.occurred_at)) ? body.occurred_at : new Date().toISOString(),
    sid: typeof body?.sid === "string" ? body.sid.slice(0, 64) : "",
  };
  if (env.DB) {
    try {
      await env.DB.prepare("INSERT OR IGNORE INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(row.id, row.name, row.path, row.props, row.occurred_at, row.sid)
        .run();
    } catch {
      // A page's own event must never read as a broken site: the row is lost,
      // the answer stays good.
    }
  }
  return json({ ok: true });
}

// The trust line beside the offer shows this week's real results: the count
// of task_complete events of the last 7 days, automated probes excluded.
function handleResultsWeek(request, env) {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  return env.DB
    ? env.DB.prepare("SELECT COUNT(*) AS n FROM shipsite_events WHERE name = 'task_complete' AND occurred_at > ? AND props NOT LIKE '%\"probe\":true%' AND props NOT LIKE '%\"probe\":1%'")
        .bind(weekAgo)
        .first()
        .then((row) => json({ results: row?.n ?? 0, window: "7d" }))
    : Promise.resolve(json({ results: 0, window: "7d" }));
}

function handleEventsGet() {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>AI Clothes Swap</title></head><body style="font-family: system-ui, sans-serif; max-width: 40rem; margin: 4rem auto; padding: 0 1rem; line-height: 1.5;"><h1>Nothing to see here</h1><p>This address collects the site's own usage events from its pages. It is not a page for people — head back to <a href="/">AI Clothes Swap</a>.</p></body></html>`,
    { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

// ── router ──────────────────────────────────────────────────────────────

const NEEDS_DB = new Set(["GET /api/auth/me", "GET /api/auth/google/callback", "POST /api/auth/logout", "POST /api/tryon/cloud", "GET /api/tryon/remaining", "GET /api/pay/return", "GET /api/pay/restore", "POST /api/pay/webhook", "POST /api/_site/contact"]);

export async function handleApiRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/api";
  const route = `${request.method} ${path}`;
  if (NEEDS_DB.has(route) && !env.DB) return json({ error: "storage_unavailable", detail: "the site database is not bound to this Worker" }, 503);
  switch (route) {
    case "GET /api/auth/config":
      return json({ sign_in_ready: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET), methods: ["google"] });
    case "GET /api/auth/google/start": return handleGoogleStart(request, env);
    case "GET /api/auth/google/callback": return handleGoogleCallback(request, env);
    case "GET /api/auth/me": return handleMe(request, env);
    case "POST /api/auth/logout": return handleLogout(request, env);
    case "POST /api/tryon/cloud": return handleTryonCloud(request, env);
    case "GET /api/tryon/remaining": return handleRemaining(request, env);
    case "GET /api/pay/checkout": return handleCheckout(request, env, url);
    case "GET /api/pay/return": return handlePayReturn(request, env, url);
    case "POST /api/pay/webhook": return handleWebhook(request, env);
    case "GET /api/pay/plan": return handlePayPlan(request, env);
    case "GET /api/pay/status": return handlePayStatus(request, env);
    case "GET /api/pay/portal": return handlePortal(request, env);
    case "GET /api/pay/restore": return handleRestore(request, env);
    case "POST /api/_site/contact": return handleContact(request, env);
    case "POST /api/_site/events": return handleEventsPost(request, env);
    case "GET /api/_site/events": return handleEventsGet();
    case "GET /api/_site/results-week": return handleResultsWeek(request, env);
    default:
      return json({ error: "not_found", detail: `${route} is not a route this site serves` }, 404);
  }
}

// The transport floor applies to API answers as much as to pages: HSTS and
// nosniff always, the referrer policy the starter Worker chooses by host, and
// noindex on every preview answer. Kept behavior-identical to worker.mjs.
export function apiSecurityHeaders(headers, requestUrl, env) {
  headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  headers.set("X-Content-Type-Options", "nosniff");
  let host = "";
  try { host = new URL(requestUrl).hostname.toLowerCase(); } catch { /* unparsable: strictest */ }
  headers.set("Referrer-Policy", host === "workers.dev" || host.endsWith(".workers.dev") ? "same-origin" : "strict-origin-when-cross-origin");
  if (String(env?.SHIPSITE_ENVIRONMENT) === "preview") headers.set("X-Robots-Tag", "noindex, nofollow");
  return headers;
}
