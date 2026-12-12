// The refund & cancel page. The policy is the approved copy in
// content/refunds.json; this component is the page around it.

import { DocPage } from "./DocPage";
import type { NativeRouteProps } from "./registry";

export default function RefundsPage(props: NativeRouteProps) {
  return <DocPage {...props} updated="2026-12-12" />;
}
