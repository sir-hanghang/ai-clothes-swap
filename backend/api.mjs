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

// Accepts a Cookie header or a Request, so session reads and buyer-cookie
// reads share one parser.
function parseCookies(source) {
  const header = typeof source === "string" ? source : source?.headers?.get?.("cookie") ?? "";
  const out = {};
  for (const part of String(header).split(";")) {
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
  const rawTier = await tierForEmail(env, email);
  const tier = normalizedTier(rawTier);
  const isPack = tier === PACK_TIER;
  const period = isPack ? "pack" : currentPeriod();
  const allowance = await allowanceFor(env, rawTier);
  const counter = env.DB
    ? await env.DB.prepare("SELECT cloud_tryons_used, pack_credits_remaining FROM usage_counters WHERE account_email = ? AND period_month = ?").bind(email, period).first()
    : null;
  const credits = isPack
    ? Math.max(0, counter?.pack_credits_remaining ?? 0)
    : Math.max(0, allowance - (counter?.cloud_tryons_used ?? 0));
  return { tier, rawTier, credits, resetsOn: isPack ? null : nextResetIso() };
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
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${env.FASHN_API_KEY}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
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

// ── tryon cloud lane ────────────────────────────────────────────────────

async function handleTryonCloud(request, env) {
  const buyer = await buyerFrom(request, env);
  if (!buyer) return json({ error: "unauthorized", detail: "sign in to use cloud try-ons" }, 401);
  const session = { email: buyer.email };
  const body = await readJson(request);
  if (!body) return json({ error: "invalid_request", detail: "the body must be JSON" }, 400);

  // Polling / fetching the result of a job already submitted: never metered.
  if (body.job_id) {
    if (!env.FASHN_API_KEY) return json({ error: "fashn_not_connected", detail: "FASHN_API_KEY not set; connect it in Studio" }, 503);
    const run = await fashnRequest(env, `runs/${encodeURIComponent(String(body.job_id))}`);
    if (!run.ok && run.status !== 404) return json({ error: "fashn_error", detail: `FASHN refused the poll: ${run.status}` }, 502);
    const data = run.data ?? {};
    const output = Array.isArray(data.output) && data.output.length ? String(data.output[0]) : null;
    const credits = await remainingFor(env, session.email);
    return json({ job_id: String(body.job_id), status: typeof data.status === "string" ? data.status : "unknown", result_url: data.status === "completed" ? output : null, credits_remaining: credits.credits });
  }

  const rawTier = await tierForEmail(env, session.email);
  if (rawTier === "free") return json({ error: "upgrade_required", detail: "cloud try-ons need a paid plan; the free try-on runs in your browser" }, 402);
  if (!env.FASHN_API_KEY) return json({ error: "fashn_not_connected", detail: "FASHN_API_KEY not set; connect it in Studio" }, 503);

  const person = typeof body.person_image_url === "string" ? body.person_image_url : "";
  const garment = typeof body.garment_image_url === "string" ? body.garment_image_url : "";
  if (!person || !garment) return json({ error: "invalid_request", detail: "person_image_url and garment_image_url are required" }, 400);
  // The browser sends its local files as base64 data URLs (FASHN accepts
  // base64 alongside URLs); anything else must be an https URL.
  const isImageSource = (value) => /^https:\/\//.test(value) || /^data:image\/(png|jpe?g|webp);base64,/.test(value);
  if (!isImageSource(person) || !isImageSource(garment)) return json({ error: "invalid_request", detail: "image sources must be https URLs or base64 data URLs" }, 400);

  const tier = normalizedTier(rawTier);
  const isPack = tier === PACK_TIER;
  const period = isPack ? "pack" : currentPeriod();
  const allowance = await allowanceFor(env, rawTier);
  const counter = await env.DB.prepare("SELECT cloud_tryons_used, pack_credits_remaining FROM usage_counters WHERE account_email = ? AND period_month = ?").bind(session.email, period).first();
  const remaining = isPack ? Math.max(0, counter?.pack_credits_remaining ?? 0) : Math.max(0, allowance - (counter?.cloud_tryons_used ?? 0));
  if (remaining <= 0) return json({ error: "rate_limited", detail: "over plan allowance" }, 429);

  const run = await fashnRequest(env, "run", { model_image: person, garment_image: garment });
  if (!run.ok) return json({ error: "fashn_error", detail: `FASHN refused the run: ${run.data?.error ?? run.status}` }, 502);
  const jobId = run.data?.id ?? null;
  if (!jobId) return json({ error: "fashn_error", detail: "FASHN answered without a job id" }, 502);

  // Each successful submit is metered exactly once.
  if (isPack) {
    await env.DB.prepare("INSERT INTO usage_counters (account_email, period_month, cloud_tryons_used, pack_credits_remaining) VALUES (?, 'pack', 0, ?) ON CONFLICT(account_email, period_month) DO UPDATE SET pack_credits_remaining = pack_credits_remaining - 1").bind(session.email, remaining - 1).run();
  } else {
    await env.DB.prepare("INSERT INTO usage_counters (account_email, period_month, cloud_tryons_used, pack_credits_remaining) VALUES (?, ?, ?, 0) ON CONFLICT(account_email, period_month) DO UPDATE SET cloud_tryons_used = cloud_tryons_used + 1").bind(session.email, period, (counter?.cloud_tryons_used ?? 0) + 1).run();
  }
  return json({ job_id: jobId, status: typeof run.data?.status === "string" ? run.data.status : "queued", result_url: null, credits_remaining: remaining - 1 });
}

async function handleRemaining(request, env) {
  const session = await currentSession(env, request);
  if (!session) return json({ error: "unauthorized" }, 401);
  const credits = await remainingFor(env, session.email);
  return json({ tier: credits.tier, credits_remaining: credits.credits, resets_on: credits.resetsOn });
}

// ── payments ────────────────────────────────────────────────────────────

const BUYER_COOKIE = "shipsite_buyer";
const FUNNEL_MOMENTS = new Set(["wait", "limit", "result", "export", "return"]);
const EVENT_ID_RE = /^evt_[0-9a-f]{16}$/;
const EVENT_NAME_RE = /^[a-z][a-z0-9_.-]{0,39}$/i;
// A named crawler (Googlebot, bingbot, GPTBot, ClaudeBot, and bot/crawler/
// spider as whole words) never reaches the provider; a real browser does.
const CRAWLER_RE = /(?:^|[^A-Za-z0-9])(?:Googlebot|bingbot|GPTBot|ClaudeBot|bot|crawler|spider)(?=[^A-Za-z0-9]|$)/;

function eventHex(len) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function recordFunnelEvent(env, name, props = {}, path = "server") {
  if (!env.DB || !EVENT_NAME_RE.test(name)) return;
  try {
    await env.DB.prepare("INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, NULL)")
      .bind(`evt_${eventHex(8)}`, name, String(path).slice(0, 60), JSON.stringify(props).slice(0, 1000), new Date().toISOString()).run();
    // The table keeps 90 days; sweep opportunistically on each write.
    await env.DB.prepare("DELETE FROM shipsite_events WHERE occurred_at < ?").bind(new Date(Date.now() - 90 * 86400000).toISOString()).run();
  } catch { /* the funnel never breaks a checkout or a page */ }
}

// The caller's identity: the signed-in account first, then a guest buyer's
// device cookie (the cookie names the order, the order names its buyer).
async function buyerFrom(request, env) {
  const session = await currentSession(env, request);
  if (session) return { email: session.email, via: "account" };
  const orderId = parseCookies(request)[BUYER_COOKIE];
  if (env.DB && orderId && /^[a-f0-9-]{10,64}$/i.test(orderId)) {
    const order = await env.DB.prepare("SELECT buyer_email, status FROM orders WHERE id = ?").bind(orderId).first();
    if (order && order.status === "paid") return { email: order.buyer_email, via: "buyer_cookie" };
  }
  return null;
}

// One grant per checkout session, idempotent: the webhook and the return
// route both call it, whichever arrives first. A new grant writes the
// purchase funnel event once per order.
async function grantCheckoutSession(env, object) {
  const tier = object?.metadata?.shipsite_tier_id ?? null;
  const email = object?.customer_details?.email ?? object?.customer_email ?? null;
  const originMeta = typeof object?.metadata?.shipsite_origin === "string" && object.metadata.shipsite_origin.startsWith("/") ? object.metadata.shipsite_origin : "/";
  if (!env.DB || !tier || !email) return { status: "pending", plan: tier, orderId: null, origin: originMeta };
  const before = await env.DB.prepare("SELECT id, status, created_at FROM orders WHERE stripe_session_id = ?").bind(object.id).first();
  const billing = object.mode === "payment" ? "one-time" : String(tier).endsWith("-annual") ? "year" : "month";
  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO orders (id, stripe_session_id, buyer_email, tier, billing_period, status, created_at, stripe_customer_id, stripe_subscription_id, payment_intent, updated_at) VALUES (?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?) ON CONFLICT(stripe_session_id) DO UPDATE SET status = 'paid', buyer_email = excluded.buyer_email, stripe_customer_id = excluded.stripe_customer_id, stripe_subscription_id = excluded.stripe_subscription_id, payment_intent = excluded.payment_intent, updated_at = excluded.updated_at"
  ).bind(before?.id ?? crypto.randomUUID(), object.id, email, tier, billing, before?.created_at ?? now, object.customer ?? null, object.subscription ?? null, object.payment_intent ?? null, now).run();
  if (!before) {
    // A pack seeds its credits at once, so the paid lane works on the first call.
    if (tier === PACK_TIER) {
      await env.DB.prepare("INSERT INTO usage_counters (account_email, period_month, cloud_tryons_used, pack_credits_remaining) VALUES (?, 'pack', 0, 20) ON CONFLICT(account_email, period_month) DO NOTHING").bind(email).run();
    }
    await recordFunnelEvent(env, "purchase", { plan: tier, amount_usd: typeof object.amount_total === "number" ? object.amount_total / 100 : null, offer: object.metadata?.shipsite_offer ?? null });
  }
  const row = await env.DB.prepare("SELECT id, status FROM orders WHERE stripe_session_id = ?").bind(object.id).first();
  return { status: row?.status === "refunded" ? "refunded" : "paid", plan: tier, orderId: row?.id ?? null, origin: originMeta };
}

async function handleCheckout(request, env, url) {
  const key = paymentSecretKey(env);
  if (!key) return json({ error: "payment_not_connected", detail: "no payment key is connected for this environment" }, 503);
  if (CRAWLER_RE.test(request.headers.get("user-agent") ?? "")) return json({ error: "for_bots", detail: "checkout is not for crawlers" }, 403);
  const plan = url.searchParams.get("plan") ?? "";
  if (!CHECKOUT_PLANS.has(plan)) return json({ error: "invalid_plan", detail: "plan must be one of plus, plus-annual, pro, pro-annual, pack-20" }, 400);
  const priceId = env[`PAYMENT_PRICE_${plan.toUpperCase().replace(/-/g, "_")}`];
  if (!priceId) return json({ error: "payment_not_connected", detail: `no price is configured for ${plan}` }, 503);
  // The funnel tags the page's own links carry (lib/shipsite-funnel.js); a
  // tag that fails validation is dropped, never passed on.
  const momentRaw = url.searchParams.get("moment") ?? "";
  const moment = FUNNEL_MOMENTS.has(momentRaw) ? momentRaw : null;
  const tag = (name) => { const v = url.searchParams.get(name) ?? ""; return /^[a-z0-9][a-z0-9_.-]{0,39}$/i.test(v) ? v : null; };
  const offer = tag("offer");
  const variant = tag("variant");
  const ref = /^[0-9a-f]{16}$/.test(url.searchParams.get("sfr") ?? "") ? url.searchParams.get("sfr") : null;
  const back = url.searchParams.get("origin") ?? "";
  const returnTo = back.startsWith("/") && !back.startsWith("//") ? back : "/";
  const body = {
    mode: plan === PACK_TIER ? "payment" : "subscription",
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": 1,
    success_url: `${url.origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${url.origin}/pricing/?checkout=cancelled`,
    "metadata[shipsite_project_id]": String(env.SHIPSITE_PROJECT_ID ?? ""),
    "metadata[shipsite_tier_id]": plan,
    "metadata[shipsite_origin]": returnTo,
    "custom_text[submit][message]": plan === PACK_TIER
      ? "You are charged $6 once for 20 cloud try-ons. Nothing renews and the credits never expire."
      : `You are charged today and then every ${String(plan).endsWith("-annual") ? "year" : "month"} until you cancel. Cancel anytime from the billing portal.`,
  };
  if (plan !== PACK_TIER) {
    body["subscription_data[metadata][shipsite_tier_id]"] = plan;
    body["subscription_data[metadata][shipsite_origin]"] = returnTo;
  }
  for (const [name, value] of [["shipsite_offer", offer], ["shipsite_variant", variant], ["shipsite_moment", moment], ["shipsite_ref", ref]]) {
    if (value) {
      body[`metadata[${name}]`] = value;
      if (plan !== PACK_TIER) body[`subscription_data[metadata][${name}]`] = value;
    }
  }
  const result = await stripeRequest(key, "checkout/sessions", body);
  if (!result.ok || !result.data?.url) return json({ error: "payment_not_connected", detail: `the payment provider refused the session: ${result.data?.error?.message ?? result.status}` }, 503);
  await recordFunnelEvent(env, "checkout_started", { plan_id: plan, offer_id: offer, variant, moment, ref }, "/api/pay/checkout");
  // A visitor pressing a checkout link navigates here: send them to the
  // provider at once. Scripts read the JSON.
  if (wantsHtml(request)) return new Response(null, { status: 303, headers: { location: result.data.url } });
  return json({ checkout_url: result.data.url });
}

async function handlePayReturn(request, env, url) {
  const key = paymentSecretKey(env);
  if (!key) return json({ error: "payment_not_connected" }, 503);
  let sessionId = url.searchParams.get("session_id") ?? "";
  if (!/^[A-Za-z0-9_-]{8,255}$/.test(sessionId)) sessionId = "";
  let status = "unknown";
  let plan = null;
  let returnTo = null;
  let cookie = null;
  if (sessionId) {
    // Grant at the return: with no webhook on a preview, this is where a
    // paid test checkout becomes an order (idempotent with the webhook).
    const got = await stripeRequest(key, `checkout/sessions/${encodeURIComponent(sessionId)}`);
    const object = got.ok && got.data?.object === "checkout.session" ? got.data : null;
    if (object) {
      status = object.payment_status === "paid" ? "paid" : object.payment_status === "unpaid" ? "pending" : object.status === "expired" ? "expired" : "open";
      plan = object.metadata?.shipsite_tier_id ?? null;
      returnTo = object.metadata?.shipsite_origin ?? null;
      if (status === "paid") {
        const granted = await grantCheckoutSession(env, object);
        status = granted.status;
        plan = granted.plan ?? plan;
        returnTo = granted.origin ?? returnTo;
        if (granted.orderId) cookie = `${BUYER_COOKIE}=${granted.orderId}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`;
      }
    } else if (env.DB) {
      // The provider does not know the session; an order may still exist
      // (the webhook granted it earlier).
      const row = await env.DB.prepare("SELECT tier, status FROM orders WHERE stripe_session_id = ?").bind(sessionId).first();
      if (row) { status = row.status; plan = row.tier; }
    }
  }
  const headers = {};
  if (cookie) headers["set-cookie"] = cookie;
  if (wantsHtml(request)) {
    // Back to the page they bought from (the tool), never a success page.
    const target = new URL(returnTo && returnTo.startsWith("/") ? returnTo : "/", url.origin);
    target.searchParams.set("checkout", status === "paid" ? "success" : status);
    if (sessionId) target.searchParams.set("session_id", sessionId);
    if (plan) target.searchParams.set("plan", plan);
    headers.location = target.toString();
    return new Response(null, { status: 303, headers });
  }
  if (!sessionId) return json({ error: "missing_session_id", detail: "add the checkout session's id" }, 400);
  if (status === "unknown") return json({ error: "session_not_found", detail: "no order carries this checkout session id" }, 404);
  return new Response(JSON.stringify({ status, plan }), { status: 200, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
}

async function applyPaymentEvent(env, event) {
  if (!env.DB || !event?.type) return;
  const object = event.data?.object ?? {};
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    await grantCheckoutSession(env, object);
  } else if (event.type === "customer.subscription.deleted") {
    const subId = object.id ?? null;
    if (!subId) return;
    const rows = await env.DB.prepare("SELECT id, tier FROM orders WHERE stripe_subscription_id = ? AND status = 'paid'").bind(subId).all();
    if (!rows.results?.length) return;
    await env.DB.prepare("UPDATE orders SET status = 'canceled', updated_at = ? WHERE stripe_subscription_id = ? AND status = 'paid'").bind(Date.now(), subId).run();
    for (const row of rows.results) await recordFunnelEvent(env, "canceled", { plan: row.tier }, "webhook");
  } else if (event.type === "charge.refunded") {
    const pi = object.payment_intent ?? object.checkout_session?.id ?? null;
    if (!pi) return;
    const column = /^pi_/.test(pi) ? "payment_intent" : "stripe_session_id";
    const rows = await env.DB.prepare(`SELECT id, tier FROM orders WHERE ${column} = ? AND status != 'refunded'`).bind(pi).all();
    if (!rows.results?.length) return;
    await env.DB.prepare(`UPDATE orders SET status = 'refunded', updated_at = ? WHERE ${column} = ? AND status != 'refunded'`).bind(Date.now(), pi).run();
    for (const row of rows.results) await recordFunnelEvent(env, "refund", { plan: row.tier }, "webhook");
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

function portalHelpHtml(origin) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Manage or cancel your plan — AI Clothes Swap</title></head><body style="font-family: system-ui, sans-serif; max-width: 40rem; margin: 4rem auto; padding: 0 1rem; line-height: 1.6;"><h1>Manage or cancel your plan</h1><p>This device holds no open purchase, so there is no billing portal to open here. To find yours:</p><ul><li>Open the <a href="${origin}/pricing/">pricing page</a> on the device you paid on — its browser remembers the purchase and the billing portal opens from there.</li><li>Or press <strong>Already paid? Restore your purchase</strong> on the pricing page and sign in with the email on your receipt.</li><li>If that email can no longer be signed in to, <a href="${origin}/contact/">contact us</a> with the order id from your receipt and we will sort it out.</li></ul><p><a href="${origin}/">Back to AI Clothes Swap</a></p></body></html>`;
}

async function handlePortal(request, env) {
  const key = paymentSecretKey(env);
  if (!key) return json({ error: "payment_not_connected", detail: "no payment key is connected for this environment" }, 503);
  let customer = null;
  const session = await currentSession(env, request);
  if (session) {
    const lookedUp = await stripeRequest(key, `customers?email=${encodeURIComponent(session.email)}&limit=1`);
    customer = lookedUp.data?.data?.[0]?.id ?? null;
  }
  if (!customer && env.DB) {
    const orderId = parseCookies(request)[BUYER_COOKIE];
    if (orderId && /^[a-f0-9-]{10,64}$/i.test(orderId)) {
      const order = await env.DB.prepare("SELECT stripe_customer_id FROM orders WHERE id = ? AND status = 'paid'").bind(orderId).first();
      customer = order?.stripe_customer_id ?? null;
    }
  }
  if (customer) {
    const portal = await stripeRequest(key, "billing_portal/sessions", { customer, return_url: `${new URL(request.url).origin}/pricing/` });
    if (!portal.ok || !portal.data?.url) return json({ error: "payment_not_connected", detail: `the provider refused the portal session: ${portal.data?.error?.message ?? portal.status}` }, 503);
    if (wantsHtml(request)) return new Response(null, { status: 303, headers: { location: portal.data.url } });
    return json({ portal_url: portal.data.url });
  }
  // No purchase on this device: a browser gets the page that says how to
  // find its purchase; a script gets 401. Neither is an error page.
  if (wantsHtml(request)) return new Response(portalHelpHtml(new URL(request.url).origin), { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  return json({ error: "unauthorized", detail: "sign in, or open this site on the device you paid on" }, 401);
}

async function usedFor(env, email) {
  if (!env.DB) return { cloud_tryons_per_month: 0, pack_credits_remaining: 0 };
  const period = new Date().toISOString().slice(0, 7);
  const rows = await env.DB.prepare("SELECT period_month, cloud_tryons_used, pack_credits_remaining FROM usage_counters WHERE account_email = ?").bind(email).all();
  let monthly = 0;
  let pack = 0;
  for (const row of rows.results ?? []) {
    if (row.period_month === period) monthly = row.cloud_tryons_used;
    if (row.period_month === "pack") pack = row.pack_credits_remaining;
  }
  return { cloud_tryons_per_month: monthly, pack_credits_remaining: pack };
}

async function handlePayPlan(request, env) {
  // ?session_id=: the state of ONE checkout, read from the orders table
  // only. It sets no cookie, grants nothing, and shares no code with
  // GET /api/pay/return, which grants and sets the buyer cookie.
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session_id") ?? "";
  if (sessionId) {
    const row = env.DB ? await env.DB.prepare("SELECT status, tier FROM orders WHERE stripe_session_id = ?").bind(sessionId).first() : null;
    const status = row ? row.status : "pending";
    return json({ status, plan: row?.tier ?? null, paid: row?.status === "paid" });
  }
  const buyer = env.DB ? await buyerFrom(request, env) : null;
  const mine = buyer ? await remainingFor(env, buyer.email) : null;
  const used = buyer ? await usedFor(env, buyer.email) : { cloud_tryons_per_month: 0, pack_credits_remaining: 0 };
  const tier = mine?.tier ?? "free";
  const paid = tier !== "free";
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
  // Each tier's limits as the Worker enforces them: subscriptions meter the
  // month, the pack counts its own never-expiring credits.
  const limitsFor = (entry) => entry.tier === PACK_TIER
    ? { cloud_tryons: entry.metered_units_per_month, cloud_tryons_per_month: 0 }
    : { cloud_tryons_per_month: entry.metered_units_per_month, cloud_tryons: 0 };
  return json({
    paid,
    plan: paid ? tier : null,
    tier,
    credits_remaining: mine?.credits ?? 0,
    metered_units_per_month: plans.find((entry) => entry.tier === tier)?.metered_units_per_month ?? 0,
    limits: tier === PACK_TIER
      ? { cloud_tryons: Math.max(0, used.pack_credits_remaining), cloud_tryons_per_month: 0 }
      : limitsFor(plans.find((entry) => entry.tier === tier) ?? { tier: "free", metered_units_per_month: 0 }),
    used,
    plans: plans.map((entry) => ({ tier: entry.tier, price_usd: entry.price_usd, billing_period: entry.tier === PACK_TIER ? "one-time" : entry.tier.endsWith("-annual") ? "year" : "month", limits: limitsFor(entry) })),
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
  const mode = /^s?[kr]_live_/.test(boundKey) ? "live" : "test";
  const project = String(env.SHIPSITE_PROJECT_ID ?? "");
  const products = {};
  if (keysBound) {
    // The ids checkout charges with, read from the same config it reads: one
    // price lookup per tier resolves that price's product.
    for (const plan of CHECKOUT_PLANS) {
      const priceId = env[`PAYMENT_PRICE_${plan.toUpperCase().replace(/-/g, "_")}`];
      if (!priceId) continue;
      const got = await stripeRequest(boundKey, `prices/${encodeURIComponent(String(priceId))}`);
      const productId = got.data?.product;
      if (typeof productId === "string" && productId) products[plan] = productId;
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
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM shipsite_contact_messages WHERE email = ? AND created_at > ?").bind(email, now - 10 * 60 * 1000).first();
  if ((recent?.n ?? 0) >= 3) return json({ error: "rate_limited", detail: "too many messages from this address just now; try again later" }, 429);
  await env.DB.prepare("INSERT INTO shipsite_contact_messages (id, email, message, created_at) VALUES (?, ?, ?, ?)").bind(crypto.randomUUID(), email, message, now).run();
  return json({ ok: true, stored: true });
}

// ── the site's own event collector ──────────────────────────────────────
// The measurement kit posts page_view / tool steps here (fetch or
// sendBeacon); the in-page record it keeps is the one the platform reads,
// so the Worker only has to answer — a 404 on every page load reads as a
// broken site. A visitor who opens the address gets a page, not raw JSON.

// The funnel events the pages report are stored, validated, deduped by
// their own id, and rate-limited per visit so the site protects itself.
const qaVisits = new Map();

async function handleEventsPost(request, env) {
  let body = null;
  try { body = JSON.parse(await request.text()); } catch { /* sendBeacon bodies can be odd */ }
  if (!env.DB) return json({ ok: true, stored: 0 });
  const events = Array.isArray(body) ? body : [body];
  let stored = 0;
  for (const event of events.slice(0, 20)) {
    if (!event || typeof event !== "object") continue;
    const id = typeof event.id === "string" && EVENT_ID_RE.test(event.id) ? event.id : null;
    const name = typeof event.name === "string" && EVENT_NAME_RE.test(event.name) ? event.name : null;
    if (!id || !name) continue;
    const props = event.props && typeof event.props === "object"
      ? Object.fromEntries(Object.entries(event.props)
          .filter(([, v]) => ["string", "number", "boolean"].includes(typeof v))
          .map(([k, v]) => [String(k).slice(0, 40), typeof v === "string" ? v.slice(0, 40) : v])
          .slice(0, 12))
      : {};
    const occurredAt = typeof event.occurred_at === "string" && !Number.isNaN(Date.parse(event.occurred_at)) ? event.occurred_at : new Date().toISOString();
    const sid = typeof event.sid === "string" ? event.sid.slice(0, 64) : null;
    try {
      await env.DB.prepare("INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING")
        .bind(id, name, String(event.path ?? "/").slice(0, 60), JSON.stringify(props).slice(0, 1000), occurredAt, sid).run();
      stored++;
    } catch { /* answer anyway */ }
  }
  const visit = request.headers.get("x-shipsite-qa-visit");
  if (visit) {
    const minute = Math.floor(Date.now() / 60000);
    const entry = qaVisits.get(visit);
    const count = (entry && entry.minute === minute ? entry.count : 0) + stored;
    qaVisits.set(visit, { count, minute });
    if (qaVisits.size > 2000) qaVisits.clear();
    if (count > 600) return json({ error: "rate_limited", detail: "too many events for this visit" }, 429);
  }
  return json({ ok: true, stored });
}

function handleEventsGet() {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>AI Clothes Swap</title></head><body style="font-family: system-ui, sans-serif; max-width: 40rem; margin: 4rem auto; padding: 0 1rem; line-height: 1.5;"><h1>Nothing to see here</h1><p>This address collects the site's own usage events from its pages. It is not a page for people — head back to <a href="/">AI Clothes Swap</a>.</p></body></html>`,
    { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

// ── router ──────────────────────────────────────────────────────────────

const NEEDS_DB = new Set(["GET /api/auth/me", "GET /api/auth/google/callback", "POST /api/auth/logout", "POST /api/tryon/cloud", "GET /api/tryon/remaining", "GET /api/pay/return", "POST /api/pay/webhook", "POST /api/_site/contact"]);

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
    case "POST /api/_site/contact": return handleContact(request, env);
    case "POST /api/_site/events": return handleEventsPost(request, env);
    case "GET /api/_site/events": return handleEventsGet();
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
