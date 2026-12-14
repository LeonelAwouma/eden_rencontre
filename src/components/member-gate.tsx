"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2, RefreshCw, LogIn, ImagePlus } from "lucide-react";
import { getMyAccountStatus, logout, saveMyPseudo, saveMyPhone, saveMyProfileDetails, isValidPseudo, ageFromBirthDate, MIN_AGE, AccountStatusUnavailableError } from "@/lib/auth";
import type { MissingProfileDetail } from "@/lib/registration-rules";
import { MARRIAGE_VALUES } from "@/lib/values";
import { MARRIAGE_VISION_MAX, MARRIAGE_VISION_MIN, marriageVisionLabel } from "@/lib/questionnaire-choices";
import { uploadMyProfilePhoto } from "@/lib/profile-photo-upload";
import { BirthDateInput } from "@/components/registration/birth-date-input";
import { cn } from "@/lib/utils";
import { PhoneInput } from "@/components/phone-input";
import { dialOfIso, phoneIsoFor, toE164 } from "@/lib/geo";
import { Monogram } from "@/components/ornaments";
import { useI18n } from "@/lib/i18n";
import { LoadingScreen } from "@/components/loading-screen";
import { authHeaders } from "@/lib/auth";
import { fetchActiveCoach } from "@/lib/coach/client";
import { isMemberLandingPath } from "@/lib/post-login-route";

/**
 * Espace membre réservé aux comptes approuvés par l'admin.
 *
 * La connexion email passe par /api/auth/login qui refuse les comptes non
 * approuvés, mais une session peut s'ouvrir autrement (Google OAuth, session
 * encore active quand l'admin suspend le compte). On revérifie donc le statut
 * à chaque entrée dans l'espace membre ; sans approbation, la session est
 * fermée et l'utilisateur renvoyé vers la page adaptée.
 *
 * Le profil doit aussi être complet avant d'entrer :
 *  - le profil de base (genre, pays, ville) → formulaire d'inscription
 *    (/onboarding/complete-registration) ;
 *  - pseudonyme, téléphone, date de naissance, situation, valeurs et photo de
 *    profil → demandés ici même, dans une seule fenêtre qui ne montre que ce qui
 *    manque (comptes créés par l'admin depuis une fiche incomplète, anciens
 *    membres), quelle que soit la page visitée.
 */
