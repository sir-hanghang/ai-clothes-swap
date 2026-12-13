// The about page: what the tool is, how it works, what it does not do, and
// who runs it — the reading column the article role expects, ending at the
// tool.

import { Closing, inline, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";

type AboutFact = { label: string; value: string };
type AboutPoint = { title?: string; text?: string };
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
          <Section
            key={section.id}
            id={section.id}
            title={section.title}
            aside={section.aside?.length ? <FactAside facts={section.aside} /> : undefined}
          >
            {section.body ? inline(section.body) : null}
            {section.points?.length ? (
              <div className="ss-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">What we check</th>
                      <th scope="col">What passes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {section.points.map((point) => (
                      <tr key={point.title}>
                        <th scope="row">{point.title}</th>
                        <td>{point.text}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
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
