// The home page: the fitting-room mirror first. One headline line, then the
// tool itself, then the hero text as the intro under it with the page's two
// calls to action, then the page's sections in the order the content carries
// them — the worked example sits beside the photo tips, and the limits
// section carries the one action back to the tool.

import { HeroTool, inline, Points, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { ReactNode } from "react";
import TryonTool from "./TryonTool";
import type { NativeRouteProps } from "./registry";

type HomeSection = NativeRouteProps["content"]["sections"][number];

function ExampleAside({ example }: { example: HomeSection }) {
  return (
    <div className="tryon-example">
      <h3 id="example-title">{example.title}</h3>
      {example.body ? <p>{inline(example.body)}</p> : null}
      {example.steps?.length ? (
        <ol className="tryon-steps">
          {example.steps.map((step) => (
            <li key={step.title}>
              <strong>{step.title}</strong>
              <span>{inline(step.body)}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function FlowDiagram() {
  return (
    <figure className="tryon-flow" aria-label="How a try-on is made, from two photos to one saved comparison">
      <div className="tryon-flow-step">
        <strong>Your photo</strong>
        <span>front-facing, stays on your device</span>
      </div>
      <div className="tryon-flow-step">
        <strong>The garment image</strong>
        <span>flat lay or product shot</span>
      </div>
      <div className="tryon-flow-step">
        <strong>The fit</strong>
        <span>width, height, blend</span>
      </div>
      <div className="tryon-flow-step tryon-flow-result">
        <strong>Side-by-side comparison</strong>
        <span>made in your browser, nothing uploads</span>
      </div>
      <div className="tryon-flow-step">
        <strong>Download</strong>
        <span>one picture, saved locally</span>
      </div>
    </figure>
  );
}

export default function HomePage({ route, content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const example = content.sections.find((section) => section.id === "example");

  const intro: ReactNode = (
    <>
      <p className="lead">{inline(content.heroText)}</p>
      {content.ctas?.length ? (
        <p className="tryon-ctas">
          {content.ctas.map((cta) =>
            cta.primary ? (
              <a key={cta.href} className="ss-quiet" href={cta.href}>
                {cta.label}
              </a>
            ) : (
              <a key={cta.href} className="ss-secondary" href={cta.href}>
                {cta.label}
              </a>
            ),
          )}
        </p>
      ) : null}
    </>
  );

  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <HeroTool id="tryon-hero" title={content.h1} intro={intro}>
          <TryonTool t={t} />
        </HeroTool>
        {content.sections.map((section) => {
          // The worked example is rendered beside the photo tips below, in
          // the order the content carries it.
          if (section.id === "example") return null;
          if (section.id === "photo-tips") {
            return (
              <Section
                key={section.id}
                id={section.id}
                title={section.title}
                lead={section.body}
                aside={example ? <ExampleAside example={example} /> : undefined}
              >
                {section.items?.length ? <Points items={section.items} /> : null}
              </Section>
            );
          }
          if (section.id === "limits") {
            return (
              <Section
                key={section.id}
                id={section.id}
                title={section.title}
                aside={
                  <a className="ss-secondary" href="#tool">
                    {t.asideAction}
                  </a>
                }
              >
                {inline(section.body)}
              </Section>
            );
          }
          return (
            <Section key={section.id} id={section.id === "tool" ? "about-the-tool" : section.id} title={section.title}>
              {inline(section.body)}
              {section.id === "tool" ? <FlowDiagram /> : null}
            </Section>
          );
        })}
      </main>
      <SiteFooter config={config} />
    </>
  );
}
