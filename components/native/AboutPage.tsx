// The about page: what the tool is, how it works, what it does not do, and
// who runs it.

import { Cards, inline, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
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

export default function AboutPage({ content, config }: NativeRouteProps) {
  const primary = content.ctas.find((cta) => cta.primary);
  const sections = (content.sections as unknown as AboutSection[]) ?? [];
  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <Section id="top" level={1} className="[&_h1]:text-display lg:[&_h1]:text-5" title={content.h1} lead={content.heroText}>
          {primary && <p><a className="ss-primary" href={primary.href}>{primary.label}</a></p>}
        </Section>
        {sections.map((section) => (
          <Section key={section.id} id={section.id} title={section.title}>
            {section.aside || section.points ? (
              <Cards>
                <div>
                  {section.points ? (
                    <ul className="ss-stack">{section.body?.split(/(?<=\.) /).map(sentence => <li key={sentence}>{inline(sentence)}</li>)}</ul>
                  ) : <p>{inline(section.body ?? "")}</p>}
                </div>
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
      </main>
      <SiteFooter config={config} />
    </>
  );
}
