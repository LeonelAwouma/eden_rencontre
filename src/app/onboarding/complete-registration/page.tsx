"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import { useRouter } from "next/navigation";
import { getSession, logout, reportIncident } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { Monogram } from "@/components/ornaments";
import { useI18n } from "@/lib/i18n";
import { uploadRegistrationMedia } from "@/lib/registration-media-client";
import { dialOfIso, findCountry, toE164 } from "@/lib/geo";
import { MAX_UPLOAD_PAYLOAD } from "@/lib/image-compress";
import { useMobileContinueGate, MobileContinueGate } from "@/components/mobile-continue-gate";
import { ShieldCheck, Heart, CheckCircle2, Sparkles } from "lucide-react";
import { LoadingScreen } from "@/components/loading-screen";
import { useRegistrationForm } from "@/hooks/use-registration-form";
import { RegistrationProgress } from "@/components/registration/registration-progress";
import { RegistrationAccountStep } from "@/components/registration/account-step";
import { RegistrationProfileStep } from "@/components/registration/profile-step";
import { RegistrationVerificationStep } from "@/components/registration/verification-step";
import { RegistrationReviewStep } from "@/components/registration/review-step";
import type { ProfileStepField } from "@/components/registration/types";
import type { CompletionStep, RegistrationGaps } from "@/lib/registration-completion";

/** Réponse de GET /api/auth/registration-completion pour un membre. */
interface CompletionState {
  status: string;
  hasProfile: boolean;
  provider: string;
  email: string | null;
  prefill: {
    firstName: string; lastName: string; pseudo: string; gender: string; birthDate: string; civilStatus: string;
    region: string; country: string; city: string; phoneIso: string; phoneLocal: string;
  };
  gaps: RegistrationGaps;
  steps: CompletionStep[];
  needsCompletion: boolean;
  next: string;
}

const STEP_TITLES: Record<CompletionStep, [string, string]> = {
  identity: ["completeProfile.identityTitle", "completeProfile.identitySubtitle"],
  essentials: ["registrationV2.step2Title", "completeProfile.essentialsSubtitle"],
  verification: ["registrationV2.step3Title", "registrationV2.step3Subtitle"],
  review: ["completeProfile.reviewTitle", "completeProfile.reviewSubtitle"],
};

/** Manques « informations essentielles » → blocs de l'étape Mon profil (pays et ville = un seul bloc). */
function essentialFields(gaps: RegistrationGaps): ProfileStepField[] {
  const out = new Set<ProfileStepField>();
  for (const g of gaps.essentials) out.add(g === "country" || g === "city" ? "location" : g);
  return [...out];
}

/**
 * Compléter son profil — compte DÉJÀ authentifié (e-mail/mot de passe ou Google)
 * dont l'inscription n'est pas terminée : fiche absente, informations manquantes,
 * selfie ou charte à faire. Seules les étapes utiles sont montrées, préremplies
 * avec ce qui est déjà connu (src/lib/registration-completion.ts), puis un
 * récapitulatif. Jamais de mot de passe, jamais de second compte.
 */
