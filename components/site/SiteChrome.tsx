"use client";

// The site's shared chrome: the header bar (brand, nav links, phone menu) and
// the footer (link columns, small print). Every page renders them.
// The look comes from the layout kit's classes (app/frame.css) plus the site's
// own globals.css; every word the chrome itself writes comes from
// lib/ui-strings.ts, and the nav, footer groups, brand mark and footer note
// come from the page's SiteConfig prop — this module never imports
// lib/site-config itself, so it is safe in any component tree.
//
// Accounts and payments are on: the header's right end carries the
// AccountArea (Sign in with Google, then the account menu), and the phone
// drawer carries it as a list. The pricing page sells with checkout links.

import { usePathname } from "next/navigation";
import { AccountArea } from "@/components/AccountArea";
import { Brand, Footer } from "@/components/Layout";
import { SiteEvents } from "@/components/SiteEvents";
import { uiStringsFor } from "@/lib/ui-strings";
import type { SiteConfig } from "@/lib/site-config";

type ChromeProps = { config: SiteConfig; currentPath?: string; lang?: string };

/** A billing tier id in the plan's name the visitor reads. */
function planName(planId: string): string {
  if (planId === "free") return "Free";
  if (planId === "pack-20") return "20 Cloud Try-ons";
  return planId.startsWith("pro") ? "Pro" : "Plus";
}

/** The header: the brand mark on the left, the nav links grouped beside it,
 * and one drawer on a phone that carries the same links. aria-current comes
 * from usePathname(), so it does not depend on each page passing currentPath;
 * a page may still pass currentPath to pin the active link. */
export function SiteHeader({ config, currentPath, lang }: ChromeProps) {
  const t = uiStringsFor(lang ?? config.language);
  const pathname = usePathname();
  const path = currentPath ?? pathname ?? "";
  const links = (config.nav ?? []).map((item) => {
    const current = path === item.href || (item.href !== "/" && path.startsWith(item.href));
    return (
      <a key={item.href} href={item.href} aria-current={current ? "page" : undefined}>
        {item.label}
      </a>
    );
  });
  return (
    <>
      <a className="ss-skip" href="#main">
        {t.skipToContent}
      </a>
      <header className="ss-header ss-lines" data-chrome="site">
        <SiteEvents />
        <div className="ss-header-row">
          <Brand
            name={config.brandName}
            logo={<img src={config.brandLogo ?? "/brand/logo.svg"} alt="" width={30} height={30} />}
            href="/"
          />
          {links.length ? (
            <nav className="ss-header-nav" aria-label={t.navLabelMain}>
              {links}
            </nav>
          ) : null}
          <div className="ss-header-actions">
            <AccountArea planName={planName} />
            {links.length ? (
              <details className="ss-header-menu">
                <summary aria-label={t.menuOpen}>
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <path d="M3 6h14M3 10h14M3 14h14" />
                  </svg>
                </summary>
                <nav className="ss-header-drawer" aria-label={t.menuOpen}>
                  {links}
                  <AccountArea layout="list" planName={planName} />
                </nav>
              </details>
            ) : null}
          </div>
        </div>
      </header>
    </>
  );
}

/** The footer: one column per link group (every page is listed in one), then
 * the small print: the copyright, the config's footer note, the ShipSite
 * credit. */
export function SiteFooter({ config, lang }: Omit<ChromeProps, "currentPath">) {
  const t = uiStringsFor(lang ?? config.language);
  return (
    <Footer
      smallprint={
        <>
          <p>{t.footerCopyright}</p>
          {config.footerNote ? <p>{config.footerNote}</p> : null}
          <p>
            <a className="ss-quiet" href="https://shipsite.ai/" rel="noreferrer">
              {t.footerCredit}
            </a>
          </p>
        </>
      }
    >
      {(config.footerGroups ?? []).map((group) => (
        <nav key={group.title} aria-label={group.title}>
          <p className="ss-footer-heading">{group.title}</p>
          <ul className="ss-footer-links">
            {group.links.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      ))}
    </Footer>
  );
}
