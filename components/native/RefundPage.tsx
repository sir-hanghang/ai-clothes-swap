// The refund policy page: the short policy statement the compliance plan
// requires at /refund/, from the approved copy in content/refund.json.

import { DocPage } from "./DocPage";
import type { NativeRouteProps } from "./registry";

export default function RefundPage(props: NativeRouteProps) {
  return <DocPage {...props} updated="2026-12-12" />;
}
