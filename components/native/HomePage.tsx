// The home page: the fitting-room mirror first. One headline line, then the
// tool itself, then the hero text as the intro under it with the page's two
// calls to action, then the page's sections in the order the content carries
// them — the worked example sits beside the photo tips.

import { HeroTool, inline, Points, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { ReactNode } from "react";
import TryonTool from "./TryonTool";
import type { NativeRouteProps } from "./registry";

type HomeSection = NativeRouteProps["content"]["sections"][number];

function OverlayDiagram() {
  return (
    <figure>
      <svg viewBox="0 0 600 158" role="img" aria-label="A front-facing portrait plus a striped shirt, fitted over the same portrait">
        <defs>
          <g id="portrait" fill="#b67558">
            <path d="M-11 44v19Q-46 68-49 86l-9 60H58l-9-60Q46 68 11 63V44" />
            <ellipse cy="34" rx="21" ry="25" />
            <path fill="#392d37" d="M-21 36Q-28 5 0 5T21 36L12 20Q0 29-17 28Z" />
            <path fill="#524558" d="M-28 67Q0 102 28 67L36 146H-36Z" />
          </g>
          <pattern id="stripes" patternUnits="userSpaceOnUse" width="12" height="12">
            <rect width="12" height="12" fill="#176459" />
            <rect width="12" height="3" fill="#fff5df" />
          </pattern>
          <path id="shirt" fill="url(#stripes)" stroke="#134a43" d="M-15 62Q0 86 15 62L43 70 62 99 39 111 34 103 37 146H-37L-34 103-39 111-62 99-43 70Z" />
        </defs>
        <use href="#portrait" x="85" />
        <use href="#shirt" x="300" y="-27" />
        <use href="#portrait" x="515" />
        <use href="#shirt" x="515" />
        <path d="M180 79h24M192 67v24M390 79h35l-12-12m12 12-12 12" stroke="currentColor" strokeWidth="3" fill="none" />
      </svg>
    </figure>
  );
}

function ExampleAside({ example }: { example: HomeSection }) {
  return (
    <div className="tryon-example">
      <h3 id="example-title">{example.title}</h3>
      {example.body ? <p>{inline(example.body)}</p> : null}
      {example.steps?.length ? (
        <ol className="tryon-steps">
          {example.steps.map((step) => (
            <li key={step.title}>
              <strong>{step.title}</strong>{" "}{inline(step.body)}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

export default function HomePage({ route, content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const example = content.sections.find((section) => section.id === "example");

  const intro: ReactNode = (
    <>
      <p className="lead">{inline(content.heroText)}</p>
      <small>Last updated <time dateTime="2026-12-13">December 13, 2026</time></small>
      {content.ctas?.length ? (
        <p className="tryon-ctas">
          {content.ctas.map((cta) =>
            cta.primary ? (
              <a key={cta.href} className="ss-quiet" href={cta.href}>
                {cta.label}
              </a>
            ) : (
              <a key={cta.href} className="ss-secondary" data-shipsite-cta="compare-plans" href={cta.href}>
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
          return (
            <Section key={section.id} id={section.id === "overlay-limits" ? "limits" : section.id === "tool" ? "about-the-tool" : section.id} title={section.title}>
              {section.id === "overlay-limits" ? <div id="overlay-limits">{inline(section.body)}</div> : inline(section.body)}
              {section.id === "overlay-limits" ? <OverlayDiagram /> : null}
            </Section>
          );
        })}
      </main>
      <SiteFooter config={config} />
    </>
  );
}
