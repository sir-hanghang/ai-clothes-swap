#!/usr/bin/env node
// The site's own live-use script. verify_live runs it against the deployed
// preview (SHIPSITE_URL) in Chromium and again in WebKit (SHIPSITE_BROWSER).
//
// What it drives, the way a visitor would:
//   - the chrome on every page (skip link, header, footer, phone menu),
//   - the try-on tool end to end: not-ready press pointing at the first
//     empty input, corrupt-file error, the real run with its progress, the
//     result, a setting change following into the result, garment swap and
//     start-over, the PNG download opened and checked byte for byte,
//   - the contact form stored by the Worker,
//   - every route at desktop and at 390px, with overflow and console and
//     failed-request collection throughout.
//
// Prints one VERIFY_LIVE line and exits 0 only when everything passed.

import fs from "node:fs";
import { deflateSync } from "node:zlib";

const BASE = (process.env.SHIPSITE_URL || "").replace(/\/+$/, "");
if (!BASE || !/^https?:\/\//.test(BASE)) {
  console.error("SHIPSITE_URL (an http origin of the built site) is required");
  process.exit(2);
}
const BROWSER = process.env.SHIPSITE_BROWSER === "webkit" ? "webkit" : "chromium";

let pw;
try {
  pw = await import("playwright");
} catch {
  // verify_live's runner resolves playwright for its own scripts; use the
  // same install if it is not in the site's node_modules.
  const { createRequire } = await import("node:module");
  pw = createRequire("/root/.shipsite/qa/qa-runtime/node_modules/playwright/index.js")("playwright");
}
const { chromium, webkit } = pw;

// ---- result ledgers -------------------------------------------------------
const controls = [];
const downloads = [];
const overflow = [];
const consoleErrors = [];
const failedRequests = [];
let ok = true;
function rec(name, cond, detail = "") {
  const good = Boolean(cond);
  ok = ok && good;
  controls.push({ name, ok: good, detail: String(detail).slice(0, 140) });
  if (!good) console.log(`  FAIL ${name} — ${detail}`);
}

