"use client";

// The trust proof beside the pricing offer: the site's own count of try-ons
// finished in the last 7 days, read from its event record
// (GET /api/_site/results-week → { results }). Nothing is invented: the line
// renders only when at least one real result exists, and stays silent on a
// fetch failure or a count of zero.
import { useEffect, useState } from "react";

export default function ResultsWeek() {
  const [results, setResults] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/_site/results-week", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: unknown) => {
        const count =
          data && typeof data === "object" && typeof (data as { results?: unknown }).results === "number"
            ? (data as { results: number }).results
            : 0;
        if (live) setResults(count);
      })
      .catch(() => {
        /* a failed count shows nothing: no proof is better than a wrong one */
      });
    return () => {
      live = false;
    };
  }, []);

  if (results === null || results < 1) return null;
  return (
    <p className="ss-results-week">
      {results} {results === 1 ? "try-on" : "try-ons"} finished here in the last 7 days.
    </p>
  );
}
