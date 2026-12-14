/**
 * Parcours de complétion du profil (module PUR, partagé navigateur/serveur).
 *
 * Une personne peut avoir un compte de connexion sans avoir terminé
 * l'inscription : fiche `profiles` absente (compte créé hors parcours, profil
 * supprimé), créée par l'admin depuis une fiche incomplète, ou inscription
 * interrompue. Ce module dit, à partir de la fiche, ce qui manque, s'il faut
 * l'envoyer compléter son profil, et quelles étapes lui montrer.
 *
 * Une seule définition, lue par la connexion (/api/auth/login), l'état de
 * complétion (/api/auth/registration-completion), la page d'attente et la
 * page /onboarding/complete-registration : elles ne peuvent pas se contredire,
 * donc pas de redirection en boucle.
 *
 * `isRegistrationComplete` (registration-rules.ts) reste la règle de base de
 * l'espace membre (genre + pays + ville) ; elle n'est pas remplacée.
 */

import { isRealBirthDateIso } from "./registration-rules";

export type IdentityGap = "name" | "pseudo";
export type EssentialGap = "gender" | "birthDate" | "civilStatus" | "country" | "city" | "phone";
export type VerificationGap = "photo" | "selfie" | "charter";

export interface RegistrationGaps {
  identity: IdentityGap[];
  essentials: EssentialGap[];
  verification: VerificationGap[];
}

export type CompletionStep = "identity" | "essentials" | "verification" | "review";

/** Colonnes de `profiles` lues pour décider (toutes facultatives : une colonne absente compte comme vide). */
export interface CompletionProfile {
  status?: string | null;
  name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  pseudo?: string | null;
  gender?: string | null;
  birth_date?: string | null;
  civil_status?: string | null;
  country?: string | null;
  city?: string | null;
  phone?: string | null;
  profile_photos?: unknown;
  selfie_url?: string | null;
}

/** Colonnes à lire dans `profiles` (phone lue à part par les appelants : la colonne peut manquer). */
export const COMPLETION_PROFILE_COLUMNS =
  "status, name, first_name, last_name, pseudo, gender, birth_date, civil_status, country, city, profile_photos, selfie_url";

const filled = (v: unknown) => typeof v === "string" && v.trim().length > 0;

/**
 * `phoneColumnMissing` : colonne profiles.phone absente (migration 20261002 non
 * exécutée) — le téléphone n'est alors réclamé à personne, comme dans MemberGate.
 */
export function registrationGaps(
  profile: CompletionProfile | null | undefined,
  opts: { hasCharter: boolean; phoneColumnMissing?: boolean },
): RegistrationGaps {
  const p = profile ?? {};
  const identity: IdentityGap[] = [];
  if (!filled(p.name) && !filled(p.first_name) && !filled(p.last_name)) identity.push("name");
  if (!filled(p.pseudo)) identity.push("pseudo");

  const essentials: EssentialGap[] = [];
  if (!filled(p.gender)) essentials.push("gender");
  if (!isRealBirthDateIso(typeof p.birth_date === "string" ? p.birth_date.slice(0, 10) : null)) essentials.push("birthDate");
  if (!filled(p.civil_status)) essentials.push("civilStatus");
  if (!filled(p.country)) essentials.push("country");
  if (!filled(p.city)) essentials.push("city");
  if (!opts.phoneColumnMissing && !filled(p.phone)) essentials.push("phone");

  const verification: VerificationGap[] = [];
  const photos = Array.isArray(p.profile_photos) ? p.profile_photos.filter(filled) : [];
  if (photos.length === 0) verification.push("photo");
  if (!filled(p.selfie_url)) verification.push("selfie");
  if (!opts.hasCharter) verification.push("charter");

  return { identity, essentials, verification };
}

/** Compte qui n'a pas encore été traité par l'admin (ou sans fiche) : il est encore dans son inscription. */
export function isInRegistration(profile: CompletionProfile | null | undefined): boolean {
  return !profile || !profile.status || profile.status === "pending";
}

/**
 * Faut-il envoyer la personne compléter son profil ?
 *  - fiche absente : oui ;
 *  - identité ou informations essentielles manquantes : oui ;
 *  - compte en attente sans selfie ou sans charte : oui (c'est ce que l'admin vérifie).
 * La photo seule ne suffit pas : l'issue « Je n'arrive pas à importer mes photos » est
 * permise (l'admin les importe), sinon la page d'attente renverrait ici en boucle.
 * Un compte rejeté ou suspendu n'est jamais concerné (les appelants le bloquent avant).
 */
export function needsCompletion(profile: CompletionProfile | null | undefined, gaps: RegistrationGaps): boolean {
  if (!profile) return true;
  if (profile.status === "rejected" || profile.status === "suspended") return false;
  if (gaps.identity.length > 0 || gaps.essentials.length > 0) return true;
  return isInRegistration(profile) && (gaps.verification.includes("selfie") || gaps.verification.includes("charter"));
}

/**
 * Étapes à montrer, dans l'ordre. La vérification (charte, photo, selfie) n'est
 * demandée qu'à un compte encore dans son inscription : un membre déjà approuvé
 * ne refait jamais son selfie. Le récapitulatif termine toujours le parcours.
 */
export function completionSteps(profile: CompletionProfile | null | undefined, gaps: RegistrationGaps): CompletionStep[] {
  const steps: CompletionStep[] = [];
  if (gaps.identity.length > 0) steps.push("identity");
  if (gaps.essentials.length > 0) steps.push("essentials");
  // Photo seule manquante (selfie et charte déjà faits) : issue « photos différées », l'admin
  // les importe — on ne rouvre pas toute la vérification pour si peu.
  if (isInRegistration(profile) && (gaps.verification.includes("selfie") || gaps.verification.includes("charter"))) {
    steps.push("verification");
  }
  steps.push("review");
  return steps;
}

/** Où aller une fois le profil complet : attente de validation, ou questionnaire pour un membre approuvé. */
export function nextAfterCompletion(status: string | null | undefined): "/register/pending" | "/onboarding" {
  return status === "approved" ? "/onboarding" : "/register/pending";
}

/**
 * Préremplissage du formulaire : la reprise d'un brouillon (après actualisation)
 * l'emporte champ par champ, sauf ses valeurs vides, qui n'effacent jamais une
 * information connue.
 */
export function mergePrefillWithDraft<T extends object>(prefill: T, draft: Partial<T> | null | undefined): T {
  if (!draft) return prefill;
  const out = { ...prefill } as Record<string, unknown>;
  for (const [k, v] of Object.entries(draft)) {
    if (v === undefined || v === null) continue;
    if (typeof v === "string" && v.trim() === "" && filled(out[k])) continue;
    out[k] = v;
  }
  return out as T;
}
