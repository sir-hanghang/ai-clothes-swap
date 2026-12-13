#!/usr/bin/env node
// Independent recomputation of the try-on composite. Runs the tool once on
// generated inputs, then reads pixels back out of the rendered result and
// checks each region against the geometry the tool documents:
//   canvas 576x864; two 287px panels; 2px berry seam at x 287..289;
//   44px label strip; 14px pad; the person drawn to fit its box; the garment
//   drawn at width round(boxW * fitW/100), height scaled from its own aspect,
//   centred in the box, top at dy + round(dh * fitY/100), blended at fitO.
// One MEASURE line per question; exit 0 only when every one is in bounds.

let pw;
try {
  pw = await import("playwright");
} catch {
  const { createRequire } = await import("node:module");
  pw = createRequire("/root/.shipsite/qa/qa-runtime/node_modules/playwright/index.js")("playwright");
}
const { chromium } = pw;
import { deflateSync } from "node:zlib";

const BASE = (process.env.SHIPSITE_URL || "").replace(/\/+$/, "");
if (!BASE) {
  console.error("SHIPSITE_URL is required");
  process.exit(2);
}

// ---- fixtures (same encoder as checks/verify-live.mjs) ---------------------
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
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
const PERSON_BG = [216, 210, 204];
const FIGURE = [110, 90, 78];
const GARMENT = [29, 78, 216];
const BERRY = [179, 18, 63]; // the seam, --accent #B3123F
const personPng = encodePNG(480, 720, (x, y) => {
  if (Math.hypot(x - 240, y - 150) <= 80) return FIGURE;
  if (x >= 120 && x <= 360 && y >= 260) return FIGURE;
  return PERSON_BG;
});
const garmentPng = encodePNG(300, 360, () => GARMENT);

// ---- the documented geometry, recomputed here ------------------------------
const CANVAS = { w: 576, h: 864, seam: 2 };
const PANEL = (CANVAS.w - CANVAS.seam) / 2; // 287
const LABEL_H = 44;
const PAD = 14;
const RX = PANEL + CANVAS.seam; // right panel's x origin: 289
function personRect() {
  const boxW = PANEL - 2 * PAD; // 259
  const boxH = CANVAS.h - LABEL_H - PAD; // 806
  const s = Math.min(boxW / 480, boxH / 720); // 0.53958…
  return {
    dx: PAD + Math.round((boxW - Math.round(480 * s)) / 2),
    dy: LABEL_H + Math.round((boxH - Math.round(720 * s)) / 2),
    dw: Math.round(480 * s),
    dh: Math.round(720 * s),
  };
}
function garmentRect(fitW, fitY) {
  const p = personRect();
  const boxW = PANEL - 2 * PAD;
  const gw = Math.round((boxW * fitW) / 100);
  const gh = Math.round((gw * 360) / 300);
  return {
    x: RX + p.dx + Math.round((boxW - gw) / 2),
    y: p.dy + Math.round((p.dh * fitY) / 100),
    w: gw,
    h: gh,
  };
}
function near(actual, expected, tol, label, extra = "") {
  const d = Math.max(...[0, 1, 2].map((i) => Math.abs(actual[i] - expected[i])));
  const pass = d <= tol;
  console.log(
    `MEASURE ${JSON.stringify({
      name: label,
      ok: pass,
      value: actual.join(","),
      unit: "rgb",
      detail: `expected ${expected.join(",")} ±${tol}${extra}`,
    })}`
  );
  return pass;
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`${BASE}/`, { waitUntil: "load", timeout: 30000 });
const file = (buffer, name) => ({ name, mimeType: "image/png", buffer });
await page.setInputFiles("#tryon-person", file(personPng, "me.png"));
await page.setInputFiles("#tryon-garment", file(garmentPng, "jacket.png"));
await page.locator("[data-tool-action='start']").click();
await page.waitForSelector("img.tryon-result-img", { timeout: 15000, state: "visible" });

// A function does not survive the page→Node boundary, so the frame comes back
// as base64 RGBA and sampling happens here in Node.
async function readPixels() {
  return page.evaluate(async () => {
    const img = document.querySelector("img.tryon-result-img");
    const blob = await (await fetch(img.src)).blob();
    const bmp = await createImageBitmap(blob);
    const cv = document.createElement("canvas");
    cv.width = bmp.width;
    cv.height = bmp.height;
    const cx = cv.getContext("2d");
    cx.drawImage(bmp, 0, 0);
    const u8 = new Uint8Array(cx.getImageData(0, 0, cv.width, cv.height).data.buffer);
    let bin = "";
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return { w: cv.width, h: cv.height, b64: btoa(bin) };
  });
}
const frameOf = (im) => Buffer.from(im.b64, "base64");
const pxAt = (im, buf, x, y) => {
  const i = (y * im.w + x) * 4;
  return [buf[i], buf[i + 1], buf[i + 2]];
};

