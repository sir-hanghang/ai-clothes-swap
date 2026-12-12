// The privacy policy page. The policy itself is the approved copy in
// content/privacy.json; this component is the page around it.

import { DocPage } from "./DocPage";
import type { NativeRouteProps } from "./registry";

export default function PrivacyPage(props: NativeRouteProps) {
  return <DocPage {...props} updated="2026-12-12" />;
}
