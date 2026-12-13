// The about page: what the tool is, how it works, what it does not do, and
// who runs it — the reading column the article role expects, ending at the
// tool.

import { Closing, inline, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";

export default function AboutPage({ route, content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <Section id="top" level={1} className="[&_h1]:text-display lg:[&_h1]:text-5" title={content.h1} lead={content.heroText} />
        {content.sections.map((section) => (
          <Section key={section.id} id={section.id} title={section.title}>
            {section.body ? inline(section.body) : null}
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
