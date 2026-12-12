"use client";

// The pricing page shows prices, so the selling funnel's price_view event
// fires once the page has mounted. Renders nothing.
import { useEffect } from "react";
import { track } from "@/lib/shipsite-events";

export default function PriceView() {
  useEffect(() => {
    track("price_view");
  }, []);
  return null;
}
