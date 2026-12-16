// The contact page: the form where the eye lands, the first section's
// guidance beside it, the rest of the sections below in the order the content
// carries them, and the action back to the tool.

import { Closing, inline, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import ContactForm from "./ContactForm";
import type { NativeRouteProps } from "./registry";

export default function ContactPage({ route, content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const [first, ...rest] = content.sections;
  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <Section id="top" level={1} title={content.h1} lead={content.heroText} />
        <Section
          id="write"
          aside={
            first ? (
              <div id="what-to-write" className="contact-aside">
                <h2>{first.title}</h2>
                {first.body ? inline(first.body) : null}
              </div>
            ) : undefined
          }
        >
          <ContactForm t={t} />
        </Section>
        {rest.map((section) => (
          <Section key={section.id} id={section.id} title={section.title}>
            {section.body ? <p>{inline(section.body)}</p> : null}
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