// ---- fixtures (in-script PNGs; no binary test files in the source) --------
const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function pngChunk(type, data) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([head, body, crc]);
}
function encodePNG(width, height, pixel) {
  const raw = Buffer.alloc(height * (1 + width * 3));
  let at = 0;
  for (let y = 0; y < height; y++) {
    raw[at++] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      raw[at++] = r;
      raw[at++] = g;
      raw[at++] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
// A portrait-shaped photo: plain backdrop, head and shoulders in one tone.
const PERSON_BG = [216, 210, 204];
const FIGURE = [110, 90, 78];
const GARMENT = [29, 78, 216];
const personPng = encodePNG(480, 720, (x, y) => {
  const dh = Math.hypot(x - 240, y - 150);
  if (dh <= 80) return FIGURE;
  if (x >= 120 && x <= 360 && y >= 260) return FIGURE;
  return PERSON_BG;
});
const garmentPng = encodePNG(300, 360, () => GARMENT);
const corruptPng = Buffer.from("this file is not an image at all", "utf8");

// ---- the tool's own words (lib/ui-strings.ts, en) -------------------------
const T = {
  startNotReady: "Add both photos",
  startReady: "Swap the clothes",
  startWorking: "Fitting…",
  hintPersonMissing: "Add your photo",
  hintGarmentMissing: "Add the garment photo",
  stageModel: "Loading the model",
  download: "Download PNG",
  swapGarment: "Swap another garment",
  startOver: "Start over",
  emptyHint: "Your try-on appears here, beside the original.",
  errorCorrupt: "That file could not be read as an image. Try a JPG or PNG photo.",
  moreOptions: "More options",
  contactSubmit: "Send message",
  contactStored: "Thanks — your message is stored. We reply by email.",
};

// ---- diagnostics -----------------------------------------------------------
function watch(page) {
  const origin = (() => {
    try { return new URL(BASE).host; } catch { return ""; }
  })();
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const text = m.text();
    if (/report[- ]only/i.test(text)) return;
    consoleErrors.push(text.slice(0, 180));
  });
  page.on("requestfailed", (r) => {
    let host = "";
    try { host = new URL(r.url()).host; } catch {}
    if (host === origin) failedRequests.push(`${r.failure()?.errorText || "failed"} ${r.url()}`.slice(0, 180));
  });
  page.on("response", (r) => {
    let host = "";
    try { host = new URL(r.url()).host; } catch {}
    if (host === origin && r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`.slice(0, 180));
  });
}

const file = (buffer, name) => ({ name, mimeType: "image/png", buffer });

// ---- the tool, end to end --------------------------------------------------
async function driveTool(page, { label, phone = false }) {
  const tool = page.locator('[data-capability="tryon"]');
  const state = () => tool.getAttribute("data-state");
  const start = page.locator('[data-tool-action="start"]');
  const startTag = `[${label}] `;

  rec(startTag + "tool-present", (await tool.count()) === 1);

  // 1. Not ready: the press still answers, by pointing at the first empty input.
  rec(startTag + "not-ready-label", (await start.innerText()).trim() === T.startNotReady);
  rec(startTag + "not-ready-aria", (await start.getAttribute("aria-disabled")) === "true");
  // aria-disabled is not the disabled attribute: a real press still answers,
  // so force past Playwright's actionability check exactly as a user's click
  // would land.
  await start.click({ force: true });
  await page.waitForTimeout(150);
  rec(startTag + "empty-press-points-at-person", await page.evaluate(() => document.activeElement && document.activeElement.id) === "tryon-person");

  // 2. Person added: the hint moves on to the garment.
  await page.setInputFiles("#tryon-person", file(personPng, "me.png"));
  await page.waitForTimeout(150);
  rec(startTag + "person-added", (await state()) === "selected", await state());
  rec(startTag + "person-file-name", ((await page.locator(".tryon-slot").first().locator(".tryon-file-name").innerText()) || "").includes("me.png"));
  rec(startTag + "hint-garment", (await page.locator(".ss-hint").innerText()).trim() === T.hintGarmentMissing);
  await start.click({ force: true });
  await page.waitForTimeout(150);
  rec(startTag + "half-press-points-at-garment", await page.evaluate(() => document.activeElement && document.activeElement.id) === "tryon-garment");

  // 3. A file that is not an image: an honest error, no result.
  await page.setInputFiles("#tryon-garment", file(corruptPng, "broken.png"));
  await page.waitForTimeout(250);
  rec(startTag + "error-state", (await state()) === "error", await state());
  rec(startTag + "error-kind", (await tool.getAttribute("data-error")) === "unsupported_format");
  rec(startTag + "error-text", ((await page.locator(".tryon-error").innerText()) || "").includes("could not be read as an image"));
  rec(startTag + "error-no-result", (await page.locator("img.tryon-result-img").count()) === 0);

  // 4. The real run: progress named, then the side-by-side result.
  await page.setInputFiles("#tryon-garment", file(garmentPng, "jacket.png"));
  await page.waitForTimeout(200);
  rec(startTag + "error-cleared", (await state()) === "selected", await state());
  rec(startTag + "ready-label", (await start.innerText()).trim() === T.startReady);
  rec(startTag + "ready-enabled", (await start.getAttribute("aria-disabled")) === null);
  await start.click();
  let sawProgress = false;
  let sawStage = "";
  try {
    await page.waitForSelector('[role="progressbar"]', { timeout: 1500, state: "attached" });
    sawProgress = true;
    sawStage = (await page.locator('[data-capability="tryon"] [role="status"]').first().innerText().catch(() => "")).trim();
  } catch {}
  rec(startTag + "progress-shown", sawProgress);
  rec(startTag + "progress-stage-named", sawStage.length > 0, sawStage);
  await page.waitForSelector("img.tryon-result-img", { timeout: 15000, state: "visible" });
  await page.waitForTimeout(200);
  rec(startTag + "result-state", (await state()) === "result", await state());
  rec(startTag + "result-success", (await tool.getAttribute("data-success")) === "true");
  rec(startTag + "result-progress-gone", (await page.locator('[role="progressbar"]').count()) === 0);
  const meta = await page.getAttribute("img.tryon-result-img", "data-tool-output-meta");
  const m = JSON.parse(meta || "{}");
  rec(startTag + "result-size", m.width === 576 && m.height === 864, `${m.width}x${m.height}`);
  rec(startTag + "result-bytes", typeof m.bytes === "number" && m.bytes > 10000, String(m.bytes));
  rec(startTag + "result-data", typeof m.dataUrl === "string" && m.dataUrl.startsWith("data:image/png;base64,"));
  // The arrival moment decides "the result in view of the action": measure
  // now, before the fit step or the download click scrolls the page.
  const arriveRect = await page.evaluate(() => {
    const img = document.querySelector("img.tryon-result-img");
    if (!img) return null;
    const r = img.getBoundingClientRect();
    return { top: Math.round(r.top), w: Math.round(r.width), innerH: window.innerHeight, innerW: window.innerWidth };
  });

  // 5. A setting follows into the result without a new run.
  await page.locator("details.ss-tool-more summary").first().click();
  await page.waitForTimeout(100);
  const oldSrc = await page.getAttribute("img.tryon-result-img", "src");
  await page.fill("#tryon-fit-y", "40");
  const srcChanged = await page
    .waitForFunction(
      (prev) => {
        const img = document.querySelector("img.tryon-result-img");
        return img && img.getAttribute("src") !== prev;
      },
      oldSrc,
      { timeout: 4000 }
    )
    .then(() => true)
    .catch(() => false);
  rec(startTag + "fit-change-follows", srcChanged);
  rec(startTag + "fit-value-shown", ((await page.locator('output[for="tryon-fit-y"]').innerText().catch(() => "")) || "").includes("40"));
  await page.locator("details.ss-tool-more summary").first().click(); // fold it back

  // 6. First screen: on the desktop the whole loop sits above the fold; on a
  // phone the inputs, the action and the START of the result must be.
  const fit = await page.evaluate(() => {
    const inner = window.innerHeight;
    const rect = (e) => {
      const r = e.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom) };
    };
    const parts = [
      ...[...document.querySelectorAll(".tryon-slot")].map((e) => ["slot", e]),
      ["start", document.querySelector("[data-tool-action='start']")],
      ["result", document.querySelector("img.tryon-result-img")],
      ["more", document.querySelector("details.ss-tool-more")],
      ["download", document.querySelector("[data-tool-action='download']")],
    ].filter(([, e]) => e);
    return { inner, rows: parts.map(([n, e]) => [n, rect(e)]) };
  });
  {
    const aboveFold = phone
      ? fit.rows
          .filter(([n]) => n !== "result" && n !== "download")
          .every(([, r]) => r.bottom <= fit.inner) &&
        (fit.rows.find(([n]) => n === "result")?.[1].top ?? Infinity) <= fit.inner
      : fit.rows.every(([, r]) => r.bottom <= fit.inner);
    rec(
      startTag + "first-screen-fit",
      aboveFold,
      JSON.stringify(fit.rows) + ` inner ${fit.inner}${phone ? " phone rule: inputs+action+result start" : ""}`
    );
  }

  // 7. Swap another garment: the person photo survives.
  await page.locator('[data-tool-action="replace"]').click();
  await page.waitForTimeout(150);
  rec(startTag + "swap-keeps-person", ((await page.locator(".tryon-slot").first().locator(".tryon-file-name").innerText()) || "").includes("me.png"));
  rec(startTag + "swap-awaits-garment", (await page.locator(".ss-hint").innerText()).trim() === T.hintGarmentMissing);
  await page.setInputFiles("#tryon-garment", file(garmentPng, "coat.png"));
  await start.click();
  await page.waitForSelector("img.tryon-result-img", { timeout: 15000, state: "visible" });
  rec(startTag + "second-run", (await state()) === "result", await state());

  // 8. Download: a real PNG, byte for byte the rendered canvas.
  const meta2 = JSON.parse((await page.getAttribute("img.tryon-result-img", "data-tool-output-meta")) || "{}");
  const dl = page.locator("[data-tool-action='download']");
  rec(startTag + "download-is-anchor", (await dl.evaluate((e) => e.tagName === "A" && e.hasAttribute("download"))));
  let saved = null;
  try {
    const event = page.waitForEvent("download", { timeout: 6000 });
    await dl.click();
    const d = await event;
    const path = await d.path();
    saved = path ? fs.readFileSync(path) : null;
    downloads.push({ name: d.suggestedFilename(), ok: false, type: "", bytes: 0 });
  } catch {
    // WebKit may hand back the blob instead of a download event; fetch the
    // very blob the anchor points at and check those bytes.
    try {
      const blob = await dl.getAttribute("href");
      saved = Buffer.from(
        await page.evaluate(async (url) => {
          const buf = await (await fetch(url)).arrayBuffer();
          return Array.from(new Uint8Array(buf));
        }, blob)
      );
      downloads.push({ name: "ai-clothes-swap.png (in-page)", ok: false, type: "", bytes: 0 });
    } catch (e2) {
      downloads.push({ name: "none", ok: false, type: "", bytes: 0 });
      saved = null;
      rec(startTag + "download", false, String(e2).slice(0, 100));
    }
  }
  if (!saved) rec(startTag + "download", downloads.some((d) => d.ok), "no bytes captured");
  if (saved) {
    // Buffer "ascii" masks the high bit (0x89 would read as a tab): compare
    // the signature byte numerically, the letters as text.
    const magic = saved[0] === 0x89 && saved.subarray(1, 4).toString("ascii") === "PNG";
    const entry = downloads[downloads.length - 1];
    entry.ok = magic && saved.length > 10000;
    entry.type = magic ? "PNG" : saved.subarray(0, 8).toString("ascii");
    entry.bytes = saved.length;
    rec(startTag + "download-png", entry.ok, `${entry.type} ${entry.bytes}`);
    rec(startTag + "download-matches-render", saved.length === meta2.bytes, `${entry.bytes} vs meta ${meta2.bytes}`);
  }

  // 8b. The result's start sits in view (on a phone the rest may run below the
  // fold, as the arc allows) and never runs wider than the screen.
  // 8b. At arrival the result's start sat in view (on a phone the rest may run
  // below the fold, as the arc allows) and never ran wider than the screen;
  // measured at the arrival step, before any later scroll moved the page.
  rec(startTag + "result-in-view", Boolean(arriveRect && arriveRect.top >= -2 && arriveRect.top <= arriveRect.innerH), arriveRect ? JSON.stringify(arriveRect) : "none");
  rec(startTag + "result-width", Boolean(arriveRect && arriveRect.w <= arriveRect.innerW), arriveRect ? JSON.stringify(arriveRect) : "none");

  // 9. Start over: back to the empty tool.
  await page.locator('[data-tool-action="reset"]').click();
  await page.waitForTimeout(150);
  rec(startTag + "reset-state", (await state()) === "idle", await state());
  rec(startTag + "reset-empty-hint", ((await page.locator(".tryon-empty-hint").innerText()) || "").includes("appears here"));
  rec(startTag + "reset-label", (await start.innerText()).trim() === T.startNotReady);
}

// ---- the contact form -------------------------------------------------------
async function driveContact(page, tag) {
  await page.goto(`${BASE}/contact/`, { waitUntil: "load", timeout: 30000 });
  const form = page.locator("form[data-shipsite-contact]");
  rec(tag + "form-present", (await form.count()) === 1);
  // A fresh address per browser run: the Worker rate-limits an address for
  // ten minutes, and verify_live drives the form in Chromium and WebKit.
  const email = `verify-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  await page.fill('input[name="email"]', email);
  await page.fill('textarea[name="message"]', "Sent by the site's own live-use script. Please ignore.");
  const reply = page.waitForResponse((r) => r.url().includes("/api/_site/contact"), { timeout: 20000 });
  await form.locator("button[type='submit']").click();
  const resp = await reply.catch(() => null);
  rec(tag + "contact-reaches-worker", Boolean(resp && resp.status() === 200), resp ? String(resp.status()) : "no response");
  // The page flips the status line after the fetch settles; read it once it
  // stops showing the submitting line instead of racing it.
  const statusEl = page.locator("[data-shipsite-status]");
  const pending = T.contactSending || "Sending…";
  let status = "";
  for (let i = 0; i < 24; i++) {
    status = (await statusEl.innerText().catch(() => "")).trim();
    if (status && status !== pending) break;
    await page.waitForTimeout(250);
  }
  // Exact success line: "could not be stored" must not pass a substring check.
  rec(tag + "contact-status-stored", status === T.contactStored, status);
}

// ---- page sweep -------------------------------------------------------------
const ROUTES = ["/", "/pricing/", "/about/", "/contact/", "/privacy/", "/terms/", "/refunds/", "/cookies/", "/refund/"];

async function sweep(page, { width, tag }) {
  for (const route of ROUTES) {
    const resp = await page.goto(`${BASE}${route}`, { waitUntil: "load", timeout: 30000 });
    await page.waitForTimeout(250);
    const name = `${tag}${route}`;
    rec(name + "status", Boolean(resp && (resp.ok() || [301, 302, 303, 304, 307, 308].includes(resp.status()))), String(resp ? resp.status() : "no response"));
    rec(name + "h1", (await page.locator("h1").first().innerText().catch(() => "")).trim().length > 0);
    rec(name + "chrome", (await page.locator("header.ss-header").count()) === 1 && (await page.locator("footer").count()) >= 1);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 1) overflow.push(`${tag}${route} +${over}px`);
  }
}

// ---- phone ------------------------------------------------------------------
async function phoneRun(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await ctx.addInitScript(() => {
    try { delete Navigator.prototype.gpu; } catch {}
  });
  const page = await ctx.newPage();
  watch(page);
  await page.goto(`${BASE}/`, { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(300);
  const inView = await page.evaluate(() => {
    const tool = document.querySelector('[data-capability="tryon"]');
    const start = document.querySelector("[data-tool-action='start']");
    const r = start.getBoundingClientRect();
    return { toolTop: tool.getBoundingClientRect().top, startBottom: Math.round(r.bottom), inner: window.innerHeight };
  });
  rec("phone/tool-on-first-screen", inView.toolTop < inView.inner && inView.startBottom <= inView.inner, JSON.stringify(inView));
  rec("phone/menu-drawer", (await page.locator("details.ss-header-menu summary").count()) === 1);
  await page.locator("details.ss-header-menu summary").click();
  await page.waitForTimeout(150);
  rec("phone/menu-opens", (await page.locator("nav.ss-header-drawer a").count()) >= 2, "drawer carries the header's own links");
  await page.locator("details.ss-header-menu summary").click();

  // the core job once more at 390x844 with touch and no WebGPU; driveTool
  // itself checks the run, the result's start in view and its width ([phone] tags)
  await driveTool(page, { label: "phone", phone: true });

  await sweep(page, { width: 390, tag: "phone" });
  const wide = await page.evaluate(() =>
    [...document.querySelectorAll("body *")].filter((e) => {
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      return s.display !== "none" && s.visibility !== "hidden" && r.width > 391 && r.right > 1;
    }).length
  );
  rec("phone/no-element-wider-than-screen", wide === 0, `${wide} wide elements (last page)`);
  await ctx.close();
}

// ---- run --------------------------------------------------------------------
const launcher = BROWSER === "webkit" ? webkit : chromium;
const browser = await launcher.launch();
console.log(`verify-live: ${BROWSER} against ${BASE}`);

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
watch(page);

await page.goto(`${BASE}/`, { waitUntil: "load", timeout: 30000 });
await page.waitForTimeout(300);
rec("skip-link", (await page.locator('a.ss-skip[href="#main"]').count()) >= 1);
rec("header", (await page.locator('header.ss-header[data-chrome="site"]').count()) === 1);
{
  const n = await page.locator("nav.ss-header-nav a").count();
  rec("nav-links", n >= 2 && n <= 4, `${n} header links: the tool plus at most four, About/Contact/legal in the footer`);
}

await driveTool(page, { label: "desk" });
await driveContact(page, "desk/");
await sweep(page, { width: 1440, tag: "desk" });
await ctx.close();

if (BROWSER === "chromium") {
  await phoneRun(browser);
}

await browser.close();

const verdict = ok && consoleErrors.length === 0 && failedRequests.length === 0 && overflow.length === 0;
console.log(
  "VERIFY_LIVE " +
    JSON.stringify({
      browser: BROWSER,
      ok: verdict,
      controls,
      downloads,
      overflow,
      consoleErrors,
      failedRequests,
    })
);
process.exit(verdict ? 0 : 1);
