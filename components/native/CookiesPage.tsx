// The cookie policy page. The policy is the approved copy in
// content/cookies.json; this component is the page around it.

import { DocPage } from "./DocPage";
import type { NativeRouteProps } from "./registry";

export default function CookiesPage(props: NativeRouteProps) {
  return <DocPage {...props} updated="2026-12-12" />;
}
