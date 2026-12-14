// The about page: what the tool is, how it works, what it does not do, and
// who runs it — the reading column the article role expects, ending at the
// tool.

import { Cards, Closing, inline, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";

type AboutFact = { label: string; value: string };
type AboutPoint = { title: string; text: string };
type AboutSection = {
  id: string;
  title: string;
  body?: string;
  /** The test method as a short list the visitor can scan. */
  points?: AboutPoint[];
  /** Key facts beside the prose: what the tool does, at a glance. */
  aside?: AboutFact[];
};

/** The key numbers beside a section's prose, as a definition list in the section's aside column. */
function FactAside({ facts }: { facts: readonly AboutFact[] }) {
  return (
    <dl>
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function AboutPage({ route, content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const sections = (content.sections as unknown as AboutSection[]) ?? [];
  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <Section id="top" level={1} className="[&_h1]:text-display lg:[&_h1]:text-5" title={content.h1} lead={content.heroText} />
        {sections.map((section) => (
          <Section key={section.id} id={section.id} title={section.title}>
            {section.aside || section.points ? (
              <Cards>
                <div><p>{inline(section.body ?? "")}</p></div>
                {section.aside ? <aside><FactAside facts={section.aside} /></aside> : (
                  <figure>
                    <div className="ss-scroll">
                      <table aria-labelledby={`${section.id}-title`}>
                        <tbody>
                          {section.points?.map(({ title, text }) => (
                            <tr key={title}>
                              <th scope="row">{title}</th>
                              <td>{text}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </figure>
                )}
              </Cards>
            ) : section.body ? <p>{inline(section.body)}</p> : null}
          </Section>
        ))}
        <Closing
          id="try-it"
          title={t.docBackTitle}
          action={
            <a className="ss-secondary" href="/">
              {t.asideAction}
            </a>
          }
        />
      </main>
      <SiteFooter config={config} />
    </>
  );
}
