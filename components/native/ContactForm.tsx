"use client";

// The contact form: posts to the site's own Worker (POST /api/_site/contact),
// which stores the message in the site's D1 table and answers whether it was
// stored; the status line says so, and a rate-limited or failed send says
// that instead. Every word comes from lib/ui-strings, passed as props.

import { useState } from "react";
import type { FormEvent } from "react";
import { uiStringsFor } from "@/lib/ui-strings";

type Strings = ReturnType<typeof uiStringsFor>;

export default function ContactForm({ t }: { t: Strings }) {
  const [status, setStatus] = useState<"idle" | "sending" | "stored" | "rate" | "error">("idle");
  const [note, setNote] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setStatus("sending");
    setNote(t.contactSending);
    try {
      const response = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: String(data.get("name") ?? ""),
          email: String(data.get("email") ?? ""),
          message: String(data.get("message") ?? ""),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { stored?: boolean; ok?: boolean; error?: string };
      if (response.ok && (body.stored || body.ok)) {
        setStatus("stored");
        setNote(t.contactStored);
        form.reset();
      } else if (body.error === "rate_limited") {
        setStatus("rate");
        setNote(t.contactRateLimited);
      } else {
        setStatus("error");
        setNote(t.contactError);
      }
    } catch {
      setStatus("error");
      setNote(t.contactError);
    }
  }

  return (
    <form data-shipsite-contact className="contact-form" aria-label={t.contactFormLabel} onSubmit={onSubmit}>
      <div className="contact-fields">
        <div className="contact-field">
          <label htmlFor="contact-name">Name (optional)</label>
          <input id="contact-name" name="name" autoComplete="name" maxLength={160} />
        </div>
        <div className="contact-field">
          <label htmlFor="contact-email">{t.contactEmailLabel}</label>
          <input
            id="contact-email"
            name="email"
            type="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
          />
          <span className="contact-hint">{t.contactEmailHint}</span>
        </div>
        <div className="contact-field">
          <label htmlFor="contact-message">{t.contactMessageLabel}</label>
          <textarea id="contact-message" name="message" required rows={6} />
        </div>
      </div>
      <div className="contact-actions">
        <button
          type="submit"
          className="contact-submit"
          aria-busy={status === "sending" || undefined}
          data-tool-action="contact-send"
        >
          {status === "sending" ? t.contactSending : t.contactSubmit}
        </button>
        <p className="contact-status" data-shipsite-status data-state={status} role="status" aria-live="polite">
          {note}
        </p>
      </div>
    </form>
  );
}
