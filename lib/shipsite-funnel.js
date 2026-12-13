// The selling funnel's one delegate (lib/shipsite-funnel.js, platform-owned: the build writes it from
// shared/selling-funnel.ts FUNNEL_RUNTIME_SOURCE every time). It reports paywall_shown and cta_click from the
// data-shipsite-paywall / data-shipsite-cta marks; the first install on a page wins.
const TAG = /^[a-z0-9][a-z0-9_.:-]{0,39}$/i;
const HEX16 = /^[0-9a-f]{16}$/;
const KEY = "shipsite_sfr";

function tags(el) {
  const props = {};
  const fields = [["data-shipsite-moment", "moment"], ["data-shipsite-offer", "offer"], ["data-product", "product"], ["data-shipsite-variant", "variant"], ["data-experiment", "experiment"]];
  for (const [attr, prop] of fields) {
    const value = el.getAttribute(attr) || "";
    if (value && TAG.test(value)) props[prop] = value;
  }
  return props;
}

export function installShipsiteFunnel(track) {
  const w = typeof window === "undefined" ? null : window;
  if (!w || typeof track !== "function") return;
  if (w.__shipsiteFunnel) return w.__shipsiteFunnel;
  const mayLink = typeof w.__shipsiteFunnelLinkAllowed === "function"
    ? () => { try { return w.__shipsiteFunnelLinkAllowed() === true; } catch { return false; } }
    : () => false;
  let ref = "";
  const readRef = () => {
    if (!mayLink()) return "";
    try {
      const fromUrl = new URLSearchParams(w.location.search).get("sfr");
      if (fromUrl && HEX16.test(fromUrl)) { w.sessionStorage.setItem(KEY, fromUrl); return fromUrl; }
      const kept = w.sessionStorage.getItem(KEY);
      if (kept && HEX16.test(kept)) return kept;
      const made = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
      w.sessionStorage.setItem(KEY, made);
      return made;
    } catch { return ""; }
  };
  ref = readRef();
  const decorate = (root) => {
    if (!ref || !root.querySelectorAll) return;
    const links = root.matches?.("a[data-shipsite-checkout]") ? [root] : Array.from(root.querySelectorAll("a[data-shipsite-checkout]"));
    for (const a of links) {
      try {
        const href = a.getAttribute("href") || "";
        const url = new URL(href, w.location.href);
        if (url.origin === w.location.origin && !url.searchParams.get("sfr")) {
          url.searchParams.set("sfr", ref);
          a.setAttribute("href", url.pathname + (url.search || "") + (url.hash || ""));
        }
      } catch { /* leave the link as it is */ }
    }
  };
  const seen = new WeakSet();
  let io = null;
  const reportShown = (el) => {
    if (seen.has(el)) return;
    seen.add(el);
    track("paywall_shown", tags(el));
  };
  const scan = (root) => {
    if (!root.querySelectorAll) return;
    decorate(root);
    const cards = root.matches?.("[data-shipsite-paywall]") ? [root] : Array.from(root.querySelectorAll("[data-shipsite-paywall]"));
    for (const card of cards) {
      if (io && !seen.has(card)) io.observe(card);
      else reportShown(card);
    }
  };
  if (typeof IntersectionObserver === "function") {
    io = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) { io.unobserve(entry.target); reportShown(entry.target); }
    }, { threshold: 0.4 });
  }
  scan(document);
  new MutationObserver((changes) => {
    for (const change of changes) {
      change.addedNodes.forEach((node) => { if (node instanceof Element) scan(node); });
    }
  }).observe(document.documentElement, { subtree: true, childList: true });
  document.addEventListener("click", (event) => {
    const el = event.target instanceof Element ? event.target.closest("[data-shipsite-cta]") : null;
    if (!el) return;
    track("cta_click", tags(el));
  }, true);
  w.__shipsiteFunnel = {
    get ref() { return ref; },
    refresh() { ref = readRef(); scan(document); },
  };
  return w.__shipsiteFunnel;
}
