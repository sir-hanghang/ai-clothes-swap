// The pricing page: the four plans side by side with the monthly/yearly
// switch, the comparison table, and the billing questions. Selling is on:
// each paid tier's one action is its checkout link — a subscription tier has
// a monthly card (data-billing="month", plan <tier>) and an annual card
// (data-billing="year", plan <tier>-annual), both in the page's HTML, with
// the month/year switch only choosing which set shows. The free plan's
// action is the tool itself.

import { Closing, Faq, PlanCard, Plans, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { formatMessage, uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";

type PlanItem = NonNullable<NativeRouteProps["content"]["sections"][number]["items"]>[number];

type PlanTable = {
  caption: string;
  columns: string[];
  rows: Array<{ cells: string[]; recordKey: string }>;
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

  // Each paid tier's action: its own checkout link. The free plan's action
  // is the tool itself.
  const checkout = (plan: string, name: string) => (
    <a href={`/api/pay/checkout?plan=${plan}`} data-shipsite-checkout data-product={plan}>
      {formatMessage(t.pricingBuy, { name })}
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
      <SiteHeader config={config} />
      <main id="main">
        <Section id="top" level={1} className="[&_h1]:text-display lg:[&_h1]:text-5" title={content.h1} lead={content.heroText} />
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
              <PlanCard
                name={plusName}
                price="$9"
                period={t.pricingPerMonth}
                billing="month"
                featured
                terms="Yearly: $90 · Save 17%."
                features={plusFeatures}
                action={checkout("plus", plusName)}
              >
                {recommended}
              </PlanCard>
            ) : null}
            {plus ? (
              <PlanCard
                name={`${plusName} — Yearly`}
                price="$7.50"
                period={t.pricingPerMonth}
                billing="year"
                featured
                terms="Billed $90 a year · Save 17%."
                features={plusFeatures}
                action={checkout("plus-annual", plusName)}
              >
                {recommended}
              </PlanCard>
            ) : null}
            {pro ? (
              <PlanCard
                name={proName}
                price="$19"
                period={t.pricingPerMonth}
                billing="month"
                terms="$200/yr · Yearly saves about 12%."
                features={proFeatures}
                action={checkout("pro", proName)}
              />
            ) : null}
            {pro ? (
              <PlanCard
                name={`${proName} — Yearly`}
                price="$16.67"
                period={t.pricingPerMonth}
                billing="year"
                terms="Billed $200 a year. Saves about 12%."
                features={proFeatures}
                action={checkout("pro-annual", proName)}
              />
            ) : null}
            {pack ? (
              <PlanCard
                name={packName}
                price="$6"
                period={t.pricingOnce}
                terms="$0.30 per try-on, never expires, no subscription."
                features={["For a season of shopping."]}
                action={checkout("pack-20", packName)}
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
          </Section>
        ) : null}
        {faq ? (
          <Section id="faq" title={faq.title} lead={faq.body}>
            <p className="pricing-manage">
              <a href="/api/pay/portal" data-shipsite-billing-portal="true">
                Manage or cancel your plan
              </a>
              <span> — opens the billing portal for your card, where you can change or cancel a subscription any time.</span>
            </p>
            <Faq items={(content.faq ?? []).map((entry) => ({ question: entry.question, answer: entry.answer }))} />
          </Section>
        ) : null}
        <Closing id="try-it" title={t.docBackTitle} action={start} />
      </main>
      <SiteFooter config={config} />
    </>
  );
}