export default function CompleteRegistrationPage() {
  const router = useRouter();
  const { t } = useI18n();
  const { ready: deviceReady, showGate, continueOnDesktop } = useMobileContinueGate();

  const [state, setState] = useState<CompletionState | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [authHeader, setAuthHeader] = useState<string | undefined>(undefined);
  const [loadError, setLoadError] = useState(false);
  const steps = state?.steps ?? ["review"];

  const {
    step, setStep,
    formData, setFormData,
    photo, setPhoto,
    selfieDataUri, setSelfieDataUri,
    publicAvatar, setPublicAvatar,
    photosDeferred, setPhotosDeferred,
    restoreNoticeStep,
    clearProgress,
  } = useRegistrationForm({
    draftKey: userId ? `eden_complete_registration_progress:${userId}` : null,
    totalSteps: steps.length,
  });

  const patchFormData = (patch: Partial<typeof formData>) => setFormData((prev) => ({ ...prev, ...patch }));

  // Confirmation discrète après chaque étape franchie (la progression est gardée sur l'appareil).
  const [savedNotice, setSavedNotice] = useState(false);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(noticeTimer.current), []);
  const goTo = (index: number, notice = false) => {
    setStep(Math.max(0, Math.min(steps.length - 1, index)));
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
    if (notice) {
      setSavedNotice(true);
      clearTimeout(noticeTimer.current);
      noticeTimer.current = setTimeout(() => setSavedNotice(false), 2800);
    }
  };
  const next = () => goTo(step + 1, true);
  const back = () => goTo(step - 1);

  // État du compte (serveur, identité tirée du jeton) : décide des étapes et préremplit.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const session = await getSession();
      if (!session) { router.replace("/login?next=/onboarding/complete-registration"); return; }
      let token: string | undefined;
      if (supabase) {
        const { data: { session: supaSession } } = await supabase.auth.getSession();
        token = supaSession?.access_token;
      }
      if (!token) { router.replace("/login?next=/onboarding/complete-registration"); return; }
      if (cancelled) return;
      setAuthHeader(`Bearer ${token}`);

      let res: Response;
      try {
        res = await fetch("/api/auth/registration-completion", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      } catch {
        if (!cancelled) setLoadError(true);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (cancelled) return;
      if (res.status === 401) { router.replace("/login?next=/onboarding/complete-registration"); return; }
      // Décision de l'admin : la complétion ne la contourne jamais.
      if (res.status === 403 && (data.blocked === "rejected" || data.blocked === "suspended")) {
        await logout().catch(() => {});
        router.replace(`/login?blocked=${data.blocked}`);
        return;
      }
      if (!res.ok) { setLoadError(true); return; }
      if (data.coach) { router.replace("/coach"); return; }
      const loaded = data as CompletionState;
      if (!loaded.needsCompletion) { router.replace(loaded.next); return; }

      // Préremplissage avant d'activer le brouillon : la reprise d'un brouillon
      // (actualisation, retour plus tard) s'applique ensuite, sans effacer ce qui est connu.
      setFormData((prev) => ({
        ...prev,
        ...loaded.prefill,
        region: loaded.prefill.region || findCountry(loaded.prefill.country)?.region || "",
        email: loaded.email ?? "",
      }));
      setState(loaded);
      setUserId(session.id || null);

      // Capture du parrainage DÈS L'ATTERRISSAGE (survit à un abandon prolongé) :
      // `ref` vient de l'URL (Google, via redirectTo) ou du cookie `eden_ref`.
      const urlRef = new URLSearchParams(window.location.search).get("ref");
      const cookieRef = document.cookie.match(/(?:^|; )eden_ref=([^;]*)/)?.[1];
      const ref = urlRef || (cookieRef ? decodeURIComponent(cookieRef) : null);
      if (ref) {
        fetch("/api/referrals/capture", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ nonce: ref }),
        }).catch(() => {});
      }
    })();
    return () => { cancelled = true; };
  }, [router, setFormData]);

  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const handleComplete = async () => {
    if (!state) return;
    setCreateError(null);
    setCreating(true);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (authHeader) headers["Authorization"] = authHeader;

      // Photo et selfie seulement s'ils viennent d'être pris (sinon le serveur garde l'existant).
      let media: Awaited<ReturnType<typeof uploadRegistrationMedia>> | null = null;
      if (photo || selfieDataUri) {
        try {
          media = await uploadRegistrationMedia({ photos: photo ? [photo] : [], selfie: selfieDataUri, frames: [] });
        } catch (uploadErr) {
          const message = uploadErr instanceof Error ? uploadErr.message : "";
          void reportIncident("registration_upload_failed", `${message || "erreur inconnue"} — ua=${navigator.userAgent.slice(0, 220)}`);
          if (!/non configuré/i.test(message)) {
            setCreateError(message || t("camera.photosTooLarge"));
            setCreating(false);
            return;
          }
        }
      }

      const photosArray = photo ? [photo] : [];
      const phone = formData.phoneLocal.trim() ? toE164(dialOfIso(formData.phoneIso), formData.phoneLocal) : null;
      const payload = JSON.stringify({
        ...(state.gaps.identity.includes("name") ? { firstName: formData.firstName.trim(), lastName: formData.lastName.trim() } : {}),
        pseudo: formData.pseudo.trim(),
        gender: formData.gender,
        birthDate: formData.birthDate,
        // Numéro déjà connu et non modifié : omis, le serveur garde celui de la fiche.
        ...(phone ? { phone } : {}),
        civilStatus: formData.civilStatus,
        region: formData.region || findCountry(formData.country)?.region || "",
        country: formData.country,
        city: formData.city.trim(),
        location: formData.location,
        charterAuthorizeVerification: formData.charterAuthorizeVerification,
        charterCommitRespectful: formData.charterCommitRespectful,
        charterAcceptFull: formData.charterAcceptFull,
        photosDeferred: photosDeferred && !photo,
        ...(media ?? (photo || selfieDataUri ? { selfieImage: selfieDataUri, profilePhotos: photosArray } : {})),
        avatarPhotoIndex: media && publicAvatar ? photosArray.indexOf(publicAvatar) : -1,
        avatarUrl: publicAvatar && (!publicAvatar.startsWith("data:") || !media) ? publicAvatar : null,
      });
      if (payload.length > MAX_UPLOAD_PAYLOAD) {
        setCreateError(t("camera.photosTooLarge"));
        setCreating(false);
        return;
      }

      const res = await fetch("/api/auth/google-onboarding", { method: "POST", headers, body: payload });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 403 && (data.code === "rejected" || data.code === "suspended")) {
          await logout().catch(() => {});
          router.replace(`/login?blocked=${data.code}`);
          return;
        }
        // Erreur liée à une étape : on y ramène, avec le message.
        const backTo: CompletionStep | null = res.status === 409 && /pseudonyme/i.test(data.error || "") ? "identity"
          : res.status === 409 && data.code === "phone_taken" ? "essentials" : null;
        setCreateError(data.error || t("completeRegistration.saveErrorGeneric"));
        setCreating(false);
        if (backTo && steps.includes(backTo)) goTo(steps.indexOf(backTo));
        return;
      }

      clearProgress();
      const target: string = typeof data.next === "string" ? data.next : state.next;
      const deferred = photosDeferred && !photo && target === "/register/pending";
      const email = state.email ? `email=${encodeURIComponent(state.email)}` : "";
      router.push(target === "/register/pending"
        ? `/register/pending?${[email, deferred ? "photos=pending" : ""].filter(Boolean).join("&")}`
        : target);
    } catch {
      setCreateError(t("completeProfile.networkError"));
      setCreating(false);
    }
  };

  if (loadError) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-5">
        <div role="alert" className="w-full max-w-md bg-card rounded-3xl border border-foreground/5 shadow-xl p-7 space-y-5 text-center">
          <Monogram className="w-11 h-9 text-primary mx-auto" />
          <h1 className="font-headline text-2xl font-bold text-foreground">{t("memberGate.unavailableTitle")}</h1>
          <p className="text-sm text-foreground/60">{t("memberGate.unavailableDesc")}</p>
          <button type="button" onClick={() => window.location.reload()} className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold">
            {t("memberGate.retry")}
          </button>
        </div>
      </div>
    );
  }
  if (!state || !deviceReady) return <LoadingScreen />;
  // Appareil sans caméra : proposition de continuer sur téléphone, seulement si un selfie est demandé.
  if (showGate && steps.includes("verification")) return <MobileContinueGate onContinueDesktop={continueOnDesktop} />;

  const current: CompletionStep = steps[Math.min(step, steps.length - 1)];
  const [titleKey, subtitleKey] = STEP_TITLES[current];
  const verificationShown = steps.includes("verification");

  return (
    <div className="min-h-screen bg-background flex">
      <div className="hidden lg:flex lg:w-[42%] xl:w-[45%] relative overflow-hidden">
        <div className="absolute inset-0 animate-breathe">
          <Image src="/couple-jardin.webp" alt="Couple chrétien, fronts joints au jardin" fill className="object-cover object-center" priority />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-transparent z-10" />
        <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-background/45 to-transparent z-10" />
        <div className="absolute inset-y-0 right-0 w-20 bg-gradient-to-l from-background to-transparent z-10" />
        <div className="relative z-20 flex flex-col justify-between p-12 w-full">
          <Link href="/" className="flex items-center gap-3 group">
            <Monogram className="w-10 h-10 text-primary shrink-0 group-hover:scale-110 transition-transform duration-500" />
            <span className="font-headline text-2xl font-bold tracking-tight text-foreground group-hover:text-primary transition-colors">
              Garden <span>of Alliance</span>
            </span>
          </Link>
          <div className="space-y-8">
            <div className="space-y-4">
              <h2 className="font-headline text-4xl xl:text-5xl font-bold text-foreground leading-tight">
                {t("register.leftTitle")} <br />
                <span className="text-primary italic font-normal">{t("register.leftTitleHighlight")}</span>
              </h2>
              <p className="text-foreground/60 text-lg max-w-md leading-relaxed">{t("register.leftSubtitle")}</p>
            </div>
            <div className="space-y-4">
              <div className="flex items-center gap-3 text-foreground/50">
                <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center"><ShieldCheck className="w-4 h-4 text-primary" /></div>
                <span className="text-sm font-medium">{t("register.aiVerification")}</span>
              </div>
              <div className="flex items-center gap-3 text-foreground/50">
                <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center"><Heart className="w-4 h-4 text-primary fill-primary" /></div>
                <span className="text-sm font-medium">{t("register.spiritualAffinities")}</span>
              </div>
              <div className="flex items-center gap-3 text-foreground/50">
                <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center"><ShieldCheck className="w-4 h-4 text-primary" /></div>
                <span className="text-sm font-medium">{t("register.moderatedCommunity")}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1 flex flex-col min-h-screen overflow-y-auto">
        <div className="lg:hidden flex items-center justify-between px-6 py-5 border-b border-foreground/5">
          <Link href="/" className="flex items-center gap-3 group">
            <Monogram className="w-8 h-8 text-primary shrink-0" />
            <span className="font-headline text-lg font-bold text-foreground">Garden <span>of Alliance</span></span>
          </Link>
        </div>

        <div className="lg:hidden relative w-full h-40 sm:h-52 shrink-0 overflow-hidden">
          <div className="absolute inset-0 animate-breathe">
            <Image src="/mariage.webp" alt="Mariage chrétien — Garden of Alliance" fill className="object-cover object-[50%_22%]" />
          </div>
          <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-background to-transparent" />
        </div>

        <div className="flex-1 flex flex-col justify-center items-center px-5 sm:px-12 lg:px-16 xl:px-20 py-8 sm:py-10">
          <div className="w-full max-w-lg space-y-7 sm:space-y-8">
            {step === 0 && (
              <div className="flex items-start gap-3 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-4">
                <Sparkles className="w-5 h-5 text-primary shrink-0 mt-0.5" aria-hidden />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-foreground">{t("completeProfile.welcomeTitle")}</p>
                  <p className="text-sm text-foreground/70 leading-relaxed">{t("completeProfile.welcomeBody")}</p>
                </div>
              </div>
            )}

            <RegistrationProgress step={step + 1} total={steps.length} titleKey={titleKey} subtitleKey={subtitleKey} />

            {restoreNoticeStep === step && (
              <p role="status" className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm font-medium text-primary">
                {t("register.progressRestored")}
              </p>
            )}
            <p role="status" aria-live="polite" className={`flex items-center gap-2 text-xs font-medium text-primary transition-opacity duration-300 ${savedNotice ? "opacity-100" : "opacity-0"}`}>
              <CheckCircle2 className="w-4 h-4" aria-hidden /> {savedNotice ? t("completeProfile.progressSaved") : ""}
            </p>

            <AnimatePresence mode="wait">
              <motion.div
                key={current}
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -24 }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              >
                {current === "identity" && (
                  <RegistrationAccountStep
                    mode="complete"
                    formData={formData}
                    setFormData={patchFormData}
                    onContinue={next}
                    authHeader={authHeader}
                    googleUserEmail={state.email ?? undefined}
                    askName={state.gaps.identity.includes("name")}
                  />
                )}
                {current === "essentials" && (
                  <RegistrationProfileStep
                    mode="complete"
                    formData={formData}
                    setFormData={patchFormData}
                    fields={essentialFields(state.gaps)}
                    onContinue={next}
                    onBack={step === 0 ? () => { void logout(); router.push("/login"); } : back}
                  />
                )}
                {current === "verification" && (
                  <RegistrationVerificationStep
                    gender={formData.gender}
                    charterAuthorizeVerification={formData.charterAuthorizeVerification}
                    charterCommitRespectful={formData.charterCommitRespectful}
                    charterAcceptFull={formData.charterAcceptFull}
                    onChangeCharter={patchFormData}
                    photo={photo}
                    setPhoto={setPhoto}
                    photosDeferred={photosDeferred}
                    setPhotosDeferred={setPhotosDeferred}
                    selfieDataUri={selfieDataUri}
                    setSelfieDataUri={setSelfieDataUri}
                    publicAvatar={publicAvatar}
                    setPublicAvatar={setPublicAvatar}
                    onBack={step === 0 ? () => { void logout(); router.push("/login"); } : back}
                    onComplete={next}
                    creating={false}
                    createError={null}
                    completeLabelKey="completeProfile.toReview"
                  />
                )}
                {current === "review" && (
                  <RegistrationReviewStep
                    formData={formData}
                    email={state.email}
                    steps={steps}
                    verification={verificationShown ? {
                      charter: formData.charterAuthorizeVerification && formData.charterCommitRespectful && formData.charterAcceptFull,
                      photo: !!photo,
                      photosDeferred,
                      selfie: !!selfieDataUri,
                    } : null}
                    onEdit={(s) => goTo(steps.indexOf(s))}
                    onBack={step === 0 ? () => { void logout(); router.push("/login"); } : back}
                    onConfirm={handleComplete}
                    saving={creating}
                    error={createError}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
