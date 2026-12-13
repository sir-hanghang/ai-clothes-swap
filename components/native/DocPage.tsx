// The legal and document pages (privacy, terms, refunds, cookies, refund):
// these five are drawn the same way — one reading column with the page's
// title and lede, its sections in the order the content carries them, its
// tables where the content carries one, its items as a scannable list, its
// questions if it has any, and the one action back to the tool. Each route
// keeps its own thin page component on top of this renderer.

import { Faq, inline, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";

type DocTable = { head: string[]; rows: string[][] };
type DocSection = {
  id: string;
  title: string;
  body?: string;
  items?: { title: string; body: string }[];
  table?: DocTable;
};

export function DocPage({ route, content, config, updated }: NativeRouteProps & { updated?: string }) {
  const t = uiStringsFor(config.language);
  const sections = (content.sections as unknown as DocSection[]) ?? [];
  const updatedNode = updated ? (
    <p className="doc-updated">
      {t.docUpdated}{" "}
      <time dateTime={updated}>
        {new Date(`${updated}T00:00:00Z`).toLocaleDateString(config.language, {
          year: "numeric",
          month: "long",
          day: "numeric",
          timeZone: "UTC",
        })}
      </time>
    </p>
  ) : null;

  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <Section id="top" level={1} title={content.h1} lead={content.heroText}>
          {updatedNode}
        </Section>
        {sections.map((section) => (
          <Section key={section.id} id={section.id} title={section.title}>
            {section.body ? inline(section.body) : null}
            {section.table ? (
              <div className="ss-scroll">
                <table>
                  <thead>
                    <tr>
                      {section.table.head.map((column) => (
                        <th key={column} scope="col">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {section.table.rows.map((row) => (
                      <tr key={row[0]}>
                        <th scope="row">{row[0]}</th>
                        {row.slice(1).map((cell) => (
                          <td key={cell}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {section.items?.length ? (
              <ul className="doc-items">
                {section.items.map((item) => (
                  <li key={item.title}>
                    <strong>{item.title}</strong>
                    <span>{inline(item.body)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Section>
        ))}
        {content.faq?.length ? (
          <Section id="faq" title={t.docFaqTitle}>
            <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
          </Section>
        ) : null}
        <Section id="try-the-tool" title={t.docBackTitle} aside={<a className="ss-secondary" href="/">{t.asideAction}</a>}>
          <p>{t.docBackLine}</p>
        </Section>
      </main>
      <SiteFooter config={config} />
    </>
  );
}
