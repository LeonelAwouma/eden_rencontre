"use client";

import { AlertTriangle, ChevronLeft, CheckCircle2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { formatBirthDateDisplay } from "@/lib/birth-date";
import { countryLabel, dialOfIso, findCountry } from "@/lib/geo";
import { EDEN_SOLID_BUTTON } from "@/components/garden/button-styles";
import type { CompletionStep } from "@/lib/registration-completion";
import type { RegistrationFormData } from "@/components/registration/types";

export interface ReviewVerification {
  charter: boolean;
  photo: boolean;
  photosDeferred: boolean;
  selfie: boolean;
}

/**
 * Dernière étape du parcours de complétion : récapitulatif de ce qui sera
 * enregistré, avec « Modifier » pour revenir à l'étape concernée (seulement
 * pour les étapes que le parcours a montrées : le reste était déjà connu).
 */
export function RegistrationReviewStep({
  formData,
  email,
  steps,
  verification,
  onEdit,
  onBack,
  onConfirm,
  saving,
  error,
}: {
  formData: RegistrationFormData;
  email: string | null;
  steps: CompletionStep[];
  verification: ReviewVerification | null;
  onEdit: (step: CompletionStep) => void;
  onBack: () => void;
  onConfirm: () => void;
  saving: boolean;
  error: string | null;
}) {
  const { t, locale } = useI18n();
  const editable = (s: CompletionStep) => steps.includes(s);
  const country = findCountry(formData.country);
  const phone = formData.phoneLocal ? `${dialOfIso(formData.phoneIso)} ${formData.phoneLocal}` : "—";
  const name = [formData.firstName, formData.lastName].map((s) => s.trim()).filter(Boolean).join(" ");

  const sections: { step: CompletionStep; title: string; rows: [string, string][] }[] = [
    {
      step: "identity",
      title: t("completeProfile.reviewIdentity"),
      rows: [
        ...(email ? [[t("register.emailLabel"), email] as [string, string]] : []),
        ...(name ? [[t("completeProfile.reviewName"), name] as [string, string]] : []),
        [t("register.pseudoLabel"), formData.pseudo.trim() || "—"],
      ],
    },
    {
      step: "essentials",
      title: t("completeProfile.reviewEssentials"),
      rows: [
        [t("registrationV2.genderLabel"), formData.gender === "homme" ? t("register.male") : formData.gender === "femme" ? t("register.female") : "—"],
        [t("completeProfile.reviewBirthDate"), formatBirthDateDisplay(formData.birthDate) || "—"],
        [t("registrationV2.civilStatusLabel"), formData.civilStatus || "—"],
        [t("registrationV2.locationLabel"), [formData.city.trim(), country ? countryLabel(country, locale) : formData.country].filter(Boolean).join(", ") || "—"],
        [t("completeProfile.reviewPhone"), phone],
      ],
    },
  ];

  const check = (ok: boolean, label: string, pending?: string) => (
    <li className="flex items-center gap-2 text-sm">
      <CheckCircle2 className={cn("w-4 h-4 shrink-0", ok ? "text-primary" : "text-foreground/20")} aria-hidden />
      <span className={ok ? "text-foreground" : "text-foreground/50"}>{label}</span>
      {!ok && pending && <span className="text-xs text-foreground/40">· {pending}</span>}
    </li>
  );

  return (
    <div className="space-y-6">
      {sections.map((section) => (
        <section key={section.step} className="rounded-2xl border border-foreground/10 bg-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xs font-bold uppercase tracking-widest text-foreground/60">{section.title}</h2>
            {editable(section.step) && (
              <button type="button" onClick={() => onEdit(section.step)} disabled={saving}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline underline-offset-2 disabled:opacity-40">
                <Pencil className="w-3.5 h-3.5" aria-hidden /> {t("completeProfile.edit")}
              </button>
            )}
          </div>
          <dl className="grid grid-cols-1 sm:grid-cols-[minmax(0,10rem)_1fr] gap-x-4 gap-y-2 text-sm">
            {section.rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-foreground/50">{label}</dt>
                <dd className="font-medium text-foreground break-words">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}

      {verification && (
        <section className="rounded-2xl border border-foreground/10 bg-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xs font-bold uppercase tracking-widest text-foreground/60">{t("completeProfile.reviewVerification")}</h2>
            {editable("verification") && (
              <button type="button" onClick={() => onEdit("verification")} disabled={saving}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline underline-offset-2 disabled:opacity-40">
                <Pencil className="w-3.5 h-3.5" aria-hidden /> {t("completeProfile.edit")}
              </button>
            )}
          </div>
          <ul className="space-y-2">
            {check(verification.charter, t("completeProfile.reviewCharter"))}
            {check(verification.photo, t("completeProfile.reviewPhoto"), verification.photosDeferred ? t("completeProfile.reviewPhotoDeferred") : undefined)}
            {check(verification.selfie, t("completeProfile.reviewSelfie"))}
          </ul>
        </section>
      )}

      {error && (
        <div role="alert" className="flex items-start gap-3 bg-destructive/10 border border-destructive/20 rounded-xl p-4">
          <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
          <p className="text-sm text-destructive/90">{error}</p>
        </div>
      )}

      <Button onClick={onConfirm} disabled={saving} className={cn("w-full h-14 text-base disabled:opacity-70", EDEN_SOLID_BUTTON)}>
        {saving ? (
          <span className="flex items-center gap-3">
            <span className="w-5 h-5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
            {t("register.creatingProfile")}
          </span>
        ) : t("completeProfile.confirm")}
      </Button>
      <button type="button" onClick={onBack} disabled={saving}
        className="w-full flex items-center justify-center gap-2 text-sm text-foreground/30 hover:text-primary transition-colors py-2 disabled:opacity-40">
        <ChevronLeft className="w-4 h-4" /> {t("register.back")}
      </button>
    </div>
  );
}
