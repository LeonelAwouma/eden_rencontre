/**
 * État de complétion du profil d'un compte — côté serveur uniquement (service_role).
 *
 * L'identifiant vient TOUJOURS de l'appelant authentifié (jeton vérifié par la
 * route), jamais d'un champ envoyé par le navigateur. Règles : registration-completion.ts.
 */

import type { getSupabaseAdmin } from "@/lib/supabase-admin";
import { COUNTRIES, findCountry } from "@/lib/geo";
import { realEmailOrNull } from "@/lib/phone-identity";
import { classifyTarget } from "@/lib/coach/guard";
import {
  COMPLETION_PROFILE_COLUMNS, completionSteps, needsCompletion, nextAfterCompletion, registrationGaps,
  type CompletionProfile, type CompletionStep, type RegistrationGaps,
} from "@/lib/registration-completion";

export type { CompletionStep, RegistrationGaps };

type Db = ReturnType<typeof getSupabaseAdmin>;

export interface CompletionPrefill {
  firstName: string;
  lastName: string;
  pseudo: string;
  gender: string;
  birthDate: string;
  civilStatus: string;
  region: string;
  country: string;
  city: string;
  phoneIso: string;
  phoneLocal: string;
}

export type CompletionState =
  | { kind: "coach" }
  | { kind: "blocked"; status: "rejected" | "suspended" }
  | { kind: "error" }
  | {
      kind: "member";
      status: string;
      hasProfile: boolean;
      provider: string;
      email: string | null;
      prefill: CompletionPrefill;
      gaps: RegistrationGaps;
      steps: CompletionStep[];
      needsCompletion: boolean;
      next: string;
    };

/** « +237690123456 » → { iso: "CM", local: "690123456" } (indicatif le plus long qui correspond). */
export function splitE164(phone: string | null | undefined): { iso: string; local: string } | null {
  if (typeof phone !== "string" || !/^\+\d{8,15}$/.test(phone)) return null;
  const match = [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length).find((c) => phone.startsWith(c.dial));
  return match ? { iso: match.iso, local: phone.slice(match.dial.length) } : null;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export interface CompletionRead {
  profile: (CompletionProfile & { region?: string | null }) | null;
  hasCharter: boolean;
  phoneColumnMissing: boolean;
}

/** Lit la fiche, le téléphone et la charte. `profile: null` = pas de fiche. Lève en cas d'erreur de lecture. */
export async function readCompletionProfile(db: Db, userId: string): Promise<CompletionRead> {
  const [main, phone, charter] = await Promise.all([
    db.from("profiles").select(`${COMPLETION_PROFILE_COLUMNS}, region`).eq("id", userId).maybeSingle(),
    // Colonne facultative (20261002_profiles_phone.sql) : sans elle, personne n'est bloqué.
    db.from("profiles").select("phone").eq("id", userId).maybeSingle(),
    db.from("charter_acceptances").select("user_id").eq("user_id", userId).maybeSingle(),
  ]);
  if (main.error) throw new Error(main.error.message);
  const hasCharter = !charter.error && !!charter.data;
  const phoneColumnMissing = !!phone.error;
  if (!main.data) return { profile: null, hasCharter, phoneColumnMissing };
  const phoneValue = phone.error ? null : (phone.data as { phone?: string | null } | null)?.phone ?? null;
  return { profile: { ...(main.data as CompletionProfile), phone: phoneValue }, hasCharter, phoneColumnMissing };
}

/** Règles de complétion appliquées à une lecture (une seule fois, pour tous les appelants). */
export function evaluateCompletion(read: CompletionRead) {
  const gaps = registrationGaps(read.profile, { hasCharter: read.hasCharter, phoneColumnMissing: read.phoneColumnMissing });
  return { gaps, steps: completionSteps(read.profile, gaps), needsCompletion: needsCompletion(read.profile, gaps) };
}

export async function loadCompletionState(db: Db, userId: string): Promise<CompletionState> {
  const kind = await classifyTarget(db, userId);
  if (kind === "coach") return { kind: "coach" };
  if (kind === "error") return { kind: "error" };

  let read: CompletionRead;
  try {
    read = await readCompletionProfile(db, userId);
  } catch {
    return { kind: "error" };
  }
  const { profile } = read;
  if (profile?.status === "rejected" || profile?.status === "suspended") return { kind: "blocked", status: profile.status };

  const { data: authData } = await db.auth.admin.getUserById(userId);
  const authUser = authData?.user;
  const meta = (authUser?.user_metadata ?? {}) as Record<string, unknown>;

  // profiles fait foi ; les métadonnées de session ne comblent que les vides.
  const pick = (col: unknown, ...metaKeys: string[]) => str(col) || metaKeys.map((k) => str(meta[k])).find(Boolean) || "";
  const fullName = pick(profile?.name, "name", "full_name");
  const country = pick(profile?.country, "country");
  const phone = splitE164(profile?.phone);
  const prefill: CompletionPrefill = {
    firstName: pick(profile?.first_name, "firstName", "given_name") || (fullName.split(/\s+/)[0] ?? ""),
    lastName: pick(profile?.last_name, "lastName", "family_name") || fullName.split(/\s+/).slice(1).join(" "),
    pseudo: pick(profile?.pseudo, "pseudo"),
    gender: pick(profile?.gender, "gender"),
    birthDate: pick(profile?.birth_date, "birthDate").slice(0, 10),
    civilStatus: pick(profile?.civil_status, "civilStatus"),
    region: pick(profile?.region, "region") || findCountry(country)?.region || "",
    country,
    city: pick(profile?.city, "city"),
    phoneIso: phone?.iso ?? findCountry(country)?.iso ?? "CM",
    phoneLocal: phone?.local ?? "",
  };

  const status = profile?.status || "pending";
  return {
    kind: "member",
    status,
    hasProfile: !!profile,
    provider: str((authUser?.app_metadata as Record<string, unknown> | undefined)?.provider) || "email",
    email: realEmailOrNull(authUser?.email),
    prefill,
    ...evaluateCompletion(read),
    next: nextAfterCompletion(status),
  };
}
