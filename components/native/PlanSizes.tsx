"use client";

// One paid plan column's sizes as selectable rows: each row is one thing the
// visitor can buy (a monthly size, a yearly size, a one-time pack) with its
// cloud try-on generations, price and price per try-on. The column's single
// buy button charges the row the visitor has picked.
import { useState } from "react";

export type PlanSize = {
  id: string;
  generations: string;
  price: string;
  unit: string;
};

export default function PlanSizes({ base, options, buyLabel }: {
  base: string;
  options: readonly PlanSize[];
  buyLabel: string;
}) {
  const [selected, setSelected] = useState(options[0]?.id ?? "");
  const current = options.find((option) => option.id === selected) ?? options[0];
  if (!current) return null;
  return (
    <div className="ss-plan-sizes">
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
              <span className="ss-plan-size-generations">{option.generations}</span>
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
        {buyLabel}
      </a>
    </div>
  );
}
