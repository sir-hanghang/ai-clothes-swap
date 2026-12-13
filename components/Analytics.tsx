"use client";
// The owner's analytics tags (lib/site-config.json, `analyticsTags` — Shipsite
// keeps that object current). Rendered on every page from the root layout; the
// component itself draws nothing and on the production build only appends one
// script per configured tag to <head>. The preview never measures.
import { useEffect } from "react";
import { siteConfig } from "../lib/site-config";

type AnalyticsTags = {
  ga4?: string;
  gtm?: string;
  clarity?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

// Every address this file may name (worker.mjs's measurement allowlist and the
// CSP manifest already permit them): the four vendors' bootstrap URLs plus the
// owner-configured Plausible src read from the config. Nothing else.
const GA4_SRC = "https://www.googletagmanager.com/gtag/js";
const GTM_SRC = "https://www.googletagmanager.com/gtm.js";
const CLARITY_SRC = "https://www.clarity.ms/tag/";
const CLOUDFLARE_SRC = "https://static.cloudflareinsights.com/beacon.min.js";

export default function Analytics(): null {
  useEffect(() => {
    // The production build only: NEXT_PUBLIC_BUILD_ENV is inlined at build
    // time, so a preview build compiles this gate to false and never loads.
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = siteConfig.analyticsTags as AnalyticsTags | undefined;
    if (!tags || typeof tags !== "object") return;

    const head = document.head;
    const load = (src: string, attrs: Record<string, string> = {}) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
      head.appendChild(script);
    };
    const scope = window as typeof window & {
      dataLayer?: unknown[];
      gtag?: (...args: unknown[]) => void;
      clarity?: ((...args: unknown[]) => void) & { q?: unknown[] };
    };

    if (typeof tags.ga4 === "string" && tags.ga4) {
      scope.dataLayer = scope.dataLayer || [];
      scope.gtag = function gtag(...args: unknown[]) {
        scope.dataLayer?.push(args);
      };
      scope.gtag("js", new Date());
      scope.gtag("config", tags.ga4);
      load(`${GA4_SRC}?id=${encodeURIComponent(tags.ga4)}`);
    }

    if (typeof tags.gtm === "string" && tags.gtm) {
      scope.dataLayer = scope.dataLayer || [];
      scope.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      load(`${GTM_SRC}?id=${encodeURIComponent(tags.gtm)}`);
    }

    if (typeof tags.clarity === "string" && tags.clarity) {
      scope.clarity =
        scope.clarity ||
        function clarity(...args: unknown[]) {
          const fn = scope.clarity as ((...args: unknown[]) => void) & { q?: unknown[] };
          fn.q = fn.q || [];
          fn.q.push(args);
        };
      load(`${CLARITY_SRC}${encodeURIComponent(tags.clarity)}`);
    }

    if (typeof tags.cloudflare === "string" && tags.cloudflare) {
      load(CLOUDFLARE_SRC, { "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }) });
    }

    if (typeof tags.plausible?.src === "string" && tags.plausible.src && typeof tags.plausible.domain === "string" && tags.plausible.domain) {
      load(tags.plausible.src, { "data-domain": tags.plausible.domain });
    }
  }, []);
  return null;
}
