import { Allowance } from "./PlanSizes";
// The pricing page: the four plans side by side with the monthly/yearly
// switch, the comparison table, and the billing questions.
import type { ReactNode } from "react";
import { Closing, Faq, PlanCard, Plans, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import ResultsWeek from "@/components/native/ResultsWeek";
import PlanSizes, { type PlanSize } from "@/components/native/PlanSizes";
import type { NativeRouteProps } from "./registry";

type PlanItem = NonNullable<NativeRouteProps["content"]["sections"][number]["items"]>[number];

type PlanTable = {
  caption: string;
  columns: string[];
  rows: Array<{ cells: string[]; recordKey: string }>;
};

/** The body split into its sentences: the first is the card's lead, the rest its small print. */
function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).filter(Boolean);
}

/** The card's benefit lead (the body's first sentence) and its small print (the counts and formats). */
function leadAndSmall(item: PlanItem | undefined) {
  if (!item) return null;
  const [lead, ...rest] = sentences(item.body);
  return { lead, small: rest.join(" ") };
}

const plusSizes: readonly PlanSize[] = [
  { id: "plus", generations: "40 cloud try-ons a month", price: "$9/mo", unit: "23¢ a try-on" },
  { id: "plus-annual", generations: "40 cloud try-ons a month", price: "$90/yr", unit: "19¢ a try-on" },
];
const proSizes: readonly PlanSize[] = [
  { id: "pro", generations: "100 cloud try-ons a month", price: "$19/mo", unit: "19¢ a try-on" },
  { id: "pro-annual", generations: "100 cloud try-ons a month", price: "$200/yr", unit: "17¢ a try-on" },
];
const packSizes: readonly PlanSize[] = [
  { id: "pack-20", generations: "20 cloud try-ons, never expire", price: "$6 once", unit: "30¢ a try-on" },
];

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

  const start = (
    <a className="ss-secondary" href="/">
      {t.asideAction}
    </a>
  );

  const freeFeatures = free ? sentences(free.body) : [];
  const plusCopy = leadAndSmall(plus);
  const proCopy = leadAndSmall(pro);
  const packCopy = leadAndSmall(pack);

  const recommended = <p className="ss-plan-flag">{t.pricingRecommended}</p>;

  // The entry offer (the pricing contract's lowest-friction paid way in) leads
  // every subscription column's buy area; the tier's own sizes follow as the
  // comparison. Its label and numbers come from the pack's own approved copy.
  const entryLabel = pack ? `Get ${pack.title}` : `Get ${packName} — $6 once`;
  const entryNote = `${packSizes[0].generations} — ${packSizes[0].unit}, no subscription.`;

  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <Section id="top" level={1} className="[&_h1]:text-display lg:[&_h1]:text-5" title={content.h1} lead={content.heroText}>
          <small>Last updated <time dateTime="2026-12-14">December 14, 2026</time></small>
        </Section>
        <Section id="plans" title={plans?.title} lead={plans?.body}>
          <Plans>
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
                featured
              >
                {recommended}
                {plusCopy ? <p className="ss-plan-lead">{plusCopy.lead}</p> : null}
                {plusCopy?.small ? <p className="ss-plan-small"><Allowance tier="plus" text={plusCopy.small} /></p> : null}
                <PlanSizes
                  base="plus"
                  options={plusSizes}
                  buyLabel={`Choose ${plusName}`}
                  entryOffer={{ label: entryLabel, note: entryNote, subLabel: `Or subscribe to ${plusName}:` }}
                />
              </PlanCard>
            ) : null}
          </Plans>
          <Plans>
            {pro ? (
              <PlanCard
                name={proName}
                price="$19"
                period={t.pricingPerMonth}
              >
                {proCopy ? <p className="ss-plan-lead">{proCopy.lead}</p> : null}
                {proCopy?.small ? <p className="ss-plan-small"><Allowance tier="pro" text={proCopy.small} /></p> : null}
                <PlanSizes
                  base="pro"
                  options={proSizes}
                  buyLabel={`Choose ${proName}`}
                  entryOffer={{ label: entryLabel, note: entryNote, subLabel: `Or subscribe to ${proName}:` }}
                />
              </PlanCard>
            ) : null}
            {pack ? (
              <PlanCard
                name={packName}
                price="$6"
                period={t.pricingOnce}
              >
                {packCopy ? <p className="ss-plan-lead">{packCopy.lead}</p> : null}
                {packCopy?.small ? <p className="ss-plan-small"><Allowance tier="pack-20" text={packCopy.small} /></p> : null}
                <PlanSizes base="pack" options={packSizes} buyLabel={`Buy ${packName}`} />
              </PlanCard>
            ) : null}
          </Plans>
          <div className="ss-plan-trust ss-head">
            <p>
              <a href="/api/pay/portal" data-shipsite-billing-portal="true">Manage or cancel your plan</a>.{" "}
              Cancel any time — cancelling stops the next charge, and a plan
              keeps working until the end of the period you paid for. Refunds
              follow the{" "}
              <a href="/refunds/">refund &amp; cancel policy</a>; a failed
              result is remade or refunded through the contact form.
            </p>
            <ResultsWeek />
          </div>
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
                        <td key={index}>{row.cells[0] === "Cloud try-ons" ? (
                          <Allowance tier={["free", "plus", "pro", "pack-20"][index]} text={cell} />
                        ) : cell}</td>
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
            <Faq items={(content.faq ?? []).map((entry) => ({ question: entry.question, answer: entry.answer }))} />
          </Section>
        ) : null}
        <Closing id="try-it" title={t.docBackTitle} action={start} />
      </main>
      <SiteFooter config={config} />
    </>
  );
}
