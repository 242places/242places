"use client";

import { useState, type FormEvent } from "react";
import { contributionError, contributionStatusLabel } from "@/lib/contribution-copy";
import { trackContribution, type ContributionProgress } from "@/lib/contribution-request";
import { text, type Locale } from "@/lib/i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export function ContributionTracking({ locale }: { locale: Locale }) {
  const [id, setId] = useState("");
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<ContributionProgress>();
  const [error, setError] = useState("");

  async function lookUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setStatus(undefined);
    setError("");
    setLoading(true);
    try {
      setStatus(await trackContribution({ id: id.trim(), trackingToken: token.trim() }));
    } catch (problem) {
      setError(contributionError(locale, problem, true));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="contribution-form contribution-tracking" onSubmit={lookUp}>
      <div className="contribution-field">
        <label htmlFor="receipt-reference">{text(locale, "Référence de la proposition", "Proposal reference")}</label>
        <Input
          id="receipt-reference"
          required
          maxLength={36}
          value={id}
          onChange={(event) => {
            setStatus(undefined);
            setError("");
            setId(event.target.value);
          }}
          autoComplete="off"
          spellCheck={false}
          disabled={loading}
        />
      </div>
      <div className="contribution-field">
        <label htmlFor="receipt-code">{text(locale, "Code privé", "Private code")}</label>
        <Input
          id="receipt-code"
          type="password"
          required
          minLength={43}
          maxLength={43}
          value={token}
          onChange={(event) => {
            setStatus(undefined);
            setError("");
            setToken(event.target.value);
          }}
          autoComplete="off"
          spellCheck={false}
          disabled={loading}
        />
      </div>
      <div className="contribution-actions">
        <Button type="submit" size="lg" className="rounded-full" disabled={loading}>
          {loading ? text(locale, "Recherche…", "Checking…") : text(locale, "Voir le statut", "Check status")}
        </Button>
      </div>
      {error && <p className="contribution-error" role="alert">{error}</p>}
      <div role="status">
        {status && (
          <p className="contribution-status">
            {text(locale, "Statut", "Status")} · <strong>{contributionStatusLabel(locale, status.status)}</strong>
          </p>
        )}
        {status?.photoStatus === "processing" && <p>{text(locale, "Vos photos sont en cours de traitement.",
          "Your photos are being processed.")}</p>}
        {status?.photoStatus === "failed" && <p>{text(locale,
          "Le traitement des photos a échoué. Essayez de les renvoyer au format JPEG, PNG ou WebP.",
          "Photo processing failed. Try submitting them again as JPEG, PNG or WebP.")}</p>}
      </div>
    </form>
  );
}
