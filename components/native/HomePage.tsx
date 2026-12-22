import { Closing, Faq, HeroTool, inline, Points, Section } from "@/components/Layout";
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

function WorkedExample({ example, adjustment }: { example: HomeSection; adjustment: HomeSection }) {
  const [choose, save] = example.steps ?? [];
  return (
    <div className="tryon-example" id="example">
      <Points ordered items={[choose, adjustment, example, save].map(step => ({
        title: step.title, text: step.body,
      }))} />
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
      <h3>Compare two colours of the same top</h3>
      <p>Choose navy and red versions photographed from the same angle in the same light. Add your portrait and the navy top, then select <strong>Swap the clothes</strong>. Use <strong>Download PNG</strong> to save the original and navy overlay side by side.</p>
      <h3>Keep the portrait and match the neckline</h3>
      <p>Select <strong>Swap another garment</strong> to keep your portrait and replace the navy top with the red one. Open <strong>More options</strong>. Adjust <strong>Garment width</strong> to match the shoulders and <strong>Vertical position</strong> to line up the neckline with the navy preview.</p>
      <h3>Save each comparison and check the colours</h3>
      <p>Keep <strong>Blend opacity</strong> the same so the shirt underneath doesn’t show through more in one version. Select <strong>Swap the clothes</strong>, then <strong>Download PNG</strong> to save the second pair. Open both files side by side to compare navy and red against your face.</p>
    </div>
  );
}

export default function HomePage({ route, content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const example = content.sections.find((section) => section.id === "example");

  const adjustment = content.sections.find(section => section.id === "tool");

  const questions = content.sections.filter(section =>
    ["no-sign-up", "privacy", "about"].includes(section.id),
  );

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
        <HeroTool id="tryon-hero" title={content.h1} intro={intro} className="[&_h1]:text-display [&_h1]:text-balance">
          <p className="text-center">Add a portrait and a garment photo to preview the outfit.</p>
          <TryonTool t={t} />
        </HeroTool>
        {content.sections.map((section) => {
          if (section.id === "example" || section.id === "tool") return null;
          if (questions.includes(section)) return null;
          if (section.id === "comparison" && example && adjustment) {
            return (
              <Section key={section.id} id={section.id} title={section.title} lead={inline(example.body)}>
                <div id="about-the-tool">
                  <WorkedExample example={{ ...example, body: section.body }} adjustment={adjustment} />
                </div>
              </Section>
            );
          }
          if (section.id === "photo-tips") {
            return (
              <Section
                key={section.id}
                id={section.id}
                title={section.title}
                lead={<span className="block text-balance">{inline(section.body)}</span>}
              >
                {section.items?.length ? (
                  <div className="ss-scroll"><table className="ss-table" aria-labelledby="photo-tips-title">
                    <tbody>
                      {section.items.map(item => (
                        <tr key={item.title}>
                          <th scope="row" className="text-balance">{inline(item.title)}</th>
                          <td>{inline(item.body)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                ) : null}
              </Section>
            );
          }
          return (
            <Section key={section.id} id={section.id === "overlay-limits" ? "limits" : section.id} title={section.title}>
              {section.id === "overlay-limits" ? <div className="ss-head"><p id="overlay-limits" className="ss-lead text-balance">{inline(section.body)}</p></div> : inline(section.body)}
              {section.id === "overlay-limits" ? <OverlayDiagram /> : null}
            </Section>
          );
        })}
        <Section>
          <Faq items={questions.map(item => ({
            key: item.id,
            question: <span id={item.id}>{item.title}</span>,
            answer: item.body,
          }))} />
        </Section>
        <Closing id="try-it" title="Ready to try it on?" action={<a className="ss-primary" href="#tool">Add both photos</a>} />
      </main>
      <SiteFooter config={config} />
    </>
  );
}
