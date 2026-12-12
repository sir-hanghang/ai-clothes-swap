// The site's shared chrome: the header bar (brand, nav links, account, phone
// menu) and the footer (link columns, small print). Every page renders them.
// The look comes from the layout kit's classes (app/frame.css) plus the site's
// own globals.css; every word the chrome itself writes comes from
// lib/ui-strings.ts, and the nav, footer groups, brand mark and footer note
// come from the page's SiteConfig prop — this module never imports
// lib/site-config itself, so it is safe in any component tree.

import { Brand, Footer } from "@/components/Layout";
import { SiteEvents } from "@/components/SiteEvents";
import { AccountArea } from "@/components/AccountArea";
import { uiStringsFor } from "@/lib/ui-strings";
import type { SiteConfig } from "@/lib/site-config";

type ChromeProps = { config: SiteConfig; pathname: string; lang?: string };

/** The header: the brand mark on the left, the nav links grouped beside it,
 * the account at the right end of the same row, and one drawer on a phone
 * that carries the same links plus the account as a list. */
export function SiteHeader({ config, pathname, lang }: ChromeProps) {
  const t = uiStringsFor(lang ?? config.language);
  const links = (config.nav ?? []).map((item) => {
    const current = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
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
            <AccountArea />
            {links.length ? (
              <details className="ss-header-menu">
                <summary aria-label={t.menuOpen}>
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <path d="M3 6h14M3 10h14M3 14h14" />
                  </svg>
                </summary>
                <nav className="ss-header-drawer" aria-label={t.menuOpen}>
                  {links}
                  <AccountArea layout="list" />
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
export function SiteFooter({ config, lang }: Omit<ChromeProps, "pathname">) {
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
