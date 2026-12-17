import { inline, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";

export default function PrivacyPage({ content, config }: NativeRouteProps) {
  const updated = "2026-12-12";
  const t = uiStringsFor(config.language);
  const updatedNode = (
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
  );

  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <Section id="top" level={1} className="[&_h1]:text-display" title={content.h1} lead={content.heroText}>
          {updatedNode}
        </Section>
        {content.sections.filter(s => !["processors", "retention"].includes(s.id)).map((section) => (
          <Section key={section.id} id={section.id} title={section.title}>
            {section.body?.split(/\n\n| (?=This site is an independent, unofficial reference)/).map(text => (
              <p key={text} id={section.id === "rights-contact" && text.startsWith("This site is an independent") ? "non-affiliation" : undefined}>
                {inline(text)}
              </p>
            ))}
            {([section, ...(section.id === "your-files"
              ? content.sections.filter(s => ["processors", "retention"].includes(s.id))
              : [])]).filter(group => group !== section || group.items?.length).map(group => (
              <div key={group.id}>
                {group !== section && <h3 id={group.id}>{group.title}</h3>}
                {group !== section && group.body && <p>{inline(group.body)}</p>}
                {group.items?.length ? (
                  <div className="ss-scroll">
                    <table className="data-table" aria-label={group.title}>
                      {group.items.map((item) => (
                        <tbody key={item.title}>
                          <tr><th scope="rowgroup">{item.title}</th></tr>
                          <tr><td>{inline(item.body)}</td></tr>
                        </tbody>
                      ))}
                    </table>
                  </div>
                ) : null}
              </div>
            ))}
            {section.id === "rights-contact" && content.ctas.map(({href, label}) => (
              <p key={href}><a href={href}>{label}</a></p>
            ))}
          </Section>
        ))}
      </main>
      <SiteFooter config={config} />
    </>
  );
}
