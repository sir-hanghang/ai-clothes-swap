"use client";

// One paid plan column's sizes as selectable rows: each row is one thing the
// visitor can buy (a monthly size, a yearly size, a one-time pack) with its
// cloud try-on generations, price and price per try-on. The column's single
// buy button charges the row the visitor has picked.
import { useEffect, useState } from "react";

export type PlanSize = {
  id: string;
  generations: string;
  price: string;
  unit: string;
};

export type EntryOffer = {
  /** The entry offer's own buy label, e.g. "Get 20 Cloud Try-ons — $6 once". */
  label: string;
  /** The contract's real numbers behind it (what you get, per-try-on price). */
  note?: string;
  /** Marks the tier's own sizes below as the comparison to the entry offer. */
  subLabel?: string;
};

export default function PlanSizes({ base, options, buyLabel, entryOffer }: {
  base: string;
  options: readonly PlanSize[];
  buyLabel: string;
  entryOffer?: EntryOffer;
}) {
  const [selected, setSelected] = useState(options[0]?.id ?? "");
  const current = options.find((option) => option.id === selected) ?? options[0];
  if (!current) return null;
  return (
    <div className="ss-plan-sizes">
      {entryOffer ? (
        <>
          <a
            className="ss-primary ss-plan-entry"
            href="/api/pay/checkout?plan=pack-20"
            data-shipsite-checkout="true"
            data-product="pack-20"
          >
            {entryOffer.label}
          </a>
          {entryOffer.note ? <span className="ss-plan-entry-note">{entryOffer.note}</span> : null}
          {entryOffer.subLabel ? <p className="ss-plan-entry-alt">{entryOffer.subLabel}</p> : null}
        </>
      ) : null}
      <ul className="ss-plan-size-list">
        {options.map((option) => (
          <li key={option.id} data-shipsite-plan-option="true" data-product={option.id}>
            <label>
              <input
                type="radio"
                name={`size-${base}`}
                value={option.id}
                checked={selected === option.id}
                onChange={() => setSelected(option.id)}
              />
              <span className="ss-plan-size-generations"><Allowance tier={option.id} text={option.generations} /></span>
              <span className="ss-plan-size-meta">
                <span className="ss-plan-size-price">{option.price}</span>
                <span className="ss-plan-size-unit">{option.unit}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <a
        className="ss-secondary"
        href={`/api/pay/checkout?plan=${current.id}`}
        data-shipsite-checkout="true"
        data-product={current.id}
      >
        {buyLabel} — {current.price}
      </a>
    </div>
  );
}


type PlanAnswer = { tier: string; limits: { metered_units_per_month: number } };
let catalog: Promise<PlanAnswer[]> | undefined;
function loadCatalog() {
  return catalog ??= fetch('/api/pay/plan', { cache: 'no-store' })
    .then(async response => {
      if (!response.ok) throw new Error('Plan lookup failed');
      const data: PlanAnswer & { plans: PlanAnswer[] } = await response.json();
      return [data, ...data.plans];
    }).catch(() => { catalog = undefined; return []; });
}

// The contract text is always shown as written; the catalog answer may only
// replace its number with the tier's real measured allowance, never mask it.
export function Allowance({ tier, text }: { tier: string; text: string }) {
  const [amount, setAmount] = useState<number>();
  useEffect(() => {
    let active = true;
    loadCatalog().then(plans => {
      if (active) setAmount(plans.find(plan => plan.tier === tier)?.limits?.metered_units_per_month);
    });
    return () => { active = false; };
  }, [tier]);
  if (amount === undefined) return text;
  if (tier === 'free') return amount === 0 ? text : `${amount} a month`;
  return text.replace(/\d+(?= (?:cloud try-ons|a month|total))/i, String(amount));
}