let ok = true;
const px = await readPixels();
const pxBytes = frameOf(px);
const at = (x, y) => pxAt(px, pxBytes, x, y);
ok = (px.w === 576 && px.h === 864) && ok;
console.log(`MEASURE ${JSON.stringify({ name: "canvas is 576x864", ok: px.w === 576 && px.h === 864, value: `${px.w}x${px.h}`, unit: "px", detail: "fixed output" })}`);

const p = personRect();
// left panel: the person photo, placed by the fit-to-box rule
ok = near(at(143, 334), FIGURE, 16, "left panel: figure head", " (dx+240s, dy+150s)") && ok;
ok = near(at(140, 500), FIGURE, 16, "left panel: figure body") && ok;
ok = near(at(40, 300), PERSON_BG, 16, "left panel: photo backdrop") && ok;
// right panel: the same person, untouched (same point, offset by RX)
ok = near(at(RX + 40, 300), PERSON_BG, 16, "right panel: backdrop matches left") && ok;
ok = near(at(RX + 140, 550), FIGURE, 16, "right panel: figure matches left") && ok;
// the seam between the panels
ok = near(at(288, 500), BERRY, 16, "seam is the berry accent") && ok;

async function withFit(name, w, y, o) {
  await page.locator("details.ss-tool-more summary").first().click();
  const before = await page.getAttribute("img.tryon-result-img", "src");
  await page.fill("#tryon-fit-w", String(w));
  await page.fill("#tryon-fit-y", String(y));
  await page.fill("#tryon-fit-o", String(o));
  await page
    .waitForFunction((prev) => document.querySelector("img.tryon-result-img")?.getAttribute("src") !== prev, before, { timeout: 4000 })
    .catch(() => {});
  await page.waitForTimeout(120);
  const out = await readPixels();
  const ob = frameOf(out);
  const oat = (x, y) => pxAt(out, ob, x, y);
  const g = garmentRect(w, y);
  const cx = Math.round(g.x + g.w / 2);
  const cy = Math.round(g.y + g.h / 2);
  const inside = oat(cx, cy);
  let pass = true;
  if (o >= 100) {
    pass = near(inside, GARMENT, 16, `${name}: garment centre`, ` rect ${g.x},${g.y} ${g.w}x${g.h}`);
  } else {
    // The right panel holds the untouched photo at the mirrored point — the
    // true pixel under the garment, whatever part of the figure it lands on.
    const under = oat(RX + cx, cy);
    const blend = GARMENT.map((c, i) => Math.round((c * o) / 100 + (under[i] * (100 - o)) / 100));
    pass = near(inside, blend, 12, `${name}: blend at ${o}%`, ` under [${under.join(",")}]`) && pass;
  }
  // a point that must stay outside the garment band
  const above = oat(cx, p.dy + 20);
  pass = near(above, PERSON_BG, 16, `${name}: above the band is still the photo`) && pass;
  await page.locator("details.ss-tool-more summary").first().click();
  return pass;
}

ok = (await withFit("defaults 42/28/100", 42, 28, 100)) && ok;
ok = (await withFit("fit-y 40", 42, 40, 100)) && ok;
ok = (await withFit("fit-w 60", 60, 28, 100)) && ok;
ok = (await withFit("fit-o 50", 60, 28, 50)) && ok;

// the meta mirror and the PNG it names agree
const meta = JSON.parse((await page.getAttribute("img.tryon-result-img", "data-tool-output-meta")) || "{}");
const bytes = meta.dataUrl ? Buffer.from(meta.dataUrl.split(",")[1], "base64") : null;
const metaOk = Boolean(bytes && bytes[0] === 0x89 && bytes.subarray(1, 4).toString("ascii") === "PNG" && bytes.length === meta.bytes);
ok = metaOk && ok;
console.log(`MEASURE ${JSON.stringify({ name: "meta bytes match the PNG", ok: metaOk, value: bytes ? bytes.length : 0, unit: "bytes", detail: `meta.bytes ${meta.bytes}` })}`);

await browser.close();
process.exit(ok ? 0 : 1);