export function MemberGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [allowed, setAllowed] = useState(false);
  /** Informations à compléter avant d'entrer (fenêtre unique), ou null. */
  const [completion, setCompletion] = useState<CompletionNeeds | null>(null);
  /** Statut illisible (erreur technique) : écran d'erreur, jamais « en attente » ni « déconnecté ». */
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let account: Awaited<ReturnType<typeof getMyAccountStatus>>;
      try {
        account = await getMyAccountStatus();
      } catch (err) {
        if (cancelled) return;
        // Erreur technique (déjà signalée à l'admin par getMyAccountStatus) :
        // on le dit au membre au lieu de le renvoyer ailleurs sans explication.
        if (err instanceof AccountStatusUnavailableError) { setUnavailable(true); return; }
        account = null;
      }
      if (cancelled) return;
      setUnavailable(false);
      if (!account) {
        router.replace(`/login?next=${encodeURIComponent(pathname || "/dashboard")}`);
        return;
      }
      // Un coach n'est JAMAIS autorisé sur la seule foi de profiles.status = « approved » : le serveur
      // (/api/coach/me → coach_accounts actif + profil coach approuvé) doit le confirmer.
      if (account.isCoach) {
        const active = await fetchActiveCoach();
        if (cancelled) return;
        if (active === null) { setUnavailable(true); return; }          // erreur technique : écran d'erreur, pas d'accès
        if (!active) {                                                  // désactivé : session fermée
          await logout();
          if (cancelled) return;
          router.replace("/login?blocked=suspended");
          return;
        }
        // Coach actif : espace professionnel pour les pages d'atterrissage membre ;
        // les pages partagées (salle de séance, formation) restent ouvertes, sans profil matrimonial.
        if (isMemberLandingPath(pathname)) { router.replace("/coach"); return; }
        setAllowed(true);
        return;
      }
      // Profil de base incomplet (souvent une inscription Google interrompue) : on
      // garde la session et on renvoie vers le formulaire, avant tout le reste.
      if (!account.profileComplete && account.status !== "rejected" && account.status !== "suspended") {
        router.replace("/onboarding/complete-registration");
        return;
      }
      if (account.status === "approved") {
        let needsPseudo = !account.pseudo;
        // Pseudo choisi autrefois mais resté dans la session : on le reporte en silence.
        if (needsPseudo && account.sessionPseudo && isValidPseudo(account.sessionPseudo)) {
          const res = await saveMyPseudo(account.sessionPseudo);
          if (cancelled) return;
          if (res.ok) needsPseudo = false;
        }
        if (!needsPseudo && account.hasPhone && account.missingDetails.length === 0) {
          setAllowed(true);
          return;
        }
        // Tout ce qui manque est demandé dans une seule fenêtre.
        setCompletion({ pseudo: needsPseudo, phoneCountry: account.hasPhone ? null : account.country || "", details: account.missingDetails });
        return;
      }
      // En attente : la session est gardée, la page d'attente surveille le
      // statut et fait entrer le membre dès la validation.
      if (account.status === "pending") {
        router.replace(`/register/pending?email=${encodeURIComponent(account.email)}`);
        return;
      }
      await logout();
      if (cancelled) return;
      router.replace(`/login?blocked=${account.status}`);
    })();
    return () => { cancelled = true; };
  }, [router, pathname, attempt]);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    authHeaders().then(headers => {
      if (!cancelled) void fetch("/api/member/activity", { method: "POST", headers }).catch(() => {});
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [allowed, pathname]);

  if (unavailable) {
    return <AccountUnavailable onRetry={() => { setUnavailable(false); setAttempt((n) => n + 1); }} />;
  }

  if (completion && !allowed) {
    return <ProfileCompletionPrompt needs={completion} onDone={() => { setCompletion(null); setAllowed(true); }} />;
  }

  if (!allowed) {
    return (
      <LoadingScreen />
    );
  }
  return <>{children}</>;
}

interface CompletionNeeds {
  pseudo: boolean;
  /** Pays du profil, pour préremplir l'indicatif ; non nul = numéro à demander. */
  phoneCountry: string | null;
  details: MissingProfileDetail[];
}

const CIVIL_STATUS_KEYS = ["register.single", "register.widowed", "register.divorced"] as const;
const FIELD_LABEL = "text-xs font-bold uppercase tracking-widest text-foreground/60";

/**
 * Fenêtre unique « Complétez votre profil », bloquante tant que tout n'est pas
 * enregistré. Ne montre que les champs manquants. Chaque partie enregistrée
 * l'est pour de bon : après une erreur, seul le reste est renvoyé.
 */
