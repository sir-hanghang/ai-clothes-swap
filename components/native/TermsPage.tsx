// The terms of service page. The terms themselves are the approved copy in
// content/terms.json; this component is the page around them.

import { DocPage } from "./DocPage";
import type { NativeRouteProps } from "./registry";

export default function TermsPage(props: NativeRouteProps) {
  return <DocPage {...props} updated="2026-12-12" />;
}
