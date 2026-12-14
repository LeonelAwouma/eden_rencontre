"use client";

import { Progress } from "@/components/ui/progress";
import { useI18n } from "@/lib/i18n";

/**
 * Barre « Étape X/N » commune aux parcours d'inscription. `step` est l'étape macro
 * affichée (à partir de 1) — jamais un sous-écran interne (ex. les 4 écrans de
 * la vérification : charte/photo/selfie/avatar restent comptés comme une seule étape).
 * `total` vaut 3 par défaut (inscription classique) ; le parcours de complétion
 * n'affiche que les étapes utiles et passe donc le sien.
 */
export function RegistrationProgress({ step, total = 3, titleKey, subtitleKey }: {
  step: number;
  total?: number;
  titleKey: string;
  subtitleKey: string;
}) {
  const { t } = useI18n();
  const progress = (step / Math.max(1, total)) * 100;

  return (
    <div className="space-y-4 animate-in fade-in duration-500">
      <div className="space-y-3">
        <Progress value={progress} className="h-1.5 bg-foreground/5" aria-label={t("register.stepProgress", { step, total })} />
        <div className="flex justify-between items-center">
          <span className="text-[10px] font-black uppercase tracking-[0.3em] text-primary">
            {t("register.stepProgress", { step, total })}
          </span>
          <span className="text-[10px] font-bold text-foreground/20 uppercase tracking-widest">
            {t("register.percentComplete", { percent: Math.round(progress) })}
          </span>
        </div>
      </div>
      <div className="space-y-2">
        <h1 className="text-2xl sm:text-4xl font-headline font-bold text-foreground">{t(titleKey)}</h1>
        <p className="text-foreground/50 text-base">{t(subtitleKey)}</p>
      </div>
    </div>
  );
}