function ProfileCompletionPrompt({ needs, onDone }: { needs: CompletionNeeds; onDone: () => void }) {
  const { t, locale } = useI18n();
  const wants = (d: MissingProfileDetail) => needs.details.includes(d);

  const [pseudo, setPseudo] = useState("");
  const [iso, setIso] = useState(() => phoneIsoFor(needs.phoneCountry || ""));
  const [local, setLocal] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [civilStatus, setCivilStatus] = useState("");
  const [values, setValues] = useState<string[]>([]);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  /** Parties déjà enregistrées (pas de nouvel envoi après une erreur sur une autre). */
  const [saved, setSaved] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview); }, [photoPreview]);

  const phone = toE164(dialOfIso(iso), local);
  const age = ageFromBirthDate(birthDate);

  const missing: string[] = [];
  if (needs.pseudo && !isValidPseudo(pseudo)) missing.push(t("memberGate.missing.pseudo"));
  if (needs.phoneCountry !== null && !phone) missing.push(t("register.missing.phone"));
  if (wants("birthDate") && !(age !== null && age >= MIN_AGE)) missing.push(t("register.missing.birthDate"));
  if (wants("civilStatus") && !civilStatus) missing.push(t("register.missing.civilStatus"));
  if (wants("marriageVision") && (values.length < MARRIAGE_VISION_MIN || values.length > MARRIAGE_VISION_MAX)) missing.push(t("memberGate.missing.values"));
  if (wants("photo") && !photo) missing.push(t("memberGate.missing.photo"));
  const canSubmit = missing.length === 0;

  const toggleValue = (id: string) => {
    setError(null);
    setValues((prev) => prev.includes(id) ? prev.filter((v) => v !== id) : prev.length >= MARRIAGE_VISION_MAX ? prev : [...prev, id]);
  };

  const pickPhoto = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || saving) return;
    setSaving(true);
    setError(null);
    const done = new Set(saved);
    const fail = (message: string) => { setSaved(done); setError(message); setSaving(false); };

    if (needs.pseudo && !done.has("pseudo")) {
      const res = await saveMyPseudo(pseudo);
      if (!res.ok) return fail(res.error || t("completeRegistration.pseudoInvalid"));
      done.add("pseudo");
    }
    if (needs.phoneCountry !== null && !done.has("phone")) {
      const res = await saveMyPhone(phone);
      if (!res.ok) return fail(res.error || t("phone.invalid"));
      done.add("phone");
    }
    if (needs.details.some((d) => d !== "photo") && !done.has("details")) {
      const res = await saveMyProfileDetails({
        ...(wants("birthDate") ? { birthDate } : {}),
        ...(wants("civilStatus") ? { civilStatus } : {}),
        ...(wants("marriageVision") ? { marriageVision: values } : {}),
      });
      if (!res.ok) return fail(res.error || t("dashboard.toastFailed"));
      done.add("details");
    }
    if (wants("photo") && photo && !done.has("photo")) {
      const res = await uploadMyProfilePhoto(photo);
      if (!res.ok) return fail(res.error || t(res.errorKey));
      done.add("photo");
    }
    setSaving(false);
    onDone();
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4 sm:px-5 py-8">
      <form onSubmit={submit} className="w-full max-w-md bg-card rounded-3xl border border-foreground/5 shadow-xl px-4 py-7 sm:p-9 space-y-6">
        <div className="flex flex-col items-center text-center gap-3">
          <Monogram className="w-11 h-9 text-primary" />
          <h1 className="font-headline text-2xl sm:text-3xl font-bold text-foreground">{t("memberGate.completeTitle")}</h1>
          <p className="text-sm text-foreground/60">{t("memberGate.completeDesc")}</p>
        </div>

        {needs.pseudo && !saved.has("pseudo") && (
          <div className="space-y-2 text-left">
            <label htmlFor="member-pseudo" className={FIELD_LABEL}>{t("memberGate.pseudoLabel")}</label>
            <input
              id="member-pseudo"
              maxLength={30}
              autoComplete="nickname"
              placeholder={t("register.pseudoPlaceholder")}
              value={pseudo}
              onChange={(e) => { setPseudo(e.target.value); setError(null); }}
              className="w-full h-12 rounded-xl border border-foreground/10 bg-background px-4 text-base text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
            <p className="text-xs text-foreground/50">{t("memberGate.pseudoHelp")}</p>
          </div>
        )}

        {needs.phoneCountry !== null && !saved.has("phone") && (
          <div className="space-y-2 text-left">
            <PhoneInput iso={iso} local={local} onIso={(v) => { setIso(v); setError(null); }} onLocal={(v) => { setLocal(v); setError(null); }} />
            <p className="text-xs text-foreground/50">{t("memberGate.phoneHelp")}</p>
          </div>
        )}

        {!saved.has("details") && wants("birthDate") && (
          <BirthDateInput valueIso={birthDate} onChangeIso={(v) => { setBirthDate(v); setError(null); }} />
        )}

        {!saved.has("details") && wants("civilStatus") && (
          <div className="space-y-2 text-left">
            <p className={FIELD_LABEL}>{t("registrationV2.civilStatusLabel")}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {CIVIL_STATUS_KEYS.map((key) => {
                const label = t(key);
                const active = civilStatus === label;
                return (
                  <button key={key} type="button" aria-pressed={active} onClick={() => { setCivilStatus(label); setError(null); }}
                    className={cn("h-12 rounded-xl border-2 text-sm font-bold transition-all",
                      active ? "bg-primary/10 border-primary text-primary" : "bg-card border-foreground/5 text-foreground/60 hover:border-primary/50")}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {!saved.has("details") && wants("marriageVision") && (
          <div className="space-y-2 text-left">
            <p className={FIELD_LABEL}>{t("memberGate.valuesLabel")}</p>
            <p className="text-xs text-foreground/50">{t("memberGate.valuesHelp")}</p>
            <div className="flex flex-wrap gap-2">
              {MARRIAGE_VALUES.map((v) => {
                const active = values.includes(v.id);
                const full = !active && values.length >= MARRIAGE_VISION_MAX;
                return (
                  <button key={v.id} type="button" aria-pressed={active} disabled={full} onClick={() => toggleValue(v.id)}
                    className={cn("px-3 py-2 rounded-full border-2 text-sm font-semibold transition-all disabled:opacity-40",
                      active ? "bg-primary/10 border-primary text-primary" : "bg-card border-foreground/5 text-foreground/60 hover:border-primary/50")}>
                    <span aria-hidden className="mr-1">{v.icon}</span>{marriageVisionLabel(v.id, locale)}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {wants("photo") && !saved.has("photo") && (
          <div className="space-y-2 text-left">
            <p className={FIELD_LABEL}>{t("memberGate.photoLabel")}</p>
            <p className="text-xs text-foreground/50">{t("memberGate.photoHelp")}</p>
            <div className="flex items-center gap-4">
              {photoPreview ? (
                <img src={photoPreview} alt="" className="w-20 h-28 object-cover rounded-xl border border-foreground/10" />
              ) : (
                <div className="w-20 h-28 rounded-xl border-2 border-dashed border-foreground/10 flex items-center justify-center text-foreground/40">
                  <ImagePlus className="w-5 h-5" />
                </div>
              )}
              <button type="button" onClick={() => photoInput.current?.click()}
                className="h-11 px-4 rounded-xl border border-foreground/10 text-sm font-semibold text-foreground hover:border-primary hover:text-primary transition-colors">
                {photo ? t("memberGate.photoChange") : t("memberGate.photoChoose")}
              </button>
            </div>
            <input ref={photoInput} type="file" accept="image/*" className="hidden" onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        )}

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <div className="space-y-2">
          <button
            type="submit"
            disabled={saving || !canSubmit}
            className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : t("memberGate.submit")}
          </button>
          {!canSubmit && (
            <p className="text-center text-xs text-foreground/50" aria-live="polite">{t("register.missing.label", { fields: missing.join(", ") })}</p>
          )}
        </div>
      </form>
    </div>
  );
}

/**
 * Statut du compte illisible : le membre est connecté mais le site n'arrive
 * pas à vérifier son compte. L'incident est déjà signalé à l'admin.
 * « Me reconnecter » renouvelle la session, ce qui suffit le plus souvent.
 */
function AccountUnavailable({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const reconnect = async () => {
    setBusy(true);
    await logout().catch(() => {});
    router.replace("/login");
  };
  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4 sm:px-5">
      <div role="alert" className="w-full max-w-md bg-card rounded-3xl border border-foreground/5 shadow-xl px-5 py-8 sm:p-9 space-y-6 text-center">
        <Monogram className="w-11 h-9 text-primary mx-auto" />
        <div className="space-y-2">
          <h1 className="font-headline text-2xl sm:text-3xl font-bold text-foreground">{t("memberGate.unavailableTitle")}</h1>
          <p className="text-sm text-foreground/60">{t("memberGate.unavailableDesc")}</p>
        </div>
        <div className="flex flex-col gap-3">
          <button type="button" onClick={onRetry} disabled={busy}
            className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold flex items-center justify-center gap-2 disabled:opacity-50">
            <RefreshCw className="w-4 h-4" /> {t("memberGate.retry")}
          </button>
          <button type="button" onClick={reconnect} disabled={busy}
            className="w-full h-12 rounded-xl border border-foreground/10 text-foreground font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />} {t("memberGate.reconnect")}
          </button>
        </div>
      </div>
    </div>
  );
}
