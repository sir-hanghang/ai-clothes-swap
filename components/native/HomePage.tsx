// The home page: the fitting-room mirror first. One headline line, then the
// tool itself, then the hero text as the intro under it with the page's two
// calls to action, then the page's sections in the order the content carries
// them — the worked example sits after the photo tips.

import { Closing, HeroTool, inline, Points, Section } from "@/components/Layout";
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

function WorkedExample({ example }: { example: HomeSection }) {
  return (
    <div className="tryon-example">
      <h3 id="example-title">{example.title}</h3>
      {example.body ? <p>{inline(example.body)}</p> : null}
      {example.steps?.length ? (
        <Points ordered items={example.steps.map(step => ({ title: step.title, text: step.body }))} />
      ) : null}
      <figure className="tryon-example-figure">
        <img
          src="/images/example-swatch.png"
          alt="Two fabric swatch panels side by side, joined by a narrow seam"
          width={1200}
          height={420}
          loading="lazy"
        />
        <figcaption>The comparison the tool makes: your photo on one side, the try-on on the other</figcaption>
      </figure>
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
        <HeroTool id="tryon-hero" title={content.h1} intro={intro} className="[&_h1]:text-display lg:[&_h1]:text-5 [&_h1]:text-balance">
          <TryonTool t={t} />
        </HeroTool>
        {content.sections.map((section) => {
          // The worked example is rendered after the photo tips below, in
          // the order the content carries it.
          if (section.id === "example") return null;
          if (section.id === "photo-tips") {
            return (
              <Section
                key={section.id}
                id={section.id}
                title={section.title}
                lead={section.body}
              >
                {section.items?.length ? (
                  <div className="ss-scroll"><table className="ss-table" aria-labelledby="photo-tips-title">
                    <tbody>
                      {section.items.map(item => (
                        <tr key={item.title}>
                          <th scope="row">{inline(item.title)}</th>
                          <td>{inline(item.body)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                ) : null}
                {example ? <WorkedExample example={example} /> : null}
              </Section>
            );
          }
          return (
            <Section key={section.id} id={section.id === "overlay-limits" ? "limits" : section.id === "tool" ? "about-the-tool" : section.id} title={section.title}>
              {section.id === "overlay-limits" ? <div className="ss-head"><p id="overlay-limits" className="ss-lead text-balance">{inline(section.body)}</p></div> : inline(section.body)}
              {section.id === "overlay-limits" ? <OverlayDiagram /> : null}
            </Section>
          );
        })}
        <Closing id="try-it" title="Ready to try it on?" action={<a className="ss-primary" href="#tool">Add both photos</a>} />
      </main>
      <SiteFooter config={config} />
    </>
  );
}
