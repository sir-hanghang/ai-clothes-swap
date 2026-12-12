// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.
// A new language is then a data change: add its entry below and its pages
// under /{code}/, and no component changes.

/** Every string the site's code uses, in the primary language. */
const primary = {
  // chrome
  skipToContent: "Skip to content",
  menuOpen: "Menu",
  menuClose: "Close",
  navLabelMain: "Main",
  footerCopyright: "© 2026 AI Clothes Swap",
  footerCredit: "Site by ShipSite",

  // the try-on tool
  toolLabel: "AI clothes swap tool",
  personTitle: "Person photo (keeps your face)",
  personHint: "Front-facing, even light, arms slightly away from your body.",
  garmentTitle: "Garment photo (keeps the prints)",
  garmentHint: "Flat lay or straight-on shot, the whole garment visible.",
  choose: "Choose photo",
  added: "Added",
  replace: "Replace",
  moreOptions: "More options",
  fitWLabel: "Garment width",
  fitYLabel: "Vertical position",
  fitOLabel: "Blend opacity",
  startReady: "Swap the clothes",
  startNotReady: "Add both photos",
  hintPersonMissing: "Add your photo",
  hintGarmentMissing: "Add the garment photo",
  startWorking: "Fitting…",
  workingLabel: "Running your try-on",
  stageModel: "Loading the model",
  stageRead: "Reading your photos",
  stageFit: "Fitting the garment",
  stageCompose: "Building the comparison",
  resultTitle: "Try-on result",
  labelOriginal: "Original",
  labelResult: "Try-on result",
  resultNote: "The try-on sits beside your original. Fine-tune the fit and run it again, then download the picture.",
  download: "Download PNG",
  downloadedNote: "Saved ai-clothes-swap.png to your device.",
  swapGarment: "Swap another garment",
  startOver: "Start over",
  emptyHint: "Your try-on appears here, beside the original.",
  errorCorrupt: "That file could not be read as an image. Try a JPG or PNG photo.",
  resultAlt: "Side-by-side try-on: your original photo beside the result with the garment fitted on top.",
  asideAction: "Try on a garment now",
  docUpdated: "Updated",
  docFaqTitle: "Common questions",
  docBackTitle: "Try it yourself",
  docBackLine: "The free try-on runs in your browser — your photos never leave your device.",
  pricingMonthly: "Monthly",
  pricingYearly: "Yearly",
  pricingRecommended: "Recommended",
  pricingFreePeriod: "free forever",
  pricingPerMonth: "per month",
  pricingOnce: "one-time",
  pricingAskAbout: "Ask about {name}",
  pricingTableChecked: "Prices and allowances last checked",
  contactFormLabel: "Write to us",
  contactEmailLabel: "Your email",
  contactEmailHint: "For the reply. We never send marketing mail.",
  contactMessageLabel: "Your message",
  contactSubmit: "Send message",
  contactSending: "Sending…",
  contactStored: "Thanks — your message is stored. We reply by email.",
  contactError: "The message could not be stored just now. Try again in a moment.",
  contactRateLimited: "That is a lot of messages at once — try again in a minute.",

  // The chrome's account area (components/AccountArea.tsx takes these).
  accountSignIn: "Sign in",
  accountComingSoon: "Sign-in coming soon",
  accountSignOut: "Sign out",
  accountManage: "Manage subscription",
  accountUpgrade: "Upgrade",
  accountPlanLine: "Plan: {name}",
  planNameFree: "Free",
  planNamePlus: "Plus",
  planNamePro: "Pro",
  planNamePack: "Pack of 20",
  planChip: "{plan} plan: {count} cloud try-ons left",

  // The pricing page's plan cards and the restore / billing-portal row.
  pricingBuy: "Get {name}",
  pricingBuyPack: "Buy the pack",
  pricingRestoreLead: "Already bought a plan?",
  pricingRestore: "Restore your purchase",
  pricingManage: "Manage subscription",

  // The paid cloud lane and the offer card after a free result.
  offerTitle: "Want it photorealistic? Go Plus for the cloud lane",
  offerBulletLane: "Cloud try-ons render the garment onto your photo — no overlay guesswork",
  offerBulletQuota: "40 cloud try-ons a month, about 15 seconds each",
  offerBulletPrivacy: "Uploads are auto-deleted after 7 days",
  offerButton: "Go Plus — $9/month",
  offerTerms: "Renews monthly. Cancel anytime.",
  offerWorkaround: "The free fitting preview stays free — it still downloads in full quality.",
  cloudWorking: "Rendering on the cloud…",
  cloudConnecting: "Cloud try-ons are still being connected — this run used the free on-device preview.",
  cloudFailed: "The cloud render failed — showing the free preview instead.",
  cloudFitNote: "The fine-tune applies to your next free preview; the cloud render above is finished.",
  waitTitle: "The cloud lane takes about 15 seconds",
  waitFreeLabel: "Free, on your device",
  waitPaidLabel: "Plus, on the cloud",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
