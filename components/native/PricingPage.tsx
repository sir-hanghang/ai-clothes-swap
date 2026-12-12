// The pricing page: the four plans side by side with the monthly/yearly
// switch, the comparison table, and the billing questions. The billing
// contract has sales paused (release_authority.public_sales is false), so the
// page sells nothing: no checkout control is rendered — each paid plan's one
// action is a quiet ask through the contact page, and the free tool is the
// real action.

import { Closing, Faq, PlanCard, Plans, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { formatMessage, uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";

type PlanItem = NonNullable<NativeRouteProps["content"]["sections"][number]["items"]>[number];

type PlanTable = {
  caption: string;
  columns: string[];
  rows: Array<{ cells: string[]; recordKey: string }>;
  lastCheckedAt?: string;
};

function sentences(body: string): string[] {
  return body
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

export default function PricingPage({ route, content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const plans = content.sections.find((section) => section.id === "plans");
  const comparison = content.sections.find((section) => section.id === "comparison");
  const faq = content.sections.find((section) => section.id === "faq");
  const table = comparison?.table as PlanTable | undefined;
  const items = plans?.items ?? [];
  const byName = (prefix: string): PlanItem | undefined => items.find((item) => item.title.startsWith(prefix));

  const free = byName("Free");
  const plus = byName("Plus");
  const pro = byName("Pro");
  const pack = byName("20 Cloud");

  const name = (prefix: string, fallback: string) => byName(prefix)?.title.split(" — ")[0] ?? fallback;
  const freeName = name("Free", "Free");
  const plusName = name("Plus", "Plus");
  const proName = name("Pro", "Pro");
  const packName = name("20 Cloud", "20 Cloud Try-ons");

  // Each paid plan's action while sales are paused: a quiet ask, not a
  // checkout. The free plan's action is the tool itself.
  const ask = (plan: string) => (
    <a className="ss-quiet" href="/contact/">
      {formatMessage(t.pricingAskAbout, { name: plan })}
    </a>
  );
  const start = (
    <a className="ss-secondary" href="/">
      {t.asideAction}
    </a>
  );

  const plusFeatures = plus
    ? sentences(plus.body.replace(/^Recommended\.\s*/, "")).filter((sentence) => !sentence.startsWith("Yearly saves"))
    : [];
  const proFeatures = pro
    ? ["100 cloud try-ons a month", "Priority queue", "Hi-res export (1080px+) good for prints"]
    : [];
  const freeFeatures = free ? sentences(free.body) : [];

  const recommended = <p className="ss-plan-flag">{t.pricingRecommended}</p>;

  return (
    <>
      <SiteHeader config={config} pathname={route.path} />
      <main id="main">
        <Section id="top" level={1} title={content.h1} lead={content.heroText} />
        <Section id="plans" title={plans?.title} lead={plans?.body}>
          <Plans periods={{ month: t.pricingMonthly, year: t.pricingYearly }} defaultPeriod="month">
            {free ? (
              <PlanCard
                name={freeName}
                price="$0"
                period={t.pricingFreePeriod}
                features={freeFeatures}
                action={start}
              />
            ) : null}
            {plus ? (
              <>
                <PlanCard
                  name={plusName}
                  price="$9"
                  period={t.pricingPerMonth}
                  billing="month"
                  featured
                  terms="$7.50/mo billed $90 yearly · Yearly saves 17%."
                  features={plusFeatures}
                  action={ask(plusName)}
                >
                  {recommended}
                </PlanCard>
                <PlanCard
                  name={plusName}
                  price="$7.50"
                  period={t.pricingPerMonth}
                  billing="year"
                  featured
                  terms="Billed $90 a year. Saves 17%."
                  features={plusFeatures}
                  action={ask(plusName)}
                >
                  {recommended}
                </PlanCard>
              </>
            ) : null}
            {pro ? (
              <>
                <PlanCard
                  name={proName}
                  price="$19"
                  period={t.pricingPerMonth}
                  billing="month"
                  terms="$200/yr · Yearly saves about 12%."
                  features={proFeatures}
                  action={ask(proName)}
                />
                <PlanCard
                  name={proName}
                  price="$16.67"
                  period={t.pricingPerMonth}
                  billing="year"
                  terms="Billed $200 a year. Saves about 12%."
                  features={proFeatures}
                  action={ask(proName)}
                />
              </>
            ) : null}
            {pack ? (
              <PlanCard
                name={packName}
                price="$6"
                period={t.pricingOnce}
                terms="$0.30 per try-on, never expires, no subscription."
                features={["For a season of shopping."]}
                action={ask(packName)}
              />
            ) : null}
          </Plans>
        </Section>
        {comparison && table ? (
          <Section id="comparison" title={comparison.title} lead={comparison.body}>
            <div className="ss-scroll pricing-table">
              <table className="ss-table">
                <caption>{table.caption}</caption>
                <thead>
                  <tr>
                    <th scope="col" aria-label="Plan" />
                    {table.columns.map((column) => (
                      <th scope="col" key={column}>
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => (
                    <tr key={row.recordKey}>
                      <th scope="row">{row.cells[0]}</th>
                      {row.cells.slice(1).map((cell, index) => (
                        <td key={index}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {table.lastCheckedAt ? (
              <p className="ss-table-note">
                {t.pricingTableChecked} <time dateTime={table.lastCheckedAt}>{table.lastCheckedAt}</time>.
              </p>
            ) : null}
          </Section>
        ) : null}
        {faq ? (
          <Section id="faq" title={faq.title} lead={faq.body}>
            <Faq items={(content.faq ?? []).map((entry) => ({ question: entry.question, answer: entry.answer }))} />
          </Section>
        ) : null}
        <Closing id="try-it" title={t.docBackTitle} action={start} />
      </main>
      <SiteFooter config={config} />
    </>
  );
}
